"""Retarget the game's opaque unlit Panorama material to the rank atlas."""

from __future__ import annotations

import struct

import map_patch


TEMPLATE_PATH = "dev/panorama_world_panel_opaque.vmat_c"
RANK_MATERIAL_PATH = "models/hideout/materials/hideout_inworld_rank_pano.vmat_c"
SCREEN_MATERIAL = "materials/doom_projector/screen.vmat"
RESOURCE_PATH = SCREEN_MATERIAL + "_c"

KV3_HEADER = struct.Struct("<I16sIHHiiiiHH18i")
TYPE_START = 120
RESOURCE_ID_SEED = 0xEDABCDEF
HASH_MULTIPLIER = 0x5BD1E995
UINT32_MASK = (1 << 32) - 1


def material_data(resource):
    return dict(map_patch._resource_blocks(resource)[1])[b"DATA"]


def resource_id(path):
    """Source 2 uses MurmurHash64B for a compiled resource's logical path."""
    data = path.encode()
    high = RESOURCE_ID_SEED ^ len(data)
    low = 0

    def multiply(value):
        return value * HASH_MULTIPLIER & UINT32_MASK

    def digest_word(offset):
        digest = multiply(struct.unpack_from("<I", data, offset)[0])
        return multiply(digest ^ digest >> 24)

    end = len(data) // 8 * 8
    for offset in range(0, end, 8):
        high = multiply(high) ^ digest_word(offset)
        low = multiply(low) ^ digest_word(offset + 4)
    if len(data) - end >= 4:
        high = multiply(high) ^ digest_word(end)
        end += 4
    if end < len(data):
        low = multiply(low ^ int.from_bytes(data[end:], "little"))
    high = multiply(high ^ low >> 18)
    low = multiply(low ^ high >> 22)
    high = multiply(high ^ low >> 17)
    low = multiply(low ^ high >> 19)
    return high << 32 | low


def add_material_reference(block, path):
    table, count = struct.unpack_from("<II", block)
    references = []
    for pos in range(table, table + count * 16, 16):
        identifier, offset = struct.unpack_from("<Qq", block, pos)
        address = pos + 8 + offset
        name = block[address:block.index(0, address)].decode()
        if resource_id(name) != identifier:
            raise ValueError(f"unexpected stock resource id for {name}")
        references.append((identifier, name))
    references.append((resource_id(path), path))
    index = bytearray(struct.pack("<II", 8, len(references)))
    names = bytearray()
    strings_start = 8 + len(references) * 16
    for identifier, name in sorted(references):
        string_address = strings_start + len(names)
        index.extend(struct.pack("<Qq", identifier, string_address - (len(index) + 8)))
        names.extend(name.encode() + b"\0")
    return bytes(index + names)


def material_frames(data):
    header = list(KV3_HEADER.unpack_from(data))
    if header[0] != 0x4B563305 or header[2:5] != [1, 0, 16384] or header[13:17] != [1, 6, 0, 2]:
        raise ValueError("stock material no longer uses one six-byte Source 2 LZ4 expression")
    end_frame1 = TYPE_START + header[18]
    end_frame2 = end_frame1 + header[20]
    frame1 = data[TYPE_START:end_frame1]
    frame2 = data[end_frame1:end_frame2]
    expression = data[end_frame2:-4]
    if len(expression) != 7 or data[-4:] != b"\x00\xdd\xee\xff":
        raise ValueError("unexpected stock Panorama material expression framing")
    if map_patch._decompress_lz4(expression, 6)[::5] != b"\x19\x00":
        raise ValueError("stock Panorama material expression is no longer a texture lookup")
    return header, frame1, frame2, expression


def retarget_material(template, rank_material):
    header, frame1, frame2, _ = material_frames(material_data(template))
    _, _, _, rank_expression = material_frames(material_data(rank_material))
    buffer1 = map_patch._decompress_lz4(frame1, header[17])
    layout = map_patch._load_kv3_layout_patch()
    kv3 = layout._load_decoder()
    lanes, _, _ = kv3.split_scalar_lanes(buffer1, "material_aux", header[5], header[15], header[6], header[7])
    string_count = lanes.four.i32()
    strings = kv3.parse_string_pool(lanes.one, string_count)
    old_name = TEMPLATE_PATH.removesuffix("_c")
    if strings.count(old_name) != 1 or strings.count("uiTexture") != 1 or "F_UNLIT" not in strings:
        raise ValueError("opaque template lacks its expected name, render attribute or unlit feature")
    replacements = {old_name: SCREEN_MATERIAL, "uiTexture": "inWorldRankTexture"}
    one = b"".join(replacements.get(value, value).encode() + b"\0" for value in strings)
    one += lanes.one.read(lanes.one.remaining)
    buffer1 = layout._KV3Writer._pack_lanes(one, lanes.two.data, lanes.four.data, lanes.eight.data)
    header[5] = len(one)
    header[17] = len(buffer1)
    frame1 = map_patch._lz4_literal_block(buffer1)
    header[18] = len(frame1)
    header[11] = header[17] + header[19]
    header[12] = header[18] + header[20]
    new_data = KV3_HEADER.pack(*header) + frame1 + frame2 + rank_expression + b"\x00\xdd\xee\xff"
    material_frames(new_data)
    version, blocks = map_patch._resource_blocks(template)
    return map_patch._build_resource_blocks(
        [(tag, new_data if tag == b"DATA" else body) for tag, body in blocks],
        version,
    )
