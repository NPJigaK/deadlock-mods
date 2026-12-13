# /// script
# requires-python = ">=3.14"
# dependencies = ["numpy", "pillow"]
# ///
"""Write the foil material against a local Deadlock pbr.vfx material schema."""

import argparse
from copy import deepcopy
from pathlib import Path
import re
import struct
import sys

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "doom-projector"))
import map_patch as source2
from distribution.screen_material import add_material_reference


FOIL_DIR = "materials/devkey_tinfoil_hat"
MATERIAL = f"{FOIL_DIR}/foil.vmat"
CONSTANTS = struct.Struct("<HH4f3H2B3I")


def read_source(path):
    source = path.read_text(encoding="ascii")
    values = {}
    for name in ("TextureColor1", "TextureMetalness1", "TextureRoughness1", "g_vSolidOutlineTint1"):
        match = re.search(rf'"{name}"\s+"([^"]+)"', source)
        if match is None:
            raise ValueError(f"Missing foil material parameter {name}")
        value = match[1]
        if value.startswith("[") and value.endswith("]"):
            values[name] = [float(channel) for channel in value[1:-1].split()]
        elif name == "TextureColor1":
            values[name] = path.with_name(Path(value).name)
        else:
            raise ValueError(f"Expected a foil material vector for {name}")
    return values


def texture(mips, processing=None):
    height, width, channels = mips[0].shape
    if channels != 4 or mips[0].dtype != np.uint8:
        raise ValueError("Source 2 RGBA8888 textures need four byte channels")
    header = CONSTANTS.pack(1, 0, 1.0, 1.0, 1.0, 1.0, width, height, 1, 4, len(mips), 0, 0, 0)
    blocks = [(b"DATA", header)]
    if processing is not None:
        blocks.insert(0, (b"RED2", processing))
    # Source 2 stores the smallest mip first, after the resource's DATA block.
    return source2._build_resource_blocks(blocks, 1) + b"".join(
        mip.tobytes() for mip in reversed(mips)
    )


def flat_rgba(values):
    return texture([np.rint(np.array(values) * 255).clip(0, 255).astype(np.uint8).reshape(1, 1, 4)])


def color_metalness(color, metalness):
    if not isinstance(color, Path):
        return flat_rgba([*color[:3], metalness])

    with Image.open(color) as source:
        mip = source.convert("RGB")
    width, height = mip.size
    if width != height or width & (width - 1):
        raise ValueError("Expected a square power-of-two foil color map")

    # Deadlock's PBR color texture stores metalness in the alpha channel.
    alpha = round(max(0, min(1, metalness)) * 255)
    mips = []
    while True:
        rgba = np.empty((mip.height, mip.width, 4), dtype=np.uint8)
        rgba[:, :, :3] = np.asarray(mip)
        rgba[:, :, 3] = alpha
        mips.append(rgba)
        if mip.width == 1:
            return texture(mips)
        side = mip.width // 2
        mip = mip.resize((side, side), Image.Resampling.BOX)


def hemi_oct_edit_info():
    dependencies = []
    for processor, fingerprint in (
        ("Texture Compiler Version", 11),
        ("Texture Compiler Version Mip HemiOctIsoRoughness_RG_B", 1),
    ):
        entry = {"kind": "object", "items": []}
        for name, kind, value in (
            ("m_String", "string", processor),
            ("m_CompilerIdentifier", "string", "CompileTexture"),
            ("m_nFingerprint", "uint32", fingerprint),
            ("m_nUserData", "uint32", 0),
        ):
            source2._set_object_value(entry, name, {"kind": kind, "value": value})
        dependencies.append(entry)
    edit_info = {"kind": "object", "items": []}
    for name in ("m_InputDependencies", "m_AdditionalInputDependencies", "m_ArgumentDependencies", "m_AdditionalRelatedFiles"):
        source2._set_object_value(edit_info, name, {"kind": "array", "items": []})
    source2._set_object_value(edit_info, "m_SpecialDependencies", {"kind": "array", "items": dependencies})
    return source2._EntityKV3Writer(source2._load_kv3_layout_patch()).build(edit_info)


