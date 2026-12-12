# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow>=12"]
# ///
"""Replace a stock Panorama hero card while retaining its texture layout."""

import argparse
from io import BytesIO
from pathlib import Path
import struct

from PIL import Image, ImageChops


FALLBACK_BYTES = 1024


def compile_texture(template: bytes, image: Image.Image) -> bytes:
    end, header, version, offset, count = struct.unpack_from("<IHHII", template)
    if (header, version, offset, count, template[16:20]) != (12, 1, 8, 2, b"RED2"):
        raise ValueError("Expected a stock hero card with RED2 and DATA")
    tag, relative, length = struct.unpack_from("<4sII", template, 28)
    start = 32 + relative
    if (tag, length, start + length) != (b"DATA", 1076, end):
        raise ValueError("Unexpected texture data layout")
    info = struct.unpack_from("<HH16x3H2B6I", template, start)
    width, height = info[2:4]
    mip_count = max(width, height).bit_length()
    if not width or not height or info != (1, 8, width, height, 1, 28, mip_count, 0, 8, 1, 1, 8, FALLBACK_BYTES):
        raise ValueError("Expected a BGRA8888 hero card with a full mip chain and 32x32 DXT5 fallback")
    if image.mode != "RGBA" or image.size != (width, height):
        raise ValueError(f"Expected a {width}x{height} RGBA PNG")
    # The shorter axis of a 240x320 card reaches one texel before the final mip.
    sizes = [(max(1, width >> i), max(1, height >> i)) for i in range(mip_count)]
    if len(template) != end + sum(w * h * 4 for w, h in sizes):
        raise ValueError("Invalid mip payload length")
    original = Image.frombytes("RGBA", image.size, template[-width * height * 4:], "raw", "BGRA")
    bounds = ImageChops.difference(image, original).getbbox(alpha_only=False)
    if not bounds:
        return template
    same_alpha = ImageChops.difference(image.getchannel("A"), original.getchannel("A")).getbbox() is None

    # Keep the stock layout and rebuild the inline fallback and affected mip pixels.
    fallback = BytesIO()
    image.resize((32, 32), Image.Resampling.BOX).save(fallback, "DDS", pixel_format="DXT5")
    dds = fallback.getvalue()
    if dds[84:88] != b"DXT5" or len(dds) != 128 + FALLBACK_BYTES:
        raise ValueError("Unexpected DDS fallback format")
    result = bytearray(template)
    result[end - FALLBACK_BYTES:end] = dds[128:]
    if same_alpha:
        # BC3 stores alpha in the first eight bytes of each sixteen-byte block.
        for offset in range(end - FALLBACK_BYTES, end, 16):
            result[offset:offset + 8] = template[offset:offset + 8]
    left, top, right, bottom = bounds
    cursor = len(result)
    for w, h in sizes:
        size = w * h * 4
        cursor -= size
        mip = image
        if (w, h) != image.size:
            region = (left*w//width, top*h//height, (right*w+width-1)//width, (bottom*h+height-1)//height)
            mip = Image.frombytes("RGBA", (w, h), template[cursor:cursor + size], "raw", "BGRA")
            mip.paste(image.resize((w, h), Image.Resampling.BOX).crop(region), region)
        result[cursor:cursor + size] = mip.tobytes("raw", "BGRA")
        if same_alpha:
            result[cursor + 3:cursor + size:4] = template[cursor + 3:cursor + size:4]
    return bytes(result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("template", "png", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    args = parser.parse_args()
    if args.output.suffix != ".vtex_c" or args.output.exists():
        parser.error("Output must be a new .vtex_c file")
    with Image.open(args.png, formats=["PNG"]) as image:
        data = compile_texture(args.template.read_bytes(), image)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("xb") as stream:
        stream.write(data)


if __name__ == "__main__":
    main()
