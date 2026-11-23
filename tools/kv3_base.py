"""BinaryKV3 v5 scalar lanes and structural decoder."""

from __future__ import annotations

import hashlib
import math
import struct
from dataclasses import dataclass
from typing import Any


BINARY_KV3_V5_MAGIC = 0x4B563305
GENERIC_KV3_FORMAT_GUID = bytes.fromhex("7c161274e9069846aff2e63eb59037e7")
BUFFER_TRAILER = 0xFFEEDD00
VALID_KV_FLAGS = frozenset(range(1, 7))
MAX_CONTAINER_ELEMENTS = 2_000_000


def decompress_zstd(frame: bytes) -> bytes:
    try:
        from compression import zstd
    except ImportError as exc:
        raise RuntimeError("Zstandard-compressed KV3 requires Python 3.14 or newer") from exc
    return zstd.decompress(frame)


class DecodeError(RuntimeError):
    def __init__(self, stage: str, message: str):
        super().__init__(message)
        self.stage = stage


@dataclass
class ByteStream:
    name: str
    data: bytes
    position: int = 0

    @property
    def remaining(self) -> int:
        return len(self.data) - self.position

    def read(self, size: int) -> bytes:
        if size < 0 or size > self.remaining:
            raise DecodeError(
                "binary_kv3_decode",
                f"{self.name} exhausted: requested={size} remaining={self.remaining} position={self.position}",
            )
        start = self.position
        self.position += size
        return self.data[start : start + size]

    def unpack(self, fmt: str) -> Any:
        raw = self.read(struct.calcsize(fmt))
        return struct.unpack(fmt, raw)[0]

    def u8(self) -> int:
        return self.unpack("<B")

    def i8(self) -> int:
        return self.unpack("<b")

    def u16(self) -> int:
        return self.unpack("<H")

    def i16(self) -> int:
        return self.unpack("<h")

    def u32(self) -> int:
        return self.unpack("<I")

    def i32(self) -> int:
        return self.unpack("<i")

    def u64(self) -> int:
        return self.unpack("<Q")

    def i64(self) -> int:
        return self.unpack("<q")

    def f32(self) -> float:
        return self.unpack("<f")

    def f64(self) -> float:
        return self.unpack("<d")


@dataclass(frozen=True)
class TypeToken:
    base: int
    flag: int | None
    extra: int | None


TYPE_NAMES = {
    1: "null",
    2: "boolean",
    3: "int64",
    4: "uint64",
    5: "double",
    6: "string",
    7: "binary_blob",
    8: "array",
    9: "object",
    10: "array_typed",
    11: "int32",
    12: "uint32",
    13: "boolean_true",
    14: "boolean_false",
    15: "int64_zero",
    16: "int64_one",
    17: "double_zero",
    18: "double_one",
    19: "float",
    20: "int16",
    21: "uint16",
    22: "int8",
    23: "uint8",
    24: "array_type_byte_length",
    25: "array_type_auxiliary_buffer",
    26: "uint32_zero",
    27: "uint32_one",
}


class TypeReader:
    """Read the v3+ BinaryKV3 type stream with bounded flag handling."""

    def __init__(self, stream: ByteStream):
        self.stream = stream
        self.token_count = 0
        self.flag_bytes = 0
        self.extra_bytes = 0

    def read(self) -> TypeToken:
        raw = self.stream.u8()
        flag = None
        extra = None
        if raw & 0x80:
            flag = self.stream.u8()
            self.flag_bytes += 1
            if flag not in VALID_KV_FLAGS:
                raise DecodeError("binary_kv3_decode", f"unexpected KVFlag {flag}")
        if raw & 0x40:
            extra = self.stream.u8()
            self.extra_bytes += 1
        base = raw & 0x3F
        if base not in TYPE_NAMES:
            raise DecodeError("binary_kv3_decode", f"unknown DATA node type {base} (raw=0x{raw:02x})")
        self.token_count += 1
        return TypeToken(base=base, flag=flag, extra=extra)


@dataclass
class ScalarLanes:
    label: str
    one: ByteStream
    two: ByteStream
    four: ByteStream
    eight: ByteStream


