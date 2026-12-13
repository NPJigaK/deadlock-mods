"""Add a skinned foil hat to the local Vyper compiled model from build 27334807."""

import argparse
from copy import deepcopy
import hashlib
import math
from pathlib import Path, PurePosixPath
import struct
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "doom-projector"))
import map_patch as resource
from distribution.rank_surface import field, set_scalar, set_vec3, vec3
from distribution.screen_material import add_material_reference
from modeldoc_tools.stage_vyper import VMAT, read_hat


STOCK_SHA256 = "eaca817320c8b2dc665177c2c9e6415ad1e3539b26ee2bb6c2eb1158093e012d"
BODY_MATERIAL = "models/heroes_staging/viper/materials/viper_body.vmat"
BODY_LODS = {"viper": 1, "viper_lod1": 2, "viper_lod2": 4, "viper_lod3": 8}
JOINTS = {30: (4, "B"), 14: (4, "H"), 12: (8, "B"), 4: (8, "H")}
FORMATS = {
    "POSITION": {6}, "TEXCOORD": {16, 34, 37}, "NORMAL": {6, 42},
    "TANGENT": {2}, "COLOR": {28}, "BLENDINDICES": set(JOINTS), "BLENDWEIGHT": {11, 28},
}


def foil_vertex_format(descriptor):
    attributes = items(descriptor, "m_inputLayoutFields")
    layout = tuple((value(a, "m_pSemanticName").upper(), value(a, "m_Format"), value(a, "m_nOffset"))
                   for a in attributes)
    if any(fmt not in FORMATS.get(name, ()) for name, fmt, _ in layout):
        return None
    types = {name: fmt for name, fmt, _ in layout}
    if not {"POSITION", "TEXCOORD", "NORMAL", "BLENDINDICES"} <= types.keys():
        return None
    if (types["NORMAL"] == 6) != ("TANGENT" in types):
        return None
    influences, _ = JOINTS[types["BLENDINDICES"]]
    if "BLENDWEIGHT" in types and types["BLENDWEIGHT"] != {4: 28, 8: 11}[influences]:
        return None
    if "BLENDWEIGHT" not in types and influences != 4:
        return None
    return value(descriptor, "m_nElementSizeInBytes"), layout


def encode_foil_vertices(vertex_format, prepared, palette):
    stride, layout = vertex_format
    count = sum(len(points) for points, *_ in prepared.values())
    payload = bytearray(stride * count)
    start = 0
    for joint, (points, uv, normals, tangents, _) in zip(palette, prepared.values()):
        for point, texcoord, normal, tangent in zip(points, uv, normals, tangents):
            for semantic, fmt, offset in layout:
                place = start + offset
                if semantic == "POSITION":
                    struct.pack_into("<3f", payload, place, *point)
                elif semantic == "TEXCOORD":
                    struct.pack_into("<2f" if fmt == 16 else "<2e", payload, place, *texcoord)
                elif semantic == "NORMAL":
                    if fmt == 42:
                        struct.pack_into("<I", payload, place, tangent_frame(normal, tangent))
                    else:
                        struct.pack_into("<3f", payload, place, *normal)
                elif semantic == "TANGENT":
                    struct.pack_into("<4f", payload, place, *tangent)
                elif semantic == "COLOR":
                    struct.pack_into("<I", payload, place, 0xFFFFFFFF)
                elif semantic == "BLENDINDICES":
                    length, kind = JOINTS[fmt]
                    struct.pack_into(f"<{length}{kind}", payload, place, *([joint] * length))
                elif semantic == "BLENDWEIGHT":
                    payload[place] = 255
            start += stride
    return payload


def items(node, name):
    return field(node, name)["items"]


def value(node, name):
    return field(node, name)["value"]


def optional_value(node, name, default=None):
    return value(node, name) if any(entry["name"] == name for entry in node["items"]) else default


def dot(left, right):
    return sum(a * b for a, b in zip(left, right))


def cross(left, right):
    a, b, c = left
    x, y, z = right
    return b * z - c * y, c * x - a * z, a * y - b * x


