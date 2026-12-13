# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pillow", "scipy"]
# ///
"""Stage the shared Source 2 material from the approved, original single-spike GLB."""

import argparse
import io
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter


LOCAL = Path(__file__).resolve().parents[1] / ".local"
GLB_PATH = LOCAL / "prototype" / "foil_single.glb"
MATERIAL_PATH = "materials/devkey_tinfoil_hat"
DEFAULT_ROOT = LOCAL / "vyper" / "material_content"


def fold_contrast(slopes, radius, gain):
    # The sculpt stores negative height gradients. Diverging slopes mark
    # ridges, converging slopes mark recesses. Wrap across the UV seam.
    x, y = slopes.transpose(2, 0, 1)
    curvature = (
        np.roll(x, -radius, axis=1) - np.roll(x, radius, axis=1)
        + np.roll(y, -radius, axis=0) - np.roll(y, radius, axis=0)
    )
    return np.tanh(gain * curvature)


def foil_maps(source_normal, scale, tint):
    normal = np.asarray(source_normal.convert("RGB"), dtype=np.float32) / 127.5 - 1.0
    if normal.shape != (1024, 1024, 3) or (normal[:, :, 2] <= 0).any():
        raise ValueError("Expected the 1024-square, positive-Z foil normal map")

    # At play distance the cap is about 70 pixels wide. Boost the slopes of
    # broad folds that survive mips 4 and 5 without sharpening the fine wrinkles.
    slopes = normal[:, :, :2] * scale / normal[:, :, 2:]
    folds = gaussian_filter(slopes, sigma=12, axes=(0, 1), mode="wrap")
    normal[:, :, :2] = slopes + 1.55 * folds
    normal[:, :, 2] = 1
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    baked_normal = np.rint((normal + 1.0) * 127.5).clip(0, 255).astype(np.uint8)

    # Shade both broad folds and tight creases without baking a particular
    # light direction into the silver. The shader supplies the moving glints.
    silver = (0.785 + 0.22 * fold_contrast(folds, radius=20, gain=4.0)
              + 0.065 * fold_contrast(slopes, radius=5, gain=2.4))
    color = silver[:, :, None] * np.asarray(tint, dtype=np.float32)
    color = Image.fromarray(np.rint(color * 255).clip(0, 255).astype(np.uint8))
    return Image.fromarray(baked_normal), color.resize((512, 512), Image.Resampling.BOX)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-root", type=Path, default=DEFAULT_ROOT,
                        help="Content root for the materials directory")
    destination = parser.parse_args().output_root / MATERIAL_PATH
    with GLB_PATH.open("rb") as stream:
        magic, version, _ = struct.unpack("<4sII", stream.read(12))
        json_length, json_type = struct.unpack("<I4s", stream.read(8))
        if (magic, version, json_type) != (b"glTF", 2, b"JSON"):
            raise ValueError("Expected a glTF 2.0 binary with a JSON chunk")
        model = json.loads(stream.read(json_length))
        bin_length, bin_type = struct.unpack("<I4s", stream.read(8))
        if bin_type != b"BIN\0":
            raise ValueError("Missing glTF BIN chunk")
        payload = stream.read(bin_length)

    material = model["materials"][0]
    normal_texture = material["normalTexture"]
    texture = model["textures"][normal_texture["index"]]
    normal_image = model["images"][texture["source"]]
    view = model["bufferViews"][normal_image["bufferView"]]
    start = view.get("byteOffset", 0)
    length = view["byteLength"]
    pbr = material["pbrMetallicRoughness"]
    with Image.open(io.BytesIO(payload[start : start + length])) as source_normal:
        normal, color = foil_maps(source_normal, normal_texture.get("scale", 1.0), pbr["baseColorFactor"][:3])
    metal = pbr["metallicFactor"]
    rough = 0.17
    # TextureNormal1 keeps green in the authored tangent convention until the
    # model can be checked in ModelDoc and in Deadlock's lighting.
    vmat = f'''"Layer0"
{{
    "shader" "pbr.vfx"
    "F_RENDER_BACKFACES" "{int(material["doubleSided"])}"
    "F_SOLID_COLOR_OUTLINE" "1"
    "F_USE_NPR_LIGHTING" "1"
    "F_USE_STATUS_EFFECTS_PROXY" "1"
    "TextureColor1" "{MATERIAL_PATH}/foil_color.png"
    "TextureMetalness1" "[{metal} {metal} {metal} 0.0]"
    "TextureRoughness1" "[{rough} {rough} {rough} 0.0]"
    "TextureNormal1" "{MATERIAL_PATH}/foil_normal.png"
    "g_vSolidOutlineTint1" "[0.13 0.14 0.16 0.0]"
}}
'''
    destination.mkdir(parents=True, exist_ok=True)
    normal.save(destination / "foil_normal.png")
    color.save(destination / "foil_color.png")
    (destination / "foil.vmat").write_text(vmat, encoding="ascii", newline="\n")


if __name__ == "__main__":
    main()
