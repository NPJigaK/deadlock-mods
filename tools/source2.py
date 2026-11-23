"""Source 2 packaging helpers for the projector."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path
import struct
from typing import Any

from . import kv3_layout_patch, pack_vpk, panorama_resource, read_stock
from .pack_vpk import ENTRY as VPK_ENTRY, HEADER as VPK_HEADER, VPK_SIGNATURE, VPK_VERSION


DEFAULT_GAME_ROOT = Path(os.environ.get("DEADLOCK_GAME_ROOT") or (
    Path(os.environ.get("ProgramFiles(x86)") or "C:/Program Files (x86)")
    / "Steam" / "steamapps" / "common" / "Deadlock"
))
TREE_LIMIT = 64 * 1024 * 1024
VPK_V1_HEADER = struct.Struct("<3I")


class AssemblyError(RuntimeError):
    """Raised when the packaging contract cannot be satisfied."""


def _helpers():
    return read_stock, kv3_layout_patch, panorama_resource


def _pack_helper():
    return pack_vpk


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()

def _script_group(layout: Any, root: dict[str, Any]) -> dict[str, Any] | None:
    root_node = layout._root_node(root)
    return next(
        (node for node in layout._node_children(root_node) if layout._type(node) == "SCRIPTS"),
        None,
    )

def _script_refs(layout: Any, root: dict[str, Any]) -> list[str]:
    scripts = _script_group(layout, root)
    if scripts is None:
        return []
    refs: list[str] = []
    for child in layout._node_children(scripts):
        if layout._type(child) != "INCLUDE":
            continue
        ref = layout._object_value(child, "child")
        refs.append(layout._string_value(layout._object_value(ref, "name"), "include name"))
    return refs

def _read_cstr(tree: bytes, position: int, end: int, path: Path) -> tuple[str, int]:
    terminator = tree.find(b"\x00", position, end)
    if terminator < 0:
        raise AssemblyError(f"unterminated VPK tree string in {path} at {position}")
    try:
        value = tree[position:terminator].decode("utf-8")
    except UnicodeDecodeError as exc:
        raise AssemblyError(f"invalid UTF-8 VPK tree string in {path}") from exc
    return value, terminator + 1

def _scan_vpk_targets(path: Path, target_paths: set[str]) -> dict[str, Any]:
    """Inspect one directory VPK's tree without reading its file-data section."""

    file_size = path.stat().st_size
    with path.open("rb") as stream:
        header = stream.read(VPK_V1_HEADER.size)
        if len(header) != VPK_V1_HEADER.size:
            raise AssemblyError(f"short VPK header: {path}")
        signature, version, tree_size = VPK_V1_HEADER.unpack(header)
        if signature != VPK_SIGNATURE or version not in (1, VPK_VERSION):
            raise AssemblyError(f"unsupported VPK signature/version: {path}")
        section_end = VPK_V1_HEADER.size + tree_size
        if version == VPK_VERSION:
            header += stream.read(VPK_HEADER.size - VPK_V1_HEADER.size)
            if len(header) != VPK_HEADER.size:
                raise AssemblyError(f"short VPK v2 header: {path}")
            section_end = VPK_HEADER.size + sum(VPK_HEADER.unpack(header)[2:])
        if section_end > file_size:
            raise AssemblyError(f"VPK sections escape file: {path}")
        if tree_size > TREE_LIMIT:
            raise AssemblyError(f"VPK tree exceeds {TREE_LIMIT} bytes: {path}")
        tree = stream.read(tree_size)
    if len(tree) != tree_size:
        raise AssemblyError(f"short VPK tree: {path}")

    target_paths = {value.casefold() for value in target_paths}
    position = 0
    entries = 0
    collisions: list[dict[str, Any]] = []
    while True:
        extension, position = _read_cstr(tree, position, tree_size, path)
        if extension == "":
            break
        while True:
            directory, position = _read_cstr(tree, position, tree_size, path)
            if directory == "":
                break
            while True:
                filename, position = _read_cstr(tree, position, tree_size, path)
                if filename == "":
                    break
                if position + VPK_ENTRY.size > tree_size:
                    raise AssemblyError(f"VPK entry metadata escapes tree: {path}")
                _crc, preload_size, archive_index, offset, length, terminator = VPK_ENTRY.unpack_from(tree, position)
                position += VPK_ENTRY.size
                if terminator != 0xFFFF or position + preload_size > tree_size:
                    raise AssemblyError(f"invalid VPK entry metadata: {path}")
                position += preload_size
                resource = "/".join(part for part in (directory, filename) if part) + "." + extension
                entries += 1
                if resource.casefold() in target_paths:
                    collisions.append(
                        {
                            "resource": resource,
                            "archive_index": archive_index,
                            "offset": offset,
                            "bytes": length,
                        }
                    )
    if position != tree_size:
        raise AssemblyError(f"VPK tree has trailing bytes: {path}")
    return {
        "path": str(path.resolve()),
        "bytes": file_size,
        "sha256": _sha256_file(path),
        "tree_bytes": tree_size,
        "entry_count": entries,
        "target_collisions": collisions,
    }

def _inventory_addons(citadel: Path, target_paths: set[str]) -> dict[str, Any]:
    addons = citadel / "addons"
    archives = [
        path for path in sorted(addons.glob("*"), key=lambda item: item.name.casefold())
        if path.is_file() and path.suffix.casefold() == ".vpk"
    ]
    indexes = [_scan_vpk_targets(path, target_paths) for path in archives]
    collisions = [collision for index in indexes for collision in index["target_collisions"]]
    return {
        "directory": str(addons.resolve()),
        "archives": indexes,
        "target_collisions": collisions,
    }