def align_up(value: int, alignment: int) -> int:
    return (value + alignment - 1) & ~(alignment - 1)


def _checked_slice(data: bytes, start: int, size: int, label: str) -> bytes:
    if start < 0 or size < 0 or start > len(data) or size > len(data) - start:
        raise DecodeError("binary_kv3_layout", f"{label} escapes input: start={start} size={size} input={len(data)}")
    return data[start : start + size]


def split_scalar_lanes(
    data: bytes,
    label: str,
    count_one: int,
    count_two: int,
    count_four: int,
    count_eight: int,
    *,
    start_offset: int = 0,
) -> tuple[ScalarLanes, int, list[dict[str, Any]]]:
    counts = (count_one, count_two, count_four, count_eight)
    if any(value < 0 for value in counts):
        raise DecodeError("binary_kv3_layout", f"negative lane count in {label}: {counts}")
    if start_offset < 0 or start_offset > len(data):
        raise DecodeError("binary_kv3_layout", f"invalid lane start in {label}: {start_offset}")

    position = start_offset
    padding: list[dict[str, Any]] = []

    def align_for(alignment: int) -> None:
        nonlocal position
        aligned = align_up(position, alignment)
        skipped = _checked_slice(data, position, aligned - position, f"{label}.align{alignment}")
        if skipped:
            padding.append(
                {
                    "alignment": alignment,
                    "bytes": len(skipped),
                    "nonzero_bytes": sum(value != 0 for value in skipped),
                    "sha256": hashlib.sha256(skipped).hexdigest(),
                }
            )
        position = aligned

    one = _checked_slice(data, position, count_one, f"{label}.bytes1")
    position += count_one
    if count_two:
        align_for(2)
        two = _checked_slice(data, position, count_two * 2, f"{label}.bytes2")
        position += count_two * 2
    else:
        two = b""
    if count_four:
        align_for(4)
        four = _checked_slice(data, position, count_four * 4, f"{label}.bytes4")
        position += count_four * 4
    else:
        four = b""
    if count_eight:
        align_for(8)
        eight = _checked_slice(data, position, count_eight * 8, f"{label}.bytes8")
        position += count_eight * 8
    else:
        eight = b""
    return (
        ScalarLanes(
            label=label,
            one=ByteStream(f"{label}.bytes1", one),
            two=ByteStream(f"{label}.bytes2", two),
            four=ByteStream(f"{label}.bytes4", four),
            eight=ByteStream(f"{label}.bytes8", eight),
        ),
        position,
        padding,
    )


def parse_string_pool(stream: ByteStream, count: int) -> list[str]:
    if count < 0:
        raise DecodeError("binary_kv3_layout", f"negative string count {count}")
    strings: list[str] = []
    for index in range(count):
        remaining = stream.data[stream.position :]
        terminator = remaining.find(b"\0")
        if terminator < 0:
            raise DecodeError("binary_kv3_layout", f"string pool entry {index} is not NUL terminated")
        item = stream.read(terminator + 1)[:-1]
        try:
            strings.append(item.decode("utf-8", errors="strict"))
        except UnicodeDecodeError as exc:
            raise DecodeError("binary_kv3_layout", f"invalid UTF-8 in string pool entry {index}") from exc
    return strings


