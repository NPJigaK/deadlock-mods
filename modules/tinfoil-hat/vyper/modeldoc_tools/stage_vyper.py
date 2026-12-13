"""Stage the Vyper foil hat against the local build 27334807 ModelDoc export."""

import argparse
import json
from math import isclose, sqrt
from pathlib import Path, PurePosixPath
import re
import shutil
import struct
from uuid import uuid4


MODEL_DIR = Path("models/heroes_staging/viper")
MESH_NAME = "devkey_tinfoil_hat"
DMX_PATH = MODEL_DIR / f"{MESH_NAME}.dmx"
VMAT = "materials/devkey_tinfoil_hat/foil.vmat"
HEADER = b"<!-- dmx encoding binary 9 format model 22 -->\n\0" + bytes(4)
TYPE_FMT = {1: "i", 2: "i", 3: "f", 4: "?", 5: "i", 9: "2f", 10: "3f", 11: "4f", 13: "4f"}


def read_dmx(data):
    if not data.startswith(HEADER):
        raise ValueError("Expected the local binary 9 / model 22 export with no prefix attributes")
    pos = len(HEADER)

    def read(fmt):
        nonlocal pos
        record = struct.Struct("<" + fmt)
        values = record.unpack_from(data, pos)
        pos += record.size
        return values[0] if len(values) == 1 else values

    def string():
        nonlocal pos
        end = data.index(0, pos)
        result = data[pos:end].decode("utf-8")
        pos = end + 1
        return result

    strings = [string() for _ in range(read("i"))]
    elements = [(strings[read("i")], strings[read("i")], read("16s"), {}) for _ in range(read("i"))]
    for _, _, _, attrs in elements:
        for _ in range(read("i")):
            key, kind = strings[read("i")], read("B")
            if kind == 37:
                value = [string() for _ in range(read("i"))]
            elif kind >= 32:
                value = [read(TYPE_FMT[kind - 32]) for _ in range(read("i"))]
            elif kind == 5:
                value = strings[read("i")]
            else:
                value = read(TYPE_FMT[kind])
            attrs[key] = (kind, value)
    if pos != len(data):
        raise ValueError("DMX contains unread bytes")
    return elements


def write_dmx(elements):
    strings = {}
    records = bytearray()
    attrs = bytearray()

    def index(value):
        return strings.setdefault(value, len(strings))

    def append(output, fmt, value):
        parts = value if isinstance(value, tuple) else (value,)
        output.extend(struct.pack("<" + fmt, *parts))

    for class_name, name, element_id, values in elements:
        records.extend(struct.pack("<ii16s", index(class_name), index(name), element_id))
        append(attrs, "i", len(values))
        for key, (kind, value) in values.items():
            attrs.extend(struct.pack("<iB", index(key), kind))
            if kind >= 32:
                append(attrs, "i", len(value))
                for item in value:
                    if kind == 37:
                        attrs.extend(item.encode("utf-8") + b"\0")
                    else:
                        append(attrs, TYPE_FMT[kind - 32], item)
            else:
                append(attrs, TYPE_FMT[kind], index(value) if kind == 5 else value)
    table = b"".join(string.encode("utf-8") + b"\0" for string in strings)
    return HEADER + struct.pack("<i", len(strings)) + table + struct.pack("<i", len(elements)) + records + attrs