def tangent_basis(qx, qy):
    x, y = (axis / 511.5 - 1 for axis in (qx, qy))
    z = 1 - abs(x) - abs(y)
    if z < 0:
        x, y = x - math.copysign(-z, x), y - math.copysign(-z, y)
    length = math.hypot(x, y, z)
    x, y, z = x / length, y / length, z / length
    inv = 1 / (1 + abs(z))
    normal = x, y, z
    basis = (1 - x * x * inv, -x * y * inv, -x * math.copysign(1, z))
    return normal, basis, cross(normal, basis)


def read_tangent_frame(frame):
    """Decode the Source 2 R32_UINT frame as a normal and signed tangent."""
    normal, basis, side = tangent_basis((frame >> 12) & 1023, (frame >> 22) & 1023)
    angle = ((frame >> 1) & 2047) * math.tau / 2047
    cosine, sine = math.cos(angle), math.sin(angle)
    tangent = tuple(a * cosine + b * sine for a, b in zip(basis, side))
    return normal, (*tangent, 1 if frame & 1 else -1)


def tangent_frame(normal, tangent):
    # Invert the R32_UINT frame decoded by Source 2 Viewer 21.2 (VBIB.cs,
    # DecompressNormalTangents2). The normal uses octahedral coordinates.
    scale = sum(map(abs, normal))
    x, y, z = (axis / scale for axis in normal)
    if z < 0:
        x, y = math.copysign(1 - abs(y), x), math.copysign(1 - abs(x), y)
    qx, qy = (round((axis + 1) * 511.5) for axis in (x, y))

    # Use the quantized normal's basis to choose the tangent angle.
    _, basis, side = tangent_basis(qx, qy)
    angle = math.atan2(dot(tangent[:3], side), dot(tangent[:3], basis)) % math.tau
    return qy << 22 | qx << 12 | round(angle * 2047 / math.tau) << 1 | int(tangent[3] > 0)


def source_axis(vector):
    x, y, z = vector[:3]
    return z, x, y


def prepare_hat(hat):
    positions, normals, uv, tangents, indices = hat
    positions = [tuple(axis / .0254 for axis in source_axis(p)) for p in positions]
    normals = [source_axis(normal) for normal in normals]
    tangents = [(*source_axis(tangent), tangent[3]) for tangent in tangents]
    return positions, uv, normals, tangents, indices


def extend_head_bounds(bone, positions):
    # The bone box and sphere cover the new vertices in head bind space.
    transform = [item["value"] for item in items(bone, "m_invBindPose")]
    local = [tuple(dot(transform[i:i + 4], (*p, 1)) for i in (0, 4, 8)) for p in positions]
    bounds = field(bone, "m_bbox")
    center, half_size = vec3(bounds, "m_vecCenter"), vec3(bounds, "m_vecSize")
    lo = [min(c - s, min(axis)) for c, s, axis in zip(center, half_size, zip(*local))]
    hi = [max(c + s, max(axis)) for c, s, axis in zip(center, half_size, zip(*local))]
    set_vec3(bounds, "m_vecCenter", [(a + b) / 2 for a, b in zip(lo, hi)])
    set_vec3(bounds, "m_vecSize", [(b - a) / 2 for a, b in zip(lo, hi)])
    radius = max(value(bone, "m_flSphereRadius"), max(math.hypot(*p) for p in local))
    radius, = struct.unpack("<f", struct.pack("<f", radius))
    set_scalar(bone, "m_flSphereRadius", radius, "double")


def add_buffer(buffers, block, count, template=None):
    descriptor = deepcopy(buffers[0] if template is None else template)
    set_scalar(descriptor, "m_nBlockIndex", block, "int32")
    set_scalar(descriptor, "m_nElementCount", count, "uint32")
    set_scalar(descriptor, "m_bMeshoptCompressed", False, "boolean_false")
    set_scalar(descriptor, "m_bCompressedZSTD", False, "boolean_false")
    buffers.append(descriptor)
    return descriptor


def patch_model(stock, hat, material=VMAT):
    if hashlib.sha256(stock).hexdigest() != STOCK_SHA256:
        raise ValueError("expected the installed Vyper model from Steam build 27334807")
    return patch_hats(stock, {"head": hat}, BODY_LODS, BODY_MATERIAL, material)