class BinaryKV3Decoder:
    """Bounded structural accounting shared by the full-value layout walker."""

    def __init__(
        self,
        strings: list[str],
        main: ScalarLanes,
        auxiliary: ScalarLanes,
        object_lengths: ByteStream,
        types: TypeReader,
        binary_blob_lengths: ByteStream,
        binary_blobs: ByteStream,
        header: dict[str, int],
    ):
        self.strings = strings
        self.main = main
        self.auxiliary = auxiliary
        self.object_lengths = object_lengths
        self.types = types
        self.binary_blob_lengths = binary_blob_lengths
        self.binary_blobs = binary_blobs
        self.header = header
        self.digest = hashlib.sha256()
        self.value_nodes = 0
        self.object_count = 0
        self.object_members = 0
        self.array_count = 0
        self.main_array_count = 0
        self.auxiliary_array_count = 0
        self.array_elements = 0
        self.max_depth = 0
        self.duplicate_object_keys = 0
        self.string_id_fallbacks = 0

    def hash_piece(self, label: str, payload: bytes = b"") -> None:
        encoded = label.encode("utf-8")
        self.digest.update(struct.pack("<I", len(encoded)))
        self.digest.update(encoded)
        self.digest.update(struct.pack("<I", len(payload)))
        self.digest.update(payload)

    def string_at(self, index: int, role: str) -> str:
        if index < 0 or index >= len(self.strings):
            self.string_id_fallbacks += 1
            self.hash_piece("empty_string_fallback", role.encode("utf-8") + struct.pack("<i", index))
            return ""
        return self.strings[index]

    def read_node(self, path: tuple[str, ...], depth: int) -> dict[str, Any]:
        token = self.types.read()
        return self.read_value(token, self.main, path, depth)

    def read_value(self, token: TypeToken, lanes: ScalarLanes, path: tuple[str, ...], depth: int) -> dict[str, Any]:
        raise NotImplementedError("Full-value layout mixin must implement read_value")

    def validate_array_length(self, length: int) -> None:
        if length < 0:
            raise DecodeError("binary_kv3_decode", f"negative array length {length}")
        if length > MAX_CONTAINER_ELEMENTS:
            raise DecodeError("binary_kv3_decode", f"array length exceeds safety bound: {length}")

    def finish(self, root: dict[str, Any]) -> dict[str, Any]:
        stream_positions = {
            "main_bytes1": [self.main.one.position, len(self.main.one.data)],
            "main_bytes2": [self.main.two.position, len(self.main.two.data)],
            "main_bytes4": [self.main.four.position, len(self.main.four.data)],
            "main_bytes8": [self.main.eight.position, len(self.main.eight.data)],
            "aux_bytes1": [self.auxiliary.one.position, len(self.auxiliary.one.data)],
            "aux_bytes2": [self.auxiliary.two.position, len(self.auxiliary.two.data)],
            "aux_bytes4": [self.auxiliary.four.position, len(self.auxiliary.four.data)],
            "aux_bytes8": [self.auxiliary.eight.position, len(self.auxiliary.eight.data)],
            "object_lengths": [self.object_lengths.position, len(self.object_lengths.data)],
            "types": [self.types.stream.position, len(self.types.stream.data)],
            "binary_blob_lengths": [self.binary_blob_lengths.position, len(self.binary_blob_lengths.data)],
            "binary_blobs": [self.binary_blobs.position, len(self.binary_blobs.data)],
        }
        incomplete = {name: pair for name, pair in stream_positions.items() if pair[0] != pair[1]}
        if incomplete:
            raise DecodeError("binary_kv3_closure", f"unconsumed DATA lanes: {incomplete}")
        if self.object_count != self.header["count_objects_buffer2"]:
            raise DecodeError(
                "binary_kv3_closure",
                f"object-length lane count mismatch: decoded={self.object_count} declared={self.header['count_objects_buffer2']}",
            )
        declared_hints = {
            "nodes": [self.value_nodes, self.header["count_nodes"]],
            "objects": [self.object_count, self.header["count_objects"]],
            "arrays": [self.array_count, self.header["count_arrays"]],
            "main_arrays": [self.main_array_count, self.header["count_arrays_buffer2"]],
            "array_elements": [self.array_elements, self.header["count_array_elements"]],
        }
        return {
            "root": root,
            "structural_sha256": self.digest.hexdigest(),
            "string_count": len(self.strings),
            "value_nodes": self.value_nodes,
            "type_tokens": self.types.token_count,
            "type_flag_bytes": self.types.flag_bytes,
            "type_extra_bytes": self.types.extra_bytes,
            "object_count": self.object_count,
            "object_members": self.object_members,
            "arrays": self.array_count,
            "main_arrays": self.main_array_count,
            "auxiliary_arrays": self.auxiliary_array_count,
            "array_elements": self.array_elements,
            "max_depth": self.max_depth,
            "duplicate_object_keys_observed": self.duplicate_object_keys,
            "string_id_fallbacks_to_empty": self.string_id_fallbacks,
            "stream_positions": stream_positions,
            "declared_allocation_hints": declared_hints,
        }
