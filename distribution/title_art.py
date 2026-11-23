"""Package Freedoom's IWAD title picture as a native Panorama texture."""

from __future__ import annotations

from pathlib import Path
import struct
import zlib

from distribution.doom_audio import wad_lumps
import map_patch


TITLE_TEXTURE = "panorama/images/doom_projector/title_png.vtex"
TITLE_RESOURCE = TITLE_TEXTURE + "_c"
TITLE_WIDTH = 320
TITLE_HEIGHT = 200
PNG_RGBA8888 = 16
NO_LOD = 1 << 3


def title_png(wad_path: Path) -> bytes:
    lumps = {name: data for name, data in wad_lumps(wad_path) if name in {"PLAYPAL", "TITLEPIC"}}
    title = lumps["TITLEPIC"]
    palette = lumps["PLAYPAL"][: 256 * 3]
    width, height, left, top = struct.unpack_from("<HHhh", title)
    if (width, height, left, top) != (TITLE_WIDTH, TITLE_HEIGHT, 0, 0) or len(palette) != 256 * 3:
        raise ValueError("unexpected Freedoom title picture or palette")

    pixels = bytearray(width * height)
    header_size = 8 + width * 4
    positions = struct.unpack_from(f"<{width}I", title, 8)
    for x, position in enumerate(positions):
        filled_rows = 0
        if position < header_size:
            raise ValueError(f"invalid title picture column {x}")
        while position < len(title) and title[position] != 255:
            row, length = struct.unpack_from("<BB", title, position)
            end = position + 4 + length
            if row != filled_rows or row + length > height or end >= len(title):
                raise ValueError(f"invalid title picture post in column {x}")
            pixels[row * width + x : (row + length) * width + x : width] = title[position + 3 : end - 1]
            position = end
            filled_rows += length
        if position >= len(title) or filled_rows != height:
            raise ValueError(f"incomplete title picture column {x}")

    colors = [palette[i : i + 3] + b"\xff" for i in range(0, len(palette), 3)]
    raw = bytearray()
    for row in range(0, len(pixels), width):
        raw.append(0)  # PNG scanline filter None.
        raw.extend(b"".join(colors[index] for index in pixels[row : row + width]))

    def chunk(kind: bytes, content: bytes) -> bytes:
        return struct.pack(">I", len(content)) + kind + content + struct.pack(">I", zlib.crc32(kind + content))

    return b"".join([
        b"\x89PNG\r\n\x1a\n",
        chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)),
        chunk(b"IDAT", zlib.compress(raw)),
        chunk(b"IEND", b""),
    ])


def build_title_resources(wad_path: Path) -> dict[str, bytes]:
    # The v1 DATA block describes a single native PNG. As with stock Panorama
    # textures, the appended PNG starts after the declared resource block data.
    header = struct.pack(
        "<HH4f3H2B3I", 1, NO_LOD, 1.0, 1.0, 1.0, 1.0,
        TITLE_WIDTH, TITLE_HEIGHT, 1, PNG_RGBA8888, 1, 0, 0, 0,
    )
    texture = map_patch._build_resource_blocks([(b"DATA", header)], resource_version=1)
    return {TITLE_RESOURCE: texture + title_png(wad_path)}