def normal_roughness(path, roughness):
    with Image.open(path) as normal:
        vectors = np.array(normal.convert("RGB"), dtype=np.float32) / 127.5 - 1.0
    if vectors.shape != (1024, 1024, 3) or (vectors[:, :, 2] <= 0).any():
        raise ValueError("Expected the 1024-square, positive-Z foil normal map")

    # Invert the Source 2 HemiOct decode. The two encoded coordinates
    # reconstruct x = r + g - 256/255 and y = r - g before normalization.
    mips = []
    while True:
        xy = vectors[:, :, :2] / np.abs(vectors).sum(axis=2, keepdims=True)
        x, y = xy.transpose(2, 0, 1)
        packed = np.empty((*x.shape, 4), dtype=np.float32)
        packed[:, :, 0] = (x + y + 256 / 255) / 2
        packed[:, :, 1] = (x - y + 256 / 255) / 2
        packed[:, :, 2] = roughness
        packed[:, :, 3] = 1
        mips.append(np.rint(packed * 255).clip(0, 255).astype(np.uint8))
        if x.shape[0] == 1:
            break
        side = x.shape[0] // 2
        unit = vectors / np.linalg.norm(vectors, axis=2, keepdims=True)
        vectors = unit.reshape(side, 2, side, 2, 3).mean(axis=(1, 3))
    return texture(mips, hemi_oct_edit_info())


def patch_material(template, overrides, outline):
    version, raw_blocks = source2._resource_blocks(template)
    blocks = dict(raw_blocks)
    model, _ = source2._decode_entity_data(blocks[b"DATA"])
    field = source2._object_value
    replace = source2._set_object_value
    if field(model, "m_shaderName")["value"] != "pbr.vfx":
        raise ValueError("Foil needs an installed Deadlock pbr.vfx material as a template")
    new_name = source2._string(MATERIAL, field(model, "m_materialName"))
    replace(model, "m_materialName", new_name)
    referenced = set()
    remaining = set(overrides)
    for param in field(model, "m_textureParams")["items"]:
        name = field(param, "m_name")["value"]
        value = field(param, "m_pValue")
        if name in overrides:
            value["value"] = overrides[name]
            remaining.remove(name)
        referenced.add(value["value"])
    if remaining:
        raise ValueError(f"Foil texture binding slots missing: {sorted(remaining)}")

    flags = field(model, "m_intParams")["items"]
    backfaces = next((row for row in flags if field(row, "m_name")["value"] == "F_RENDER_BACKFACES"), None)
    if backfaces is None:
        backfaces = deepcopy(flags[0])
        replace(backfaces, "m_name", source2._string("F_RENDER_BACKFACES", field(backfaces, "m_name")))
        flags.append(backfaces)
        flags.sort(key=lambda row: field(row, "m_name")["value"])
    replace(backfaces, "m_nValue", source2._scalar_like(field(backfaces, "m_nValue"), 1))

    for vector in field(model, "m_vectorParams")["items"]:
        if field(vector, "m_name")["value"] == "g_vSolidOutlineTint1":
            value = field(vector, "m_value")
            replace(vector, "m_value", source2._number_array_like(value, outline))
            break

    references = struct.pack("<II", 8, 0)
    for path in sorted(referenced):
        references = add_material_reference(references, path)
    encoded = source2._EntityKV3Writer(source2._load_kv3_layout_patch()).build(model)
    reopened, _ = source2._decode_entity_data(encoded)
    if source2._semantic_node(reopened) != source2._semantic_node(model):
        raise ValueError("Foil material did not survive a Source 2 read-back")
    return source2._build_resource_blocks([
        (b"RERL", references), (b"DATA", encoded), (b"INSG", blocks[b"INSG"]),
    ], version)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--template", type=Path, required=True)
    parser.add_argument("--source-material", type=Path, required=True)
    parser.add_argument("--output-root", type=Path, required=True)
    args = parser.parse_args()
    source = read_source(args.source_material)
    names = {
        "g_tColor": "foil_color", "g_tNormalRoughness": "foil_normal_roughness",
        "g_tAmbientOcclusion": "foil_white", "g_tTintMaskRimLightMask": "foil_white",
        "g_tNprOutlineMask": "foil_outline", "g_tNprTransmissiveColor": "foil_shadow",
    }
    resources = {
        "foil_color": color_metalness(source["TextureColor1"], source["TextureMetalness1"][0]),
        "foil_normal_roughness": normal_roughness(
            args.source_material.with_name("foil_normal.png"), source["TextureRoughness1"][0]
        ),
        "foil_white": flat_rgba([1.0, 1.0, 1.0, 1.0]),
        "foil_outline": flat_rgba([0.823, 0.823, 0.823, 1.0]),
        "foil_shadow": flat_rgba([0.22, 0.23, 0.26, 1.0]),
    }
    material = patch_material(
        args.template.read_bytes(), {slot: f"{FOIL_DIR}/{name}.vtex" for slot, name in names.items()},
        source["g_vSolidOutlineTint1"],
    )
    dest = args.output_root / FOIL_DIR
    dest.mkdir(parents=True, exist_ok=False)
    for name, data in resources.items():
        (dest / f"{name}.vtex_c").write_bytes(data)
    (dest / "foil.vmat_c").write_bytes(material)
    print(f"Wrote foil material and {len(resources)} textures to {dest}")


if __name__ == "__main__":
    main()
