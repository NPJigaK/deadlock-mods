# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pillow>=12", "moderngl"]
# ///
"""Render the foil cap onto the installed hero card art in its original frame."""

import argparse
from pathlib import Path
import sys

import moderngl
from PIL import Image, ImageChops, ImageDraw

sys.dont_write_bytecode = True
MODULE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(MODULE / "prototype"))
from preview import read, render
from rem_nightcap import paint, relief_tile


# Placements give center X, bottom Y, projected width, roll and a height cap.
# A raised head foreshortens the foil tip where the portrait has little headroom.
CARDS = {
    "vyper": ("kali", ((123, 115, 114, 16, None),), ((122, 65, 101, 8, 60),)),
    "mo-krill": (
        "digger",
        ((127, 174, 137, 20, 97), (63, 36, 51, -10, 32)),
        ((137, 152, 129, 12, 87), (75, 59, 53, 7, 43)),
    ),
}
STATES = (("", "Normal"), ("_critical", "Critical"), ("_gloat", "Gloat"))


def place(card, cap, placement):
    center, bottom, width, roll, height_cap = placement
    tile = cap.rotate(roll, Image.Resampling.BICUBIC, expand=True)
    tile = tile.crop(tile.getbbox())
    height = round(tile.height * width / tile.width)
    if height_cap is not None:
        height = min(height, height_cap)
    tile = tile.resize((width, height), Image.Resampling.LANCZOS)
    card.alpha_composite(tile, (round(center - width / 2), bottom - tile.height))


def mask_art(card, mask):
    result = card.copy()
    result.putalpha(ImageChops.multiply(result.getchannel("A"), mask))
    return result


def make_preview(path, cards, mask):
    preview = Image.new("RGB", (632, 324), (26, 32, 43))
    draw = ImageDraw.Draw(preview)
    for index, (label, original, modified) in enumerate(cards):
        x = 12 + index * 208
        draw.text((x + 88, 15), label, anchor="mm", fill=(225, 233, 243))
        for col, (legend, art) in enumerate((("Stock", original), ("Foil", modified))):
            y = 33 + col * 145
            draw.text((x + 101, y + 54), legend, fill=(170, 189, 206))
            masked = mask_art(art, mask).resize((88, 120), Image.Resampling.LANCZOS)
            preview.paste(masked, (x, y), masked)
    preview.save(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hero", choices=(*CARDS, "rem"), default="vyper")
    parser.add_argument("--stock-root", type=Path, required=True)
    parser.add_argument("--cap", type=Path, default=MODULE / ".local/prototype/foil_single.glb")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    images = args.stock_root / "panorama/images"
    with Image.open(images / "hero_badges/hero_image_mask_psd.png") as source:
        mask = source.convert("RGBA").getchannel("A")
    if args.hero == "rem":
        prefix = "familiar"
        _, _, _, normal_map = read(args.cap)
        relief = relief_tile(normal_map)
    else:
        prefix, normal, gloat = CARDS[args.hero]
        ctx = moderngl.create_standalone_context()
        try:
            cap = render(ctx, args.cap, 24, 5)
            raised = render(ctx, args.cap, 24, -12)
        finally:
            ctx.release()

    args.output.mkdir(parents=True)
    cards = []
    for suffix, label in STATES:
        filename = f"{prefix}_card{suffix}_psd.png"
        with Image.open(images / "heroes" / filename) as source:
            original = source.convert("RGBA")
        if original.size != mask.size:
            raise ValueError(f"Unexpected portrait size for {filename}")
        if args.hero == "rem":
            modified = paint(original, suffix, relief)
        else:
            modified = original.copy()
            placements = gloat if suffix == "_gloat" else normal
            for placement in placements:
                place(modified, raised if suffix == "_gloat" else cap, placement)
        modified.save(args.output / filename)
        cards.append((label, original, modified))
    make_preview(args.output / f"{args.hero}-cards-preview.png", cards, mask)


if __name__ == "__main__":
    main()