def read_hat(path):
    data = path.read_bytes()
    magic, version, total, size, tag = struct.unpack_from("<4sIII4s", data)
    if (magic, version, total, tag) != (b"glTF", 2, len(data), b"JSON"):
        raise ValueError("Expected a GLB v2 file")
    doc = json.loads(data[20:20 + size])
    bin_size, bin_tag = struct.unpack_from("<I4s", data, 20 + size)
    if bin_tag != b"BIN\0" or 28 + size + bin_size != len(data):
        raise ValueError("Expected one embedded GLB buffer")
    root, = doc["scenes"][doc.get("scene", 0)]["nodes"]
    node = doc["nodes"][root]
    if set(node) & {"translation", "rotation", "scale", "skin", "children"}:
        raise ValueError("Expected a single hat mesh with baked placement or a placement matrix")
    primitive, = doc["meshes"][node["mesh"]]["primitives"]
    if primitive.get("mode", 4) != 4:
        raise ValueError("The hat mesh must use triangles")

    def accessor(number, layout, formats):
        item = doc["accessors"][number]
        view = doc["bufferViews"][item["bufferView"]]
        if item["type"] != layout or "sparse" in item or view.get("buffer", 0) != 0:
            raise ValueError("Unexpected GLB accessor layout")
        record = struct.Struct("<" + formats[item["componentType"]])
        stride = view.get("byteStride", record.size)
        start = 28 + size + view.get("byteOffset", 0) + item.get("byteOffset", 0)
        return [record.unpack_from(data, start + i * stride) for i in range(item["count"])]

    attr = primitive["attributes"]
    positions = accessor(attr["POSITION"], "VEC3", {5126: "3f"})
    normals = accessor(attr["NORMAL"], "VEC3", {5126: "3f"})
    texcoords = accessor(attr["TEXCOORD_0"], "VEC2", {5126: "2f"})
    tangents = accessor(attr["TANGENT"], "VEC4", {5126: "4f"})
    indices = [i for i, in accessor(primitive["indices"], "SCALAR", {5121: "B", 5123: "H", 5125: "I"})]
    count = len(positions)
    if not count or count != len(normals) or count != len(texcoords) or count != len(tangents):
        raise ValueError("The position, normal, UV and tangent buffers must agree")
    if not indices or len(indices) % 3 or max(indices) >= count:
        raise ValueError("Invalid triangle indices")
    if "matrix" in node:
        m = node["matrix"]
        columns = [m[i:i + 3] for i in (0, 4, 8)]
        scale = sqrt(sum(x * x for x in columns[0]))
        unit = [[x / scale for x in col] for col in columns] if scale else []
        cross = [unit[0][i - 2] * unit[1][i - 1] - unit[0][i - 1] * unit[1][i - 2] for i in range(3)] if scale else []
        if (not scale or m[3::4] != [0, 0, 0, 1] or
                any(not isclose(sum(x*x for x in col), 1, rel_tol=1e-6) for col in unit) or
                not isclose(sum(x*y for x, y in zip(cross, unit[2])), 1, rel_tol=1e-6)):
            raise ValueError("Placement requires a positive uniform scale, a rotation and a translation")

        def transform(value, basis, offset):
            return tuple(t + sum(axis[i] * x for axis, x in zip(basis, value)) for i, t in enumerate(offset))

        zero = (0, 0, 0)
        positions = [transform(p, columns, m[12:15]) for p in positions]
        normals = [transform(n, unit, zero) for n in normals]
        tangents = [(*transform(t[:3], unit, zero), t[3]) for t in tangents]
    return positions, normals, texcoords, tangents, indices


def hat_dmx(reference, hat, material):
    elements = read_dmx(reference)
    model, = [attrs for cls, _, _, attrs in elements if cls == "DmeModel"]
    mesh, = [attrs for cls, _, _, attrs in elements if cls == "DmeMesh"]
    vertex_data = elements[mesh["currentState"][1]][3]
    head_element, = [i for i, (cls, name, _, _) in enumerate(elements) if (cls, name) == ("DmeJoint", "head")]
    head_joint = model["jointList"][1].index(head_element)
    face_sets = mesh["faceSets"][1]
    first_face_set, *unused_face_sets = face_sets
    material_id = elements[first_face_set][3]["material"][1]
    drop = set(unused_face_sets)
    drop.update(elements[i][3]["material"][1] for i in unused_face_sets)
    mesh["faceSets"] = (33, [first_face_set])
    elements[material_id][3]["mtlName"] = (5, material)

    positions, normals, uv, tangents, triangles = hat
    count = len(positions)
    # The local stock DMX and GLB share vertices and winding. Their axes are
    # related by a cyclic permutation and the GLB position units are meters.
    vertex_data["position$0"] = (42, [(z / .0254, x / .0254, y / .0254) for x, y, z in positions])
    vertex_data["normal$0"] = (42, [(z, x, y) for x, y, z in normals])
    vertex_data["texcoord$0"] = (41, uv)
    vertex_data["tangent$0"] = (43, [(z, x, y, w) for x, y, z, w in tangents])
    for semantic in ("position", "normal", "texcoord", "tangent"):
        vertex_data[f"{semantic}$0Indices"] = (34, list(range(count)))
    joint_count = vertex_data["jointCount"][1]
    vertex_data["blendindices$0"] = (34, [head_joint] * (joint_count * count))
    vertex_data["blendweights$0"] = (35, ([1.0] + [0.0] * (joint_count - 1)) * count)
    faces = [i for k in range(0, len(triangles), 3) for i in (*triangles[k:k + 3], -1)]
    elements[first_face_set][3]["faces"] = (34, faces)
    for cls, _, _, attrs in elements:
        if cls == "DmeExportTags":
            attrs["source"] = (5, "Original Devkey foil mesh using local Vyper bind skeleton")

    retained = [i for i in range(len(elements)) if i not in drop]
    remap = {old: new for new, old in enumerate(retained)}
    remap[-1] = -1
    output = []
    for old in retained:
        cls, name, _, attrs = elements[old]
        if name == "viper_viper":
            name = MESH_NAME
        if old == first_face_set:
            name = f"0..{len(triangles)}"
        for key, (kind, value) in attrs.items():
            if kind == 1:
                attrs[key] = (kind, remap[value])
            elif kind == 33:
                attrs[key] = (kind, [remap[i] for i in value])
        output.append((cls, name, uuid4().bytes_le, attrs))
    return write_dmx(output), head_joint


