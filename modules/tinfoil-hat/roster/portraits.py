# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pillow>=12", "moderngl"]
# ///
"""Fit the foil caps to the installed roster's original hero cards offline."""

import argparse
import json
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory

import moderngl
import numpy as np
from PIL import Image, ImageChops, ImageDraw

sys.dont_write_bytecode = True
MODULE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(MODULE / "portraits"))
from build_cards import CARDS, place, read, render
from rem_nightcap import paint, relief_tile
from card_details import FOREGROUND, preserve_foreground
from card_placements import PLACEMENTS
from card_cutouts import SECONDARY, prepare_card
from sculpted_caps import HEAD_SCULPTS, cap_path


FRAME = (280, 380)
MASK = Path("panorama/images/hero_badges/hero_image_mask_psd.png")
STATES = {"normal": "", "critical": "_critical", "gloat": "_gloat"}
EXISTING = {"hero_viper": "vyper"}
CUSTOM = {
    "hero_doorman": "doorman", "hero_atlas": "abrams", "hero_punkgoat": "billy",
    **{hero: name for hero, name in HEAD_SCULPTS.items() if hero != "hero_unicorn"},
}


def load_art(root, resource):
    with Image.open((root / resource).with_suffix(".png")) as source:
        return source.convert("RGBA")


