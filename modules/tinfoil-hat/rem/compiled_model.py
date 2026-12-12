"""Resurface the animated Rem nightcap in the local build 27334807 model."""

import argparse
from copy import deepcopy
import hashlib
from pathlib import Path
import struct
import subprocess
import sys

sys.dont_write_bytecode = True
MODULE = Path(__file__).resolve().parents[1]
sys.path.extend([str(MODULE), str(MODULE / "vyper")])
from rem.fit import foil_uv
from rem.foil_geometry import foil_frame, foil_position
from vyper.compiled_model import (
    VMAT, add_material_reference, extend_head_bounds, field, items, read_tangent_frame,
    resource, set_scalar, set_vec3, source_axis, tangent_frame, value, vec3,
)


STOCK_SHA256 = "aff4f358d069998d9b4a0411375923c98f277b83d46cc94c64d5dd82576a1475"
FAMILIAR_MATERIALS = "models/heroes_wip/familiar/materials/"
CLOTHES = FAMILIAR_MATERIALS + "familiar_clothes.vmat"
WINTER_CROWN = FAMILIAR_MATERIALS + "familiar_clothes_xmas.vmat"
WINTER_TRIM = "models/abilities/familiar/materials/helper_hat_xmas.vmat"
GARMENT_MESHES = {
    "8inf_clothes_no_shirt",
    *(base + suffix for base in ("clothes", "8inf_clothes_nosim")
      for suffix in ("", "_lod1", "_lod2", "_lod3")),
}
POSITION = struct.Struct("<3f")
SNORM_UV = struct.Struct("<2h")
FLOAT_UV = struct.Struct("<2e")
FRAME = struct.Struct("<I")


def read_buffer(blocks, descriptor, decoder, kind):
    block_type, payload = blocks[value(descriptor, "m_nBlockIndex")]
    count = value(descriptor, "m_nElementCount")
    stride = value(descriptor, "m_nElementSizeInBytes")
    expected = b"MVTX" if kind == "vertex" else b"MIDX"
    if block_type != expected or value(descriptor, "m_bCompressedZSTD"):
        raise ValueError(f"Unsupported {kind} buffer")
    if value(descriptor, "m_bMeshoptCompressed"):
        script = Path(__file__).with_name("decode_meshopt.mjs")
        payload = subprocess.run(
            ["node", script, decoder, kind, str(count), str(stride)], input=payload,
            stdout=subprocess.PIPE, check=True,
        ).stdout
    if len(payload) != count * stride:
        raise ValueError(f"Wrong decoded length for {kind} buffer")
    return payload