def stage_vmdl(source):
    original = source.decode("utf-8")
    if MESH_NAME in original:
        raise ValueError("The source VMDL already references the foil hat")
    render_section, = re.findall(r'(^\t{4}_class = "RenderMeshList"\r?\n.*?)(?=^\t{4}\])', original, re.S | re.M)
    lod_section, = re.findall(r'(^\t{4}_class = "LODGroupList"\r?\n.*?)(?=^\t{4}\])', original, re.S | re.M)
    newline = "\r\n" if "\r\n" in original else "\n"
    render_add = newline.join((
        '\t\t\t\t\t{',
        '\t\t\t\t\t\t_class = "RenderMeshFile"',
        f'\t\t\t\t\t\tname = "{MESH_NAME}"',
        f'\t\t\t\t\t\tfilename = "{DMX_PATH.as_posix()}"',
        '\t\t\t\t\t},',
        "",
    ))
    lod_add = newline.join((
        '\t\t\t\t\t\t\t{',
        f'\t\t\t\t\t\t\t\tmesh_name = "{MESH_NAME}"',
        '\t\t\t\t\t\t\t},',
        "",
    ))
    lod_new, total = re.subn(r'^\t{6}\](?=\r?$)', lambda match: lod_add + match[0], lod_section, flags=re.M)
    if total != 4 or lod_section.count('_class = "LODGroup"') != 4:
        raise ValueError(f"Expected four stock LOD groups, got {total} arrays")
    return original.replace(render_section, render_section + render_add, 1).replace(lod_section, lod_new, 1).encode("utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage_name", help="New directory name under the build root")
    parser.add_argument("--build-root", type=Path, required=True, help="Local build export directory containing modeldoc/")
    parser.add_argument("--fit-glb", type=Path, required=True, help="Hat-only GLB placed in model space")
    parser.add_argument("--material", default=VMAT, help="Content-relative .vmat path used by the DMX")
    parser.add_argument("--material-content", type=Path, help="Content root containing the complete foil material folder")
    parser.add_argument("--include-stock", action="store_true", help="Include the local Viewer-exported dependency tree")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]*", args.stage_name):
        parser.error("stage_name must be a single new directory name")
    material = PurePosixPath(args.material)
    if (material.is_absolute() or len(material.parts) < 2 or ".." in material.parts or
            "\\" in args.material or ":" in args.material or material.suffix != ".vmat"):
        parser.error("material must be a relative POSIX .vmat path")
    if args.material_content and not (args.material_content / material).is_file():
        parser.error(f"material missing in the supplied root: {material}")
    stock = args.build_root / "modeldoc"
    output = args.build_root / args.stage_name
    vmdl = stage_vmdl((stock / MODEL_DIR / "viper.vmdl").read_bytes())
    hat = read_hat(args.fit_glb)
    dmx, head_joint = hat_dmx((stock / MODEL_DIR / "viper_viper.dmx").read_bytes(), hat, material.as_posix())
    output.mkdir()
    if args.include_stock:
        shutil.copytree(stock, output, dirs_exist_ok=True, ignore=shutil.ignore_patterns("viper.vmdl"))
    (output / MODEL_DIR).mkdir(parents=True, exist_ok=True)
    (output / MODEL_DIR / "viper.vmdl").write_bytes(vmdl)
    (output / DMX_PATH).write_bytes(dmx)
    if args.material_content:
        shutil.copytree(args.material_content / material.parent, output / material.parent, dirs_exist_ok=True)
    print(f"Staged {len(hat[0])} vertices, {len(hat[4]) // 3} triangles, head joint {head_joint} at 100%")
    print(output)


if __name__ == "__main__":
    main()