def sheet(output, heroes, art, mask, guides=False):
    columns = 6
    counts = 10
    width, height = 140, 190
    dx, dy = width + 18, height + 28
    for start in range(0, len(heroes), counts):
        group = heroes[start:start + counts]
        canvas = Image.new("RGB", (columns * dx + 18, ((len(group) + 1) // 2) * dy + 10), (26, 33, 44))
        draw = ImageDraw.Draw(canvas)
        for index, hero in enumerate(group):
            x = 18 + (index % 2) * 3 * dx
            y = 7 + (index // 2) * dy
            for col, state in enumerate(STATES):
                card = art[hero["hero"], state]
                glare = ImageChops.multiply(card.getchannel("A"), mask.resize(card.size, Image.Resampling.LANCZOS))
                dimmed = ImageChops.multiply(card.getchannel("A"), Image.new("L", card.size, 72))
                card = card.copy()
                card.putalpha(ImageChops.lighter(glare, dimmed) if guides else glare)
                card = card.resize((width, height), Image.Resampling.LANCZOS)
                canvas.paste(card, (x, y + 20), card)
                draw.text((x + 2, y + 3), f'{hero["id"]} {hero["hero"][5:]} · {state[0].upper()}', fill=(236, 239, 243))
                if guides:
                    for row in range(0, 380, 40):
                        at = y + 20 + row // 2
                        draw.text((x - 1, at - 4), str(row), anchor="ra", fill=(165, 177, 192))
                        draw.point((x + 1, at), fill=(179, 192, 207))
                    for line in range(40, 280, 40):
                        draw.point((x + line // 2, y + 20), fill=(179, 192, 207))
                x += dx
        canvas.save(output / f"{'stock' if guides else 'foil'}-{start // counts + 1}.png")


def center_shell(source, target):
    # These meshes are in hero bind space. Move their centre into the foil
    # renderer's orthographic frame without changing surface normals or UVs.
    glb = source.read_bytes()
    size, = struct.unpack_from("<I", glb, 12)
    doc = json.loads(glb[20:20 + size])
    primitive, = doc["meshes"][0]["primitives"]
    accessor = doc["accessors"][primitive["attributes"]["POSITION"]]
    view = doc["bufferViews"][accessor["bufferView"]]
    if accessor["componentType"] != 5126 or "byteStride" in view:
        raise ValueError(f"Expected packed float positions in {source.name}")
    offset = view["byteOffset"] + accessor.get("byteOffset", 0)
    contents = bytearray(glb[28 + size:])
    positions = np.frombuffer(contents, dtype="<f4", count=3 * accessor["count"], offset=offset).reshape(-1, 3)
    low, high = positions.min(axis=0), positions.max(axis=0)
    positions[:] = (positions - (low + high) / 2) * (0.2 / max(high - low)) + (0, 0.085, 0)
    accessor["min"], accessor["max"] = positions.min(axis=0).tolist(), positions.max(axis=0).tolist()
    metadata = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    metadata += b" " * (-len(metadata) % 4)
    header = struct.pack("<4sIII4s", b"glTF", 2, 28 + len(metadata) + len(contents), len(metadata), b"JSON")
    target.write_bytes(header + metadata + struct.pack("<I4s", len(contents), b"BIN\0") + contents)


def build(root, output, cap, custom_caps, stock_only):
    heroes = json.loads((root / "inventory.json").read_text(encoding="utf-8"))
    stock = root / "stock"
    mask = load_art(stock, MASK).getchannel("A")
    originals = {(hero["hero"], state): load_art(stock, resource)
                 for hero in heroes for state, resource in hero["cards"].items()}
    output.mkdir(parents=True, exist_ok=True)
    sheet(output, heroes, originals, mask, guides=True)
    if stock_only:
        return

    expected = {hero["hero"] for hero in heroes} - {*EXISTING, "hero_familiar"}
    if PLACEMENTS.keys() != expected:
        raise ValueError(f"Card placement roster mismatch: {sorted(PLACEMENTS.keys() ^ expected)}")
    context = moderngl.create_standalone_context()
    try:
        angles = {(24, 5), (24, -12)}
        for key, poses in PLACEMENTS.items():
            if key in CUSTOM:
                continue
            angles.update(pose[0] for pose in poses)
        angles.update(angle for poses in SECONDARY.values() for angle, _ in poses)
        caps = {angle: render(context, cap, *angle) for angle in sorted(angles)}
        shells = {}
        with TemporaryDirectory(dir=output) as temp:
            for key, name in CUSTOM.items():
                shell = Path(temp) / f"{name}.glb"
                center_shell(custom_caps[key], shell)
                views = {angle for angle, _ in PLACEMENTS[key]}
                shells[key] = {angle: render(context, shell, *angle) for angle in sorted(views)}
    finally:
        context.release()
    relief = relief_tile(read(cap)[3])
    modified = {}
    for hero in heroes:
        key = hero["hero"]
        for index, (state, suffix) in enumerate(STATES.items()):
            original = originals[key, state]
            card = prepare_card(original, key, index, FRAME)
            if key in EXISTING:
                _, normal, gloat = CARDS[EXISTING[key]]
                for placement in gloat if state == "gloat" else normal:
                    place(card, caps[24, -12] if state == "gloat" else caps[24, 5], placement)
            elif key == "hero_familiar":
                card = paint(card, suffix, relief)
            else:
                angle, placement = PLACEMENTS[key][index]
                cap_layer = Image.new("RGBA", FRAME)
                if key in SECONDARY:
                    secondary_angle, secondary_placement = SECONDARY[key][index]
                    place(cap_layer, caps[secondary_angle], secondary_placement)
                place(cap_layer, shells.get(key, caps)[angle], placement)
                if cap_layer.size != card.size:
                    cap_layer = cap_layer.resize(card.size, Image.Resampling.LANCZOS)
                card.alpha_composite(cap_layer)
                if key in FOREGROUND:
                    card = preserve_foreground(card, original, FOREGROUND[key][index])
            dest = (output / hero["cards"][state]).with_suffix(".png")
            dest.parent.mkdir(parents=True, exist_ok=True)
            card.save(dest)
            modified[key, state] = card
    sheet(output, heroes, modified, mask)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inventory-root", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--cap", type=Path, default=MODULE / ".local/prototype/foil_single.glb")
    for name in CUSTOM.values():
        parser.add_argument(f"--{name}-cap", type=Path, default=cap_path(MODULE / ".local", name))
    parser.add_argument("--stock-only", action="store_true")
    args = parser.parse_args()
    custom_caps = {key: getattr(args, name.replace("-", "_") + "_cap") for key, name in CUSTOM.items()}
    build(args.inventory_root, args.output, args.cap, custom_caps, args.stock_only)


if __name__ == "__main__":
    main()
