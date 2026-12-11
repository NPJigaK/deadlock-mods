"""Read compiled resources from the installed game."""

from __future__ import annotations

import hashlib
import pathlib
import struct
import zlib
from dataclasses import dataclass
from typing import Any


VPK_SIGNATURE = 0x55AA1234
VPK_VERSION = 2
VPK_HEADER = struct.Struct("<7I")
VPK_ENTRY = struct.Struct("<IHHIIH")
VPK_INDEX_LIMIT = 32 * 1024 * 1024
RESOURCE_LIMIT = 200 * 1024
DIRECTORY_ARCHIVE_INDEX = 0x7FFF
RESOURCE_HEADER = struct.Struct("<IHHII")
RESOURCE_BLOCK = struct.Struct("<4sII")


class StockResourceError(RuntimeError):
    """Raised when the bounded VPK/resource contract is not met."""


@dataclass(frozen=True)
class ResourceBlock:
    tag: str
    record_offset: int
    relative_offset: int
    body_offset: int
    size: int

    def as_dict(self) -> dict[str, Any]:
        return {
            "tag": self.tag,
            "record_offset": self.record_offset,
            "relative_offset": self.relative_offset,
            "body_offset": self.body_offset,
            "size": self.size,
            "end": self.body_offset + self.size,
        }


@dataclass(frozen=True)
class StockResource:
    resource_path: str
    data: bytes
    vpk_path: pathlib.Path
    archive_path: pathlib.Path
    archive_index: int
    entry_offset: int
    entry_length: int
    entry_crc32: int
    vpk_index_size: int
    vpk_index_sha256: str
    resource_header: dict[str, int]
    blocks: tuple[ResourceBlock, ...]

    @property
    def sha256(self) -> str:
        return hashlib.sha256(self.data).hexdigest()

    def as_dict(self) -> dict[str, Any]:
        return {
            "resource_path": self.resource_path,
            "resource_sha256": self.sha256,
            "resource_bytes": len(self.data),
            "vpk_path": str(self.vpk_path),
            "archive_path": str(self.archive_path),
            "archive_index": self.archive_index,
            "entry_offset": self.entry_offset,
            "entry_length": self.entry_length,
            "entry_crc32": f"{self.entry_crc32:08x}",
            "vpk_index_bytes": self.vpk_index_size,
            "vpk_index_sha256": self.vpk_index_sha256,
            "resource_header": self.resource_header,
            "blocks": [block.as_dict() for block in self.blocks],
        }


def _citadel_root(game_root: pathlib.Path) -> pathlib.Path:
    root = game_root.resolve()
    if (root / "pak01_dir.vpk").is_file() and root.name.lower() == "citadel":
        return root
    candidate = root / "game" / "citadel"
    if (candidate / "pak01_dir.vpk").is_file():
        return candidate
    raise StockResourceError(f"cannot find game/citadel/pak01_dir.vpk below {root}")


def _read_cstr(data: bytes, position: int, end: int) -> tuple[str, int]:
    terminator = data.find(b"\x00", position, end)
    if terminator < 0:
        raise StockResourceError(f"unterminated VPK tree string at {position}")
    try:
        value = data[position:terminator].decode("utf-8")
    except UnicodeDecodeError as exc:
        raise StockResourceError(f"invalid UTF-8 VPK tree string at {position}") from exc
    return value, terminator + 1


def _resource_blocks(data: bytes) -> tuple[dict[str, int], tuple[ResourceBlock, ...]]:
    if len(data) < RESOURCE_HEADER.size:
        raise StockResourceError("compiled resource is shorter than its 16-byte header")
    file_size, header_version, resource_version, block_offset, block_count = RESOURCE_HEADER.unpack_from(data)
    if file_size != len(data):
        raise StockResourceError(f"resource size header {file_size} != entry bytes {len(data)}")
    if header_version != 12:
        raise StockResourceError(f"unsupported resource header version {header_version}")
    if block_offset < 8:
        raise StockResourceError(f"resource block offset is too small: {block_offset}")
    table_start = 8 + block_offset
    table_end = table_start + block_count * RESOURCE_BLOCK.size
    if table_start < RESOURCE_HEADER.size or table_end > len(data):
        raise StockResourceError("resource block table escapes the bounded resource")
    blocks: list[ResourceBlock] = []
    for index in range(block_count):
        record_offset = table_start + index * RESOURCE_BLOCK.size
        raw_tag, relative_offset, size = RESOURCE_BLOCK.unpack_from(data, record_offset)
        try:
            tag = raw_tag.decode("ascii")
        except UnicodeDecodeError as exc:
            raise StockResourceError(f"non-ASCII resource block tag at {record_offset}") from exc
        body_offset = record_offset + 4 + relative_offset
        if body_offset < table_end or body_offset > len(data) or size > len(data) - body_offset:
            raise StockResourceError(f"resource block {tag} escapes the bounded resource")
        blocks.append(ResourceBlock(tag, record_offset, relative_offset, body_offset, size))
    return (
        {
            "file_size": file_size,
            "header_version": header_version,
            "resource_version": resource_version,
            "block_offset": block_offset,
            "block_count": block_count,
        },
        tuple(blocks),
    )