def append_buffer(blocks, buffers, template, kind, content):
    descriptor = deepcopy(template)
    index = len(buffers)
    set_scalar(descriptor, "m_nBlockIndex", len(blocks), "int32")
    set_scalar(descriptor, "m_nElementCount", len(content) // value(template, "m_nElementSizeInBytes"), "uint32")
    set_scalar(descriptor, "m_bMeshoptCompressed", False, "boolean_false")
    set_scalar(descriptor, "m_bCompressedZSTD", False, "boolean_false")
    buffers.append(descriptor)
    blocks.append((kind, bytes(content)))
    return index, descriptor


def assign_indices(draw, template, buffers, blocks, indices):
    content = struct.pack(f"<{len(indices)}H", *indices)
    handle, _ = append_buffer(blocks, buffers, template, b"MIDX", content)
    set_scalar(field(draw, "m_indexBuffer"), "m_hBuffer", handle, "uint32")
    set_scalar(draw, "m_nStartIndex", 0, "int32")
    set_scalar(draw, "m_nIndexCount", len(indices), "int32")


def split_draw(draw, mesh, blocks, decoder, cap_by_joint):
    material = value(draw, "m_material")
    vertex_buffers = items(mesh, "m_vertexBuffers")
    index_buffers = items(mesh, "m_indexBuffers")
    vertex_handle, = items(draw, "m_vertexBuffers")
    vertex_buffer = vertex_buffers[value(vertex_handle, "m_hBuffer")]
    index_buffer = index_buffers[value(field(draw, "m_indexBuffer"), "m_hBuffer")]
    vertex_layout = items(vertex_buffer, "m_inputLayoutFields")
    stride = value(vertex_buffer, "m_nElementSizeInBytes")
    position, texcoord = vertex_layout[:2]
    if (
        (value(position, "m_pSemanticName"), value(position, "m_Format"), value(position, "m_nOffset"))
        != ("POSITION", 6, 0)
        or (value(texcoord, "m_pSemanticName"), value(texcoord, "m_Format"), value(texcoord, "m_nOffset"))
        != ("TEXCOORD", 37, 12)
        or stride not in (28, 36)
        or value(index_buffer, "m_nElementSizeInBytes") != 2
        or value(draw, "m_nBaseVertex") != 0
        or value(draw, "m_nNumMeshlets")
        or items(draw, "m_rigidMeshParts")
    ):
        raise ValueError(f"Unexpected garment draw layout in {value(mesh, 'm_Name')}")

    vertices = read_buffer(blocks, vertex_buffer, decoder, "vertex")
    index_bytes = read_buffer(blocks, index_buffer, decoder, "index")
    start, count = (value(draw, key) for key in ("m_nStartIndex", "m_nIndexCount"))
    if count % 3:
        raise ValueError("Expected triangle list")
    all_indices = struct.unpack_from(f"<{count}H", index_bytes, 2 * start)
    limit = value(vertex_buffer, "m_nElementCount")
    if max(all_indices) >= limit:
        raise ValueError("Garment indices exceed the vertex buffer")

    # In this pinned stock model the nightcap is a disconnected island above
    # all other geometry in these garment draws. Keep each full stock triangle.
    poses = {index: POSITION.unpack_from(vertices, index * stride) for index in set(all_indices)}
    hat_indices, garment_indices = [], []
    for index in range(0, count, 3):
        triangle = all_indices[index:index + 3]
        hat_vertices = sum(poses[point][2] > 45 for point in triangle)
        if 0 < hat_vertices < 3:
            raise ValueError("Nightcap is not a separate island")
        (hat_indices if hat_vertices else garment_indices).extend(triangle)
    if material == CLOTHES and not hat_indices:
        return [draw], 0
    if not hat_indices or (material != CLOTHES and garment_indices):
        raise ValueError(f"Unexpected cap geometry in {material}")

    # Fold the original skinned cap in its bind pose. Keep all bone weights,
    # including the two animated joints at the end of the nightcap.
    foil = deepcopy(draw)
    unique = dict.fromkeys(hat_indices)
    foil_vertices = bytearray()
    for destination, index in enumerate(unique):
        unique[index] = destination
        offset = index * stride
        x, y, z = poses[index]
        position = (y * .0254, z * .0254, x * .0254)
        uv = tuple(max(-1, coord / 32767) for coord in SNORM_UV.unpack_from(vertices, offset + 12))
        vertex = bytearray(vertices[offset:offset + stride])
        trim = material == WINTER_TRIM
        FLOAT_UV.pack_into(vertex, 12, *foil_uv(position, uv, trim))
        changed = foil_position(position, trim)
        if changed != position:
            displaced = tuple(axis / .0254 for axis in source_axis(changed))
            POSITION.pack_into(vertex, 0, *displaced)
            normal, tangent = read_tangent_frame(FRAME.unpack_from(vertex, 16)[0])
            nx, ny, nz = normal
            tx, ty, tz, sign = tangent
            normal, tangent = foil_frame(position, (ny, nz, nx), (ty, tz, tx), trim)
            FRAME.pack_into(vertex, 16, tangent_frame(source_axis(normal), (*source_axis(tangent), sign)))
            influences = (stride - 20) // 2
            joints = vertex[20:20 + influences]
            weights = vertex[20 + influences:]
            for joint, weight in zip(joints, weights):
                if weight:
                    cap_by_joint.setdefault(joint, []).append(displaced)
        foil_vertices.extend(vertex)
    handle, descriptor = append_buffer(blocks, vertex_buffers, vertex_buffer, b"MVTX", foil_vertices)
    set_scalar(items(descriptor, "m_inputLayoutFields")[1], "m_Format", 34, "uint32")
    new_vertex_handle, = items(foil, "m_vertexBuffers")
    set_scalar(new_vertex_handle, "m_hBuffer", handle, "uint32")
    set_scalar(foil, "m_nVertexCount", len(unique), "int32")
    set_scalar(foil, "m_nAppliedIndexOffset", 0, "int32")
    resource._set_object_value(foil, "m_material", resource._string(VMAT, field(foil, "m_material")))
    assign_indices(foil, index_buffer, index_buffers, blocks, [unique[index] for index in hat_indices])

    if garment_indices:
        assign_indices(draw, index_buffer, index_buffers, blocks, garment_indices)
        return [draw, foil], len(hat_indices) // 3
    return [foil], len(hat_indices) // 3


def patch_model(stock, decoder):
    version, blocks = resource._resource_blocks(stock)

    def block_index(tag):
        index, = [i for i, (kind, _) in enumerate(blocks) if kind == tag]
        return index

    def decode(index):
        return resource._decode_entity_data(blocks[index][1])[0]

    writer = resource._load_kv3_layout_patch()

    def encode(index, tree):
        payload = resource._EntityKV3Writer(writer).build(tree)
        decoded, _ = resource._decode_entity_data(payload)
        if resource._semantic_node(decoded) != resource._semantic_node(tree):
            raise ValueError(f"KV3 block {index} failed to round-trip")
        blocks[index] = blocks[index][0], payload

    control_index = block_index(b"CTRL")
    control = decode(control_index)
    meshes = {value(mesh, "m_Name"): mesh for mesh in items(control, "embedded_meshes")}
    counts = {}
    for name in sorted(GARMENT_MESHES):
        mesh = meshes[name]
        index = value(mesh, "m_nDataBlock")
        if blocks[index][0] != b"MDAT" or items(mesh, "m_toolsBuffers"):
            raise ValueError(f"Unexpected garment metadata in {name}")
        data = decode(index)
        scene, = items(data, "m_sceneObjects")
        if any(items(scene, key) for key in ("m_drawBounds", "m_meshlets", "m_rtProxyDrawCalls")):
            raise ValueError(f"Unexpected garment draw metadata in {name}")
        draws = items(scene, "m_drawCalls")
        replacement = []
        cap_by_joint = {}
        counts[name] = 0
        for draw in draws:
            if value(draw, "m_material") in (CLOTHES, WINTER_CROWN, WINTER_TRIM):
                split, count = split_draw(draw, mesh, blocks, decoder, cap_by_joint)
                replacement.extend(split)
                counts[name] += count
            else:
                replacement.append(draw)
        draws[:] = replacement
        if not counts[name]:
            raise ValueError(f"No nightcap triangles in {name}")
        bones = items(field(data, "m_skeleton"), "m_bones")
        for joint, positions in cap_by_joint.items():
            extend_head_bounds(bones[joint], positions)
        for key, bound in (("m_vMinBounds", min), ("m_vMaxBounds", max)):
            bounds = vec3(scene, key)
            for positions in cap_by_joint.values():
                bounds = [bound(old, bound(axis)) for old, axis in zip(bounds, zip(*positions))]
            set_vec3(scene, key, bounds)
        encode(index, data)

    encode(control_index, control)
    rer = block_index(b"RERL")
    blocks[rer] = b"RERL", add_material_reference(blocks[rer][1], VMAT)
    return resource._build_resource_blocks(blocks, version), counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("stock-model", "decoder", "output"):
        parser.add_argument("--" + name, required=True, type=Path)
    args = parser.parse_args()
    if args.output.suffix != ".vmdl_c" or args.output.exists():
        parser.error("output must be a new .vmdl_c path")
    if not args.decoder.is_file():
        parser.error("decoder must point to the meshoptimizer meshopt_decoder.mjs file")
    stock = args.stock_model.read_bytes()
    if hashlib.sha256(stock).hexdigest() != STOCK_SHA256:
        parser.error("expected the installed Rem model from Steam build 27334807")
    payload, counts = patch_model(stock, args.decoder.resolve())
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("xb") as output:
        output.write(payload)
    print(f"Wrote foil to {sum(counts.values())} nightcap triangles across {len(counts)} meshes")
    print(counts)


if __name__ == "__main__":
    main()