def patch_hats(stock, hats, body_lods, body_material, material=VMAT, *, replace_template=False):
    version, blocks = resource._resource_blocks(stock)

    def decode(index):
        return resource._decode_entity_data(blocks[index][1])[0]

    def block_index(tag):
        index, = [i for i, (kind, _) in enumerate(blocks) if kind == tag]
        return index

    writer = resource._load_kv3_layout_patch()

    def encode(index, tree):
        payload = resource._EntityKV3Writer(writer).build(tree)
        restored, _ = resource._decode_entity_data(payload)
        if resource._semantic_node(restored) != resource._semantic_node(tree):
            raise ValueError(f"KV3 block {index} failed to round-trip")
        blocks[index] = blocks[index][0], payload

    controls_index = block_index(b"CTRL")
    controls = decode(controls_index)
    model = decode(block_index(b"DATA"))
    model_bones = [entry["value"] for entry in items(field(model, "m_modelSkeleton"), "m_boneName")]
    model_joints = {name: model_bones.index(name) for name in hats}
    masks = [entry["value"] for entry in items(model, "m_refLODGroupMasks")]
    starts = [entry["value"] for entry in items(model, "m_remappingTableStarts")]
    remap = [entry["value"] for entry in items(model, "m_remappingTable")]
    meshes = {value(mesh, "m_Name"): mesh for mesh in items(controls, "embedded_meshes")}
    prepared = {name: prepare_hat(hat) for name, hat in hats.items()}
    positions = [point for points, *_ in prepared.values() for point in points]
    if len(positions) > 65536:
        raise ValueError("The hats exceed the stock 16-bit index format")
    minimum = [min(axis) for axis in zip(*positions)]
    maximum = [max(axis) for axis in zip(*positions)]
    combined_indices = []
    vertex_start = 0
    for points, _, _, _, indices in prepared.values():
        combined_indices.extend(vertex_start + index for index in indices)
        vertex_start += len(points)
    index_bytes = struct.pack(f"<{len(combined_indices)}H", *combined_indices)
    index_block = len(blocks)
    blocks.append((b"MIDX", index_bytes))
    vertices_by_palette = {}

    for name, mask in body_lods.items():
        mesh = meshes[name]
        mesh_index = value(mesh, "m_nMeshIndex")
        mesh_block = value(mesh, "m_nDataBlock")
        if masks[mesh_index] != mask or blocks[mesh_block][0] != b"MDAT":
            raise ValueError(f"Unexpected stock LOD metadata for {name}")
        mesh_data = decode(mesh_block)
        scene, = items(mesh_data, "m_sceneObjects")
        draws = items(scene, "m_drawCalls")
        draw_material = body_material[name] if isinstance(body_material, dict) else body_material
        if isinstance(draw_material, int):
            template = draws[draw_material]
        else:
            template, = [draw for draw in draws if value(draw, "m_material") == draw_material]
        if any(items(scene, key) for key in ("m_drawBounds", "m_meshlets", "m_rtProxyDrawCalls")):
            raise ValueError(f"Unsupported draw metadata in {name}")
        if any(value(draw, "m_nNumMeshlets") or items(draw, "m_rigidMeshParts") for draw in draws):
            raise ValueError(f"Unsupported meshlets or rigid mesh parts in {name}")

        vertex_buffers = items(mesh, "m_vertexBuffers")
        index_buffers = items(mesh, "m_indexBuffers")
        template_stream, = items(template, "m_vertexBuffers")
        vertex_template = vertex_buffers[value(template_stream, "m_hBuffer")]
        index_template = index_buffers[value(field(template, "m_indexBuffer"), "m_hBuffer")]
        vertex_format = foil_vertex_format(vertex_template)
        if vertex_format is None or value(index_template, "m_nElementSizeInBytes") not in (2, 4):
            raise ValueError(f"Unexpected stock vertex or index layout for {name}")
        packed_normal = ("NORMAL", 42) in {(semantic, fmt) for semantic, fmt, _ in vertex_format[1]}
        if optional_value(template, "m_bUseCompressedNormalTangent", False) != packed_normal:
            raise ValueError(f"Unexpected normal packing for {name}")

        bones = items(field(mesh_data, "m_skeleton"), "m_bones")
        bone_names = [value(bone, "m_boneName") for bone in bones]
        palette = tuple(bone_names.index(joint_name) for joint_name in prepared)
        for joint_name, joint in zip(prepared, palette):
            if remap[starts[mesh_index] + joint] != model_joints[joint_name]:
                raise ValueError(f"The mesh and model disagree on {joint_name} for {name}")
        buffer_key = vertex_format, palette
        if buffer_key not in vertices_by_palette:
            vertices_by_palette[buffer_key] = len(blocks)
            payload = encode_foil_vertices(vertex_format, prepared, palette)
            blocks.append((b"MVTX", payload))

        descriptor = add_buffer(vertex_buffers, vertices_by_palette[buffer_key], len(positions), vertex_template)
        # R16G16_FLOAT is already used by Vyper's gun. Unlike the body's SNORM,
        # it represents the foil's repeating UVs outside the unit interval.
        for attribute in items(descriptor, "m_inputLayoutFields"):
            if value(attribute, "m_pSemanticName").upper() == "TEXCOORD" and value(attribute, "m_Format") == 37:
                set_scalar(attribute, "m_Format", 34, "uint32")
        added_indices = add_buffer(index_buffers, index_block, len(index_bytes) // 2, index_template)
        if value(added_indices, "m_nElementSizeInBytes") != 2:
            set_scalar(added_indices, "m_nElementSizeInBytes", 2, "uint32")

        draw = deepcopy(template)
        vertex_handle, = items(draw, "m_vertexBuffers")
        set_scalar(vertex_handle, "m_hBuffer", len(vertex_buffers) - 1, "uint32")
        set_scalar(field(draw, "m_indexBuffer"), "m_hBuffer", len(index_buffers) - 1, "uint32")
        for key in ("m_nStartIndex", "m_nBaseVertex", "m_nAppliedIndexOffset"):
            if optional_value(draw, key, 0):
                set_scalar(draw, key, 0, "int32")
        set_scalar(draw, "m_nVertexCount", len(positions), "int32")
        set_scalar(draw, "m_nIndexCount", len(index_bytes) // 2, "int32")
        resource._set_object_value(draw, "m_material", resource._string(material, field(draw, "m_material")))
        if replace_template:
            draws[draws.index(template)] = draw
        else:
            draws.append(draw)
        set_vec3(scene, "m_vMinBounds", [min(a, b) for a, b in zip(vec3(scene, "m_vMinBounds"), minimum)])
        set_vec3(scene, "m_vMaxBounds", [max(a, b) for a, b in zip(vec3(scene, "m_vMaxBounds"), maximum)])
        for joint, (points, *_) in zip(palette, prepared.values()):
            extend_head_bounds(bones[joint], points)
        encode(mesh_block, mesh_data)

    encode(controls_index, controls)
    index = block_index(b"RERL")
    existing = blocks[index][1]
    start, count = struct.unpack_from("<II", existing)
    names = []
    for record in range(start, start + 16 * count, 16):
        offset, = struct.unpack_from("<q", existing, record + 8)
        name = record + 8 + offset
        names.append(existing[name:existing.index(0, name)].decode())
    if material not in names:
        blocks[index] = b"RERL", add_material_reference(existing, material)
    return resource._build_resource_blocks(blocks, version)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stock-model", required=True, type=Path)
    parser.add_argument("--fit-glb", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path, help="New .vmdl_c path")
    parser.add_argument("--material", default=VMAT, help="Logical material resource name ending in .vmat")
    args = parser.parse_args()
    material = PurePosixPath(args.material)
    if (material.is_absolute() or ".." in material.parts or material.suffix != ".vmat"
            or ":" in args.material or "\\" in args.material):
        parser.error("material must be a content-relative .vmat path")
    if args.output.suffix != ".vmdl_c" or args.output.exists():
        parser.error("output must be a new .vmdl_c path")
    hat = read_hat(args.fit_glb)
    try:
        payload = patch_model(args.stock_model.read_bytes(), hat, material.as_posix())
    except ValueError as exc:
        parser.error(str(exc))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("xb") as output:
        output.write(payload)
    print(f"{args.output}: {len(hat[0])} hat vertices and {len(hat[4]) // 3} triangles in four LODs")


if __name__ == "__main__":
    main()