def _read_archive_payload(
    directory_vpk: pathlib.Path,
    directory_bytes: bytes,
    tree_size: int,
    file_data_size: int,
    archive_index: int,
    offset: int,
    length: int,
    preload: bytes,
    citadel_root: pathlib.Path,
) -> tuple[bytes, pathlib.Path]:
    if preload:
        raise StockResourceError("target resource uses VPK preload bytes; this product reader requires preload=0")
    if archive_index == DIRECTORY_ARCHIVE_INDEX:
        if offset > file_data_size or length > file_data_size - offset:
            raise StockResourceError("directory VPK entry exceeds its file-data section")
        base = VPK_HEADER.size + tree_size
        payload = directory_bytes[base + offset : base + offset + length]
        if len(payload) != length:
            raise StockResourceError("directory VPK entry is shorter than its declared length")
        return payload, directory_vpk
    archive_path = citadel_root / f"pak01_{archive_index:03d}.vpk"
    if not archive_path.is_file():
        raise StockResourceError(f"VPK split archive is missing: {archive_path}")
    archive_size = archive_path.stat().st_size
    if offset > archive_size or length > archive_size - offset:
        raise StockResourceError("split VPK entry exceeds its archive file")
    with archive_path.open("rb") as stream:
        stream.seek(offset)
        payload = stream.read(length)
    if len(payload) != length:
        raise StockResourceError("split VPK entry is shorter than its declared length")
    return payload, archive_path


def read_stock_resource(game_root: pathlib.Path, resource_path: str) -> StockResource:
    """Read one current-game resource using bounded index and entry reads."""

    if not resource_path or resource_path.startswith("/") or ".." in pathlib.PurePosixPath(resource_path).parts:
        raise StockResourceError(f"resource path must be relative and traversal-free: {resource_path!r}")
    citadel = _citadel_root(game_root)
    directory_vpk = citadel / "pak01_dir.vpk"
    index_size = directory_vpk.stat().st_size
    if index_size > VPK_INDEX_LIMIT:
        raise StockResourceError(f"VPK directory index exceeds {VPK_INDEX_LIMIT} bytes: {index_size}")
    directory_bytes = directory_vpk.read_bytes()
    if len(directory_bytes) != index_size or len(directory_bytes) < VPK_HEADER.size:
        raise StockResourceError("VPK directory index read is incomplete")
    signature, version, tree_size, file_data_size, archive_md5_size, other_md5_size, signature_size = VPK_HEADER.unpack_from(directory_bytes)
    if signature != VPK_SIGNATURE or version != VPK_VERSION:
        raise StockResourceError("unsupported VPK directory signature/version")
    tree_start = VPK_HEADER.size
    tree_end = tree_start + tree_size
    # Split VPK directory files in current Deadlock builds may contain an
    # implementation-owned gap/alignment area before the archive-MD5 records;
    # the header's minimum section sizes still provide the safe lower bound.
    sections_min_end = tree_end + file_data_size + archive_md5_size + other_md5_size + signature_size
    if tree_end > len(directory_bytes) or sections_min_end > len(directory_bytes):
        raise StockResourceError("VPK directory section sizes exceed the bounded index")

    position = tree_start
    found: tuple[int, int, int, int, int, bytes] | None = None
    while True:
        extension, position = _read_cstr(directory_bytes, position, tree_end)
        if extension == "":
            break
        while True:
            directory, position = _read_cstr(directory_bytes, position, tree_end)
            if directory == "":
                break
            while True:
                filename, position = _read_cstr(directory_bytes, position, tree_end)
                if filename == "":
                    break
                if position + VPK_ENTRY.size > tree_end:
                    raise StockResourceError("VPK entry metadata escapes the directory tree")
                crc, preload_size, archive_index, offset, length, terminator = VPK_ENTRY.unpack_from(directory_bytes, position)
                position += VPK_ENTRY.size
                if terminator != 0xFFFF:
                    raise StockResourceError("VPK entry terminator is not 0xffff")
                if position + preload_size > tree_end:
                    raise StockResourceError("VPK preload bytes escape the directory tree")
                preload = directory_bytes[position : position + preload_size]
                position += preload_size
                candidate = "/".join(part for part in (directory, filename) if part) + "." + extension
                if candidate == resource_path:
                    if found is not None:
                        raise StockResourceError(f"duplicate VPK resource entry: {resource_path}")
                    found = (crc, archive_index, offset, length, preload_size, preload)
    if position != tree_end:
        raise StockResourceError("VPK directory tree has trailing bytes")
    if found is None:
        raise StockResourceError(f"resource not found in current pak01_dir.vpk: {resource_path}")
    crc, archive_index, offset, length, preload_size, preload = found
    if length > RESOURCE_LIMIT:
        raise StockResourceError(f"resource exceeds {RESOURCE_LIMIT} bytes: {resource_path} ({length})")
    payload, archive_path = _read_archive_payload(
        directory_vpk,
        directory_bytes,
        tree_size,
        file_data_size,
        archive_index,
        offset,
        length,
        preload,
        citadel,
    )
    actual_crc = zlib.crc32(payload) & 0xFFFFFFFF
    if actual_crc != crc:
        raise StockResourceError(f"VPK CRC32 mismatch for {resource_path}: expected {crc:08x}, got {actual_crc:08x}")
    resource_header, blocks = _resource_blocks(payload)
    return StockResource(
        resource_path=resource_path,
        data=payload,
        vpk_path=directory_vpk,
        archive_path=archive_path,
        archive_index=archive_index,
        entry_offset=offset,
        entry_length=length,
        entry_crc32=crc,
        vpk_index_size=index_size,
        vpk_index_sha256=hashlib.sha256(directory_bytes).hexdigest(),
        resource_header=resource_header,
        blocks=blocks,
    )
