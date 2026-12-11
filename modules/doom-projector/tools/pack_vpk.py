"""Create and validate single-file VPKs."""

from __future__ import annotations

import hashlib
import pathlib
import struct
import zlib


VPK_SIGNATURE = 0x55AA1234
VPK_VERSION = 2
DIRECTORY_ARCHIVE_INDEX = 0x7FFF
OTHER_MD5_SECTION_SIZE = 48
HEADER = struct.Struct("<7I")
ENTRY = struct.Struct("<IHHIIH")


def _nul(value: str) -> bytes:
    """Encode one VPK tree string and reject ambiguous path text."""

    if "\x00" in value:
        raise ValueError("VPK path contains a NUL byte")
    return value.encode("utf-8") + b"\x00"


def _source_entries(root: pathlib.Path) -> list[tuple[str, str, str, bytes]]:
    """Return ``(extension, directory, filename, bytes)`` in stable order."""

    if not root.is_dir():
        raise ValueError(f"input root is not a directory: {root}")

    entries: list[tuple[str, str, str, bytes]] = []
    seen: set[tuple[str, str, str]] = set()
    for path in sorted((p for p in root.rglob("*") if p.is_file()), key=lambda p: p.as_posix()):
        relative = path.relative_to(root).as_posix()
        if relative.startswith("../") or relative == "..":
            raise ValueError(f"path escapes input root: {relative}")

        name = pathlib.PurePosixPath(relative).name
        directory = pathlib.PurePosixPath(relative).parent.as_posix()
        if directory == ".":
            # The Source 2 VPK tree uses an empty path as a section terminator;
            # do not silently produce an ambiguous root-file entry.
            raise ValueError(
                f"root-level file is unsupported; put it below a directory: {relative}"
            )
        if "." not in name or name.endswith("."):
            raise ValueError(f"file has no VPK extension: {relative}")

        stem, extension = name.rsplit(".", 1)
        key = (extension, directory, stem)
        if key in seen:
            raise ValueError(f"duplicate VPK key after path normalization: {relative}")
        seen.add(key)
        entries.append((extension, directory, stem, path.read_bytes()))

    if not entries:
        raise ValueError(f"input root contains no files: {root}")

    entries.sort(key=lambda item: (item[0], item[1], item[2]))
    return entries


def _build_tree(entries: list[tuple[str, str, str, bytes]]) -> tuple[bytes, bytes]:
    """Build the directory tree and contiguous file-data section."""

    tree = bytearray()
    data = bytearray()
    index = 0

    while index < len(entries):
        extension = entries[index][0]
        tree += _nul(extension)
        extension_start = index
        while index < len(entries) and entries[index][0] == extension:
            directory = entries[index][1]
            tree += _nul(directory)
            directory_start = index
            while (
                index < len(entries)
                and entries[index][0] == extension
                and entries[index][1] == directory
            ):
                _, _, filename, payload = entries[index]
                tree += _nul(filename)
                tree += ENTRY.pack(
                    zlib.crc32(payload) & 0xFFFFFFFF,
                    0,  # preload bytes
                    DIRECTORY_ARCHIVE_INDEX,
                    len(data),
                    len(payload),
                    0xFFFF,
                )
                data += payload
                index += 1
            # End of filenames in this directory.
            tree += b"\x00"
            if index == directory_start:
                raise AssertionError("empty VPK directory group")
        # End of directories in this extension.
        tree += b"\x00"
        if index == extension_start:
            raise AssertionError("empty VPK extension group")

    # End of extensions.
    tree += b"\x00"
    return bytes(tree), bytes(data)


def build_vpk(root: pathlib.Path) -> bytes:
    entries = _source_entries(root)
    tree, data = _build_tree(entries)
    header = HEADER.pack(
        VPK_SIGNATURE,
        VPK_VERSION,
        len(tree),
        len(data),
        0,  # no split archive MD5 section
        OTHER_MD5_SECTION_SIZE,
        0,  # no signature section
    )

    tree_md5 = hashlib.md5(tree).digest()
    archive_md5 = hashlib.md5(b"").digest()
    first_two = tree_md5 + archive_md5
    last = hashlib.md5(header + tree + data + first_two).digest()
    return header + tree + data + first_two + last


def _parse_tree(blob: bytes) -> list[tuple[str, int, int, int]]:
    """Parse enough of a VPK to verify our own output."""

    if len(blob) < HEADER.size:
        raise ValueError("VPK is shorter than its header")
    signature, version, tree_size, data_size, archive_md5_size, other_md5_size, signature_size = HEADER.unpack_from(blob)
    if signature != VPK_SIGNATURE or version != VPK_VERSION:
        raise ValueError("unsupported VPK signature/version")
    tree_start = HEADER.size
    tree_end = tree_start + tree_size
    data_end = tree_end + data_size
    if data_end + archive_md5_size + other_md5_size + signature_size != len(blob):
        raise ValueError("VPK section sizes do not match file size")

    pos = tree_start
    result: list[tuple[str, int, int, int]] = []

    def read_string() -> str:
        nonlocal pos
        end = blob.find(b"\x00", pos, tree_end)
        if end < 0:
            raise ValueError("unterminated VPK tree string")
        value = blob[pos:end].decode("utf-8")
        pos = end + 1
        return value

    while True:
        extension = read_string()
        if extension == "":
            break
        while True:
            directory = read_string()
            if directory == "":
                break
            while True:
                filename = read_string()
                if filename == "":
                    break
                if pos + ENTRY.size > tree_end:
                    raise ValueError("truncated VPK entry metadata")
                _, preload, archive, offset, length, terminator = ENTRY.unpack_from(blob, pos)
                pos += ENTRY.size
                if terminator != 0xFFFF or preload:
                    raise ValueError("unsupported VPK entry in generated archive")
                if pos + preload > tree_end:
                    raise ValueError("truncated VPK preload bytes")
                pos += preload
                result.append((f"{directory}/{filename}.{extension}", archive, offset, length))
    if pos != tree_end:
        raise ValueError("unexpected bytes at end of VPK tree")
    return result


def verify_vpk(blob: bytes) -> int:
    signature, version, tree_size, data_size, archive_md5_size, other_md5_size, signature_size = HEADER.unpack_from(blob)
    entries = _parse_tree(blob)
    tree_start = HEADER.size
    tree_end = tree_start + tree_size
    data_start = tree_end
    archive_start = data_start + data_size
    other_start = archive_start + archive_md5_size
    other = blob[other_start : other_start + other_md5_size]
    if other_md5_size != OTHER_MD5_SECTION_SIZE:
        raise ValueError("unexpected other-MD5 section size")
    if other[:16] != hashlib.md5(blob[tree_start:tree_end]).digest():
        raise ValueError("tree MD5 mismatch")
    if other[16:32] != hashlib.md5(blob[archive_start:other_start]).digest():
        raise ValueError("archive-MD5-section checksum mismatch")
    if other[32:] != hashlib.md5(blob[:other_start] + other[:32]).digest():
        raise ValueError("VPK body checksum mismatch")
    for _, archive, offset, length in entries:
        if archive != DIRECTORY_ARCHIVE_INDEX:
            raise ValueError("generated VPK contains a split archive entry")
        if offset + length > data_size:
            raise ValueError("VPK entry exceeds file-data section")
    return len(entries)
