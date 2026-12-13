"""Check the compiled companion caps against their fits, skinning and visibility masks."""

import argparse
import json
import math
from pathlib import Path
import struct
import sys


MODULE = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
sys.path.insert(0, str(MODULE / "vyper"))
from compiled_model import VMAT, field, foil_vertex_format, items, prepare_hat, read_hat, resource, value
from companions import EMBEDDED, STANDALONE


# The folded and flying pigeon must never draw together. The cat can disappear
# independently of Calico. Riders follow all six primary Rat King body groups.
GROUPS = {
    "baba_pidge_folded_model": 0x5, "baba_pidge_model": 0x2, "cat_v2": 0x8,
    **{f"ratking_minion{i}_model": 0x3f for i in range(3)},
}


def check(path, mounts, source):
    _, blocks = resource._resource_blocks(path.read_bytes())

    def decode(tag):
        payload, = [payload for kind, payload in blocks if kind == tag]
        return resource._decode_entity_data(payload)[0]

    model = decode(b"DATA")
    meshes = {value(m, "m_Name"): m for m in items(decode(b"CTRL"), "embedded_meshes")}
    count = 0
    for mount in mounts:
        expected, _, _, _, indices = prepare_hat(mount.fit.place(source))
        for name, mask in mount.masks().items():
            mesh = meshes[name]
            index = value(mesh, "m_nMeshIndex")
            group = GROUPS.get(name.split("_lod")[0], 0xffffffffffffffff)
            if (items(model, "m_refLODGroupMasks")[index]["value"] != mask
                    or items(model, "m_refMeshGroupMasks")[index]["value"] != group):
                raise ValueError(f"{name}: unexpected LOD or visibility mask")

            data = resource._decode_entity_data(blocks[value(mesh, "m_nDataBlock")][1])[0]
            scene, = items(data, "m_sceneObjects")
            draws = items(scene, "m_drawCalls")
            draw, = [d for d in draws if value(d, "m_material") == VMAT]
            if mount.replace and any(value(d, "m_material") == mount.material for d in draws):
                raise ValueError(f"{name}: stock hat still drawn")
            bones = items(field(data, "m_skeleton"), "m_bones")
            joint, = [i for i, bone in enumerate(bones) if value(bone, "m_boneName") == mount.bone]
            stream, = items(draw, "m_vertexBuffers")
            vertex = items(mesh, "m_vertexBuffers")[value(stream, "m_hBuffer")]
            stride, layout = foil_vertex_format(vertex)
            offsets = {(key, fmt): offset for key, fmt, offset in layout}
            tag, payload = blocks[value(vertex, "m_nBlockIndex")]
            if tag != b"MVTX" or len(payload) != len(expected) * stride or value(draw, "m_nVertexCount") != len(expected):
                raise ValueError(f"{name}: unexpected cap vertex count")
            for i, point in enumerate(expected):
                start = stride * i
                position = struct.unpack_from("<3f", payload, start + offsets["POSITION", 6])
                bone = payload[start + offsets["BLENDINDICES", 30]]
                weight = payload[start + offsets["BLENDWEIGHT", 28]]
                if (bone, weight) != (joint, 255) or math.dist(point, position) > 1e-5:
                    raise ValueError(f"{name}: misplaced or misweighted cap vertex {i}")

            buffer = items(mesh, "m_indexBuffers")[value(field(draw, "m_indexBuffer"), "m_hBuffer")]
            tag, payload = blocks[value(buffer, "m_nBlockIndex")]
            if (tag != b"MIDX" or value(draw, "m_nIndexCount") != len(indices)
                    or payload != struct.pack(f"<{len(indices)}H", *indices)):
                raise ValueError(f"{name}: incorrect cap triangles")
            count += 1
    print(f"{path.name}: verified {count} companion draws")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inventory", type=Path, required=True)
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--cap", type=Path, default=MODULE / ".local/prototype/foil_single.glb")
    args = parser.parse_args()
    source = read_hat(args.cap)
    paths = {e["hero"]: e["model"] for e in json.loads(args.inventory.read_text(encoding="utf-8"))}
    for hero, mounts in EMBEDDED.items():
        check(args.models / paths[hero], mounts, source)
    for path, mount in STANDALONE.items():
        check(args.models / path, (mount,), source)


if __name__ == "__main__":
    main()
