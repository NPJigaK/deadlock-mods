"""Compile and validate Panorama script resources."""

from __future__ import annotations

import struct
import zlib


HEADER_VERSION = 12
RESOURCE_VERSION = {".js": 4, ".css": 3, ".xml": 3}
OUTPUT_EXTENSION = {".js": ".vjs_c", ".css": ".vcss_c", ".xml": ".vxml_c"}
BLOCK_TYPE_DATA = b"DATA"
HEADER = struct.Struct("<IHHII")
BLOCK_RECORD = struct.Struct("<III")


def _align16(buffer: bytearray) -> None:
    """Apply the Resource.Serialize 16-byte alignment, including S2V pad."""

    padding = (-len(buffer)) % 16
    if padding >= 5:
        half_padding = padding // 2
        s2v_start = half_padding - 1
        buffer.extend(b"\x00" * s2v_start)
        buffer.extend(b"S2V")
        padding -= s2v_start + 3
    buffer.extend(b"\x00" * padding)


def _data_for(source: bytes, suffix: str) -> bytes:
    if suffix == ".js":
        return source
    # Panorama's Version 3 style/layout DATA block has no image entries in
    # this prototype.  Crc32.HashToUInt32 and zlib.crc32 use the same standard
    # CRC32 value for these bytes (for example, "123456789" -> CB F4 39 26).
    return struct.pack("<IH", zlib.crc32(source) & 0xFFFFFFFF, 0) + source


def build_resource(source: bytes, suffix: str) -> bytes:
    """Wrap one source file in a minimal DATA-only Source 2 resource."""

    if suffix not in RESOURCE_VERSION:
        raise ValueError(f"unsupported source suffix: {suffix}")
    data = _data_for(source, suffix)

    # Header (16 bytes) + one 12-byte block record = 28 bytes.  The block
    # starts at 32 after the same 16-byte alignment used by VRF serialization.
    output = bytearray(HEADER.pack(0, HEADER_VERSION, RESOURCE_VERSION[suffix], 8, 1))
    block_metadata_offset = len(output) + 4  # position immediately after DATA
    output += BLOCK_TYPE_DATA
    output += struct.pack("<I", 0)  # patched relative offset
    output += struct.pack("<I", len(data))
    _align16(output)
    block_offset = len(output)
    relative_offset = block_offset - block_metadata_offset
    struct.pack_into("<I", output, block_metadata_offset, relative_offset)
    output += data
    struct.pack_into("<I", output, 0, len(output))
    return bytes(output)


def _read_resource(blob: bytes) -> tuple[int, int, bytes]:
    """Validate the emitted header and return (version, block_offset, DATA)."""

    if len(blob) < HEADER.size + BLOCK_RECORD.size:
        raise ValueError("resource is shorter than its header and block record")
    file_size, header_version, version, block_offset, block_count = HEADER.unpack_from(blob)
    if file_size != len(blob):
        raise ValueError(f"resource size header {file_size} != actual {len(blob)}")
    if header_version != HEADER_VERSION or block_offset != 8 or block_count != 1:
        raise ValueError("unexpected minimal resource header")
    record_offset = HEADER.size
    block_type, relative_offset, block_size = BLOCK_RECORD.unpack_from(blob, record_offset)
    if block_type != int.from_bytes(BLOCK_TYPE_DATA, "little"):
        raise ValueError("minimal resource does not contain DATA as its first block")
    metadata_offset_field = record_offset + 4
    body_offset = metadata_offset_field + relative_offset
    if body_offset % 16 != 0:
        raise ValueError("DATA block is not 16-byte aligned")
    if body_offset + block_size != len(blob):
        raise ValueError("DATA block does not reach the resource end")
    return version, body_offset, blob[body_offset : body_offset + block_size]


def _validate_resource(blob: bytes, suffix: str, source: bytes) -> None:
    version, _, data = _read_resource(blob)
    expected_version = RESOURCE_VERSION[suffix]
    if version != expected_version:
        raise ValueError(f"{suffix} resource version {version} != {expected_version}")
    if suffix == ".js":
        expected_data = source
    else:
        expected_data = _data_for(source, suffix)
        stored_crc, image_count = struct.unpack_from("<IH", data, 0)
        if image_count != 0:
            raise ValueError("minimal Panorama wrapper unexpectedly contains images")
        if stored_crc != zlib.crc32(source) & 0xFFFFFFFF:
            raise ValueError("Panorama DATA CRC32 does not match source")
    if data != expected_data:
        raise ValueError("DATA block is not byte-identical to the source wrapper")
