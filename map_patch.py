"""Offline Hideout map patch for the Doom projector surface.

This module performs the deliberately small map-side part of the Doom
projector experiment.  It reads the stock ``dl_hideout`` directory VPK,
decodes only ``default_ents.vents_c``, clones the stock Watch world panel,
and appends a second ``point_clientui_world_panel`` for the Doom surface.
The stock Watch entity and its button are left in place, including their
target name and interaction fields.

No game files are modified by this module unless the caller explicitly asks
for a new output VPK.  ``patch_map_archive`` always writes a separate local
archive; it never writes the installed map in place.  The CLI is therefore a
convenient offline build step, not an installer or a game launcher.

The map entity resource uses BinaryKV3 v5 with an LZ4-compressed pair of
buffers.  The repository's native ``kv3_layout_patch.py`` already contains
the strict decoder and scalar writer used by the Panorama work.  The map
resource has one additional valid v5 detail: it carries 460 zero-length
binary-blob entries.  The small adapter below handles that detail while
reusing the native decoder's full AST walker and lane primitives.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import pathlib
import struct
import sys
import tempfile
from dataclasses import dataclass
from typing import Any, BinaryIO, Mapping, Sequence

from tools import kv3_layout_patch, source2


DEFAULT_SOURCE = source2.DEFAULT_GAME_ROOT / "game" / "citadel" / "maps" / "dl_hideout.vpk"
DEFAULT_ENTITY_PATH = "maps/dl_hideout/entities/default_ents.vents_c"
DEFAULT_LAYOUT = "file://{resources}/layout/doom_projector/surface.xml"
DEFAULT_CSS_CLASS = "doom-projector-surface"

# Build 6864, world-node aggregate draw 7. These are the inner fabric bounds.
# Offset the panel by half a unit toward the projector to avoid z-fighting.
DEFAULT_PLACEMENT: dict[str, Any] = {
    "origin": (12246.942, -5409.397, -244.738),
    "angles": (0.0, 0.0, 90.0),
    "orientation": 0,
    "width": 139.4,
    "height": 98.05,
    "panel_dpi": 8.0,
    "interact_distance": 400.0,
}

VPK_SIGNATURE = 0x55AA1234
VPK_VERSION = 2
DIRECTORY_ARCHIVE_INDEX = 0x7FFF
OTHER_MD5_SECTION_SIZE = 48
VPK_HEADER = struct.Struct("<7I")
VPK_ENTRY = struct.Struct("<IHHIIH")


class MapPatchError(RuntimeError):
    """Raised when the stock map cannot be patched without guessing."""


def _load_kv3_layout_patch() -> Any:
    kv3_layout_patch._install_full_decoder(kv3_layout_patch._load_decoder())
    return kv3_layout_patch


def _lz4_literal_block(data: bytes) -> bytes:
    """Encode a raw LZ4 block as one literal-only sequence."""

    length = len(data)
    token = min(length, 15) << 4
    out = bytearray([token])
    if length >= 15:
        remaining = length - 15
        while remaining >= 255:
            out.append(255)
            remaining -= 255
        out.append(remaining)
    out.extend(data)
    return bytes(out)


def _decompress_lz4(data: bytes, expected_size: int) -> bytes:
    """Decode one raw LZ4 block, with the same bounded checks as the native tool."""

    out = bytearray()
    cursor = 0

    def extended(initial: int) -> int:
        nonlocal cursor
        length = initial
        if initial != 15:
            return length
        while True:
            if cursor >= len(data):
                raise MapPatchError("truncated LZ4 length extension")
            value = data[cursor]
            cursor += 1
            length += value
            if value != 255:
                return length

    while cursor < len(data):
        token = data[cursor]
        cursor += 1
        literal_length = extended(token >> 4)
        literal_end = cursor + literal_length
        if literal_end > len(data):
            raise MapPatchError("LZ4 literal run escapes compressed block")
        if len(out) + literal_length > expected_size:
            raise MapPatchError("LZ4 literal run exceeds declared output size")
        out.extend(data[cursor:literal_end])
        cursor = literal_end
        if cursor == len(data):
            break
        if cursor + 2 > len(data):
            raise MapPatchError("truncated LZ4 match offset")
        offset = data[cursor] | (data[cursor + 1] << 8)
        cursor += 2
        if offset == 0 or offset > len(out):
            raise MapPatchError(f"invalid LZ4 match offset {offset}")
        match_length = extended(token & 0x0F) + 4
        if len(out) + match_length > expected_size:
            raise MapPatchError("LZ4 match run exceeds declared output size")
        match_start = len(out) - offset
        for index in range(match_length):
            out.append(out[match_start + index])

    if len(out) != expected_size:
        raise MapPatchError(f"LZ4 output size {len(out)} != declared {expected_size}")
    return bytes(out)


def _object_items(node: Mapping[str, Any]) -> list[dict[str, Any]]:
    if node.get("kind") != "object":
        raise MapPatchError(f"expected KV3 object, got {node.get('kind')!r}")
    return list(node.get("items", []))


def _object_value(
    node: Mapping[str, Any], name: str, *, required: bool = True
) -> dict[str, Any] | None:
    for item in _object_items(node):
        if item.get("name") == name:
            return item["value"]
    if required:
        raise MapPatchError(f"KV3 object is missing {name!r}")
    return None


def _set_object_value(node: dict[str, Any], name: str, value: dict[str, Any]) -> None:
    for item in _object_items(node):
        if item.get("name") == name:
            item["value"] = value
            return
    items = node.setdefault("items", [])
    items.append({"name": name, "name_index": -1, "value": value})
    node["members"] = len(items)


def _scalar_like(node: Mapping[str, Any], value: Any) -> dict[str, Any]:
    """Replace a scalar while retaining its KV3 wire kind."""

    result = dict(node)
    result["value"] = value
    return result


def _string(value: str, template: Mapping[str, Any] | None = None) -> dict[str, Any]:
    result = dict(template or {"kind": "string"})
    result["kind"] = "string"
    result["value"] = value
    result.pop("string_index", None)
    return result


def _number_array_like(node: Mapping[str, Any], values: Sequence[float]) -> dict[str, Any]:
    """Build an array in the stock node's shape, retaining scalar element kinds."""

    items = list(node.get("items", []))
    if len(items) != len(values):
        raise MapPatchError(
            f"placement vector has {len(values)} values but stock vector has {len(items)}"
        )
    result = copy.deepcopy(dict(node))
    result["items"] = [_scalar_like(item, value) for item, value in zip(items, values)]
    return result


def _as_float_tuple(value: Any, name: str, length: int = 3) -> tuple[float, ...]:
    if isinstance(value, (str, bytes)) or not isinstance(value, Sequence):
        raise MapPatchError(f"placement {name!r} must be a {length}-element sequence")
    result = tuple(float(item) for item in value)
    if len(result) != length:
        raise MapPatchError(f"placement {name!r} must have {length} values")
    return result


def _as_number(value: Any, name: str) -> float:
    try:
        return float(value)
    except (TypeError, ValueError) as exc:
        raise MapPatchError(f"placement {name!r} must be numeric") from exc


def _value_text(node: Mapping[str, Any] | None) -> str | None:
    if node is None:
        return None
    value = node.get("value")
    return value if isinstance(value, str) else None


def _entity_values(entity: Mapping[str, Any]) -> dict[str, dict[str, Any]]:
    kv3 = _object_value(entity, "keyValues3Data")
    values = _object_value(kv3, "values")
    return {item["name"]: item["value"] for item in _object_items(values)}


def _entity_record_values(entity: Mapping[str, Any]) -> dict[str, Any]:
    kv3 = _object_value(entity, "keyValues3Data")
    return {item["name"]: item["value"] for item in _object_items(kv3)}


def _find_watch_entity(root: Mapping[str, Any]) -> tuple[dict[str, Any], int]:
    entities = _object_value(root, "m_entityKeyValues")
    if entities is None or entities.get("kind") not in {
        "array",
        "array_typed",
        "array_type_byte_length",
        "array_type_auxiliary_buffer",
    }:
        raise MapPatchError("map entity root has no m_entityKeyValues array")
    matches: list[tuple[dict[str, Any], int]] = []
    for index, entity in enumerate(entities.get("items", [])):
        if not isinstance(entity, dict):
            continue
        try:
            values = _entity_values(entity)
        except MapPatchError:
            continue
        classname = _value_text(values.get("classname"))
        targetname = _value_text(values.get("targetname"))
        if classname == "point_clientui_world_panel" and targetname == "[PR#]watchLabel":
            matches.append((entity, index))
    if len(matches) != 1:
        raise MapPatchError(
            f"expected exactly one stock Watch world panel, found {len(matches)}"
        )
    return matches[0]


def _next_compile_source_id(root: Mapping[str, Any]) -> int:
    entities = _object_value(root, "m_entityKeyValues")
    assert entities is not None
    maximum = 120
    for entity in entities.get("items", []):
        if not isinstance(entity, dict):
            continue
        try:
            values = _entity_values(entity)
        except MapPatchError:
            continue
        node = values.get("compile_source_id")
        if node is None:
            continue
        try:
            maximum = max(maximum, int(node.get("value")))
        except (TypeError, ValueError):
            continue
    return maximum + 1


def _placement(placement: Mapping[str, Any] | None) -> dict[str, Any]:
    result = dict(DEFAULT_PLACEMENT)
    if placement:
        result.update(placement)
    result["origin"] = _as_float_tuple(result["origin"], "origin")
    result["angles"] = _as_float_tuple(result["angles"], "angles")
    result["orientation"] = int(result["orientation"])
    for key in ("width", "height", "panel_dpi", "interact_distance"):
        result[key] = _as_number(result[key], key)
    if result["width"] <= 0 or result["height"] <= 0:
        raise MapPatchError("panel width and height must be positive")
    return result


def patch_entity_ast(
    root: dict[str, Any], placement: Mapping[str, Any] | None = None
) -> dict[str, Any]:
    """Clone the stock Watch panel and append a Doom surface entity.

    ``root`` is mutated in place and returned for convenient use by callers.
    The original Watch entity is never modified.  Placement keys are
    ``origin``, ``angles``, ``orientation``, ``width``, ``height``,
    ``panel_dpi``, ``interact_distance``, ``css_class``, ``dialog_layout_name``
    and optionally ``targetname``.  Orientation is the panel's fixed
    Panorama orientation field; Euler angles are independently configurable.
    """

    config = _placement(placement)
    watch, _ = _find_watch_entity(root)
    entities = _object_value(root, "m_entityKeyValues")
    assert entities is not None

    surface = copy.deepcopy(watch)
    values_obj = _object_value(_object_value(surface, "keyValues3Data"), "values")
    watch_values = _entity_values(watch)
    assert values_obj is not None

    targetname = str(config.get("targetname", "[PR#]doomProjectorSurface"))
    css_class = str(config.get("css_class", DEFAULT_CSS_CLASS))
    layout_name = str(config.get("dialog_layout_name", DEFAULT_LAYOUT))

    def set_value(name: str, value: Any, *, string: bool = False) -> None:
        template = watch_values.get(name)
        if template is None:
            raise MapPatchError(f"Watch panel lacks expected field {name!r}")
        replacement = _string(str(value), template) if string else _scalar_like(template, value)
        _set_object_value(values_obj, name, replacement)

    set_value("classname", "point_clientui_world_panel", string=True)
    set_value("targetname", targetname, string=True)
    set_value("compile_source_id", _next_compile_source_id(root))
    set_value("hammerUniqueId", f"doom-projector-surface-{_next_compile_source_id(root)}", string=True)
    set_value("dialog_layout_name", layout_name, string=True)
    set_value("css_class", css_class, string=True)
    set_value("orientation", config["orientation"])
    set_value("window_ui_scale", 1.0)
    set_value("horizontal_align", "1", string=True)
    set_value("vertical_align", "1", string=True)
    set_value("width", config["width"])
    set_value("height", config["height"])
    set_value("panel_dpi", config["panel_dpi"])
    set_value("interact_distance", config["interact_distance"])

    origin_template = watch_values.get("origin")
    angles_template = watch_values.get("angles")
    if origin_template is None or angles_template is None:
        raise MapPatchError("Watch panel lacks origin or angles")
    _set_object_value(values_obj, "origin", _number_array_like(origin_template, config["origin"]))
    _set_object_value(values_obj, "angles", _number_array_like(angles_template, config["angles"]))

    # The entity's metadata is deliberately independent of the Watch label's
    # name.  A unique string is sufficient for this runtime-created panel and
    # avoids touching any existing button or output connection.
    record = _entity_record_values(surface)
    hammer = record.get("hammerUniqueId")
    if hammer is not None:
        _set_object_value(
            _object_value(surface, "keyValues3Data"),
            "hammerUniqueId",
            _string(f"doom-projector-surface-{_next_compile_source_id(root)}", hammer),
        )

    items = entities.setdefault("items", [])
    if config.get("start_in_room"):
        # Local demonstration map. The unmodified spawn points remain the default.
        spawns = [e for e in items if _value_text(_entity_values(e).get("classname")) == "info_team_spawn"]
        if len(spawns) != 2:
            raise MapPatchError("expected the two Hideout player spawn points")
        for i, spawn in enumerate(spawns):
            fields = _entity_values(spawn)
            spawn_values = _object_value(_object_value(spawn, "keyValues3Data"), "values")
            _set_object_value(spawn_values, "origin", _number_array_like(fields["origin"], (12209 + i * 28, -5492, -349)))
            _set_object_value(spawn_values, "angles", _number_array_like(fields["angles"], (-8, 90, 0)))
    items.append(surface)
    entities["members"] = len(items)
    return root


def _decode_entity_data(data_block: bytes) -> tuple[dict[str, Any], dict[str, Any]]:
    """Decode a v5 DATA block, including zero-length binary blob metadata."""

    layout_module = _load_kv3_layout_patch()
    module = layout_module._load_decoder()
    layout_module._install_full_decoder(module)
    if len(data_block) < 120:
        raise MapPatchError("BinaryKV3 DATA block is shorter than its v5 header")
    cursor = module.ByteStream("DATA.header", data_block)
    magic = cursor.u32()
    format_guid = cursor.read(16)
    compression_method = cursor.u32()
    dictionary_id = cursor.u16()
    compression_frame_size = cursor.u16()
    header = {
        "count_bytes1": cursor.i32(),
        "count_bytes4": cursor.i32(),
        "count_bytes8": cursor.i32(),
        "count_types": cursor.i32(),
        "count_objects": cursor.u16(),
        "count_arrays": cursor.u16(),
        "size_uncompressed_total": cursor.i32(),
        "size_compressed_total": cursor.i32(),
        "count_blocks": cursor.i32(),
        "size_binary_blobs": cursor.i32(),
        "count_bytes2": cursor.i32(),
        "size_block_compressed_sizes": cursor.i32(),
        "size_uncompressed_buffer1": cursor.i32(),
        "size_compressed_buffer1": cursor.i32(),
        "size_uncompressed_buffer2": cursor.i32(),
        "size_compressed_buffer2": cursor.i32(),
        "count_bytes1_buffer2": cursor.i32(),
        "count_bytes2_buffer2": cursor.i32(),
        "count_bytes4_buffer2": cursor.i32(),
        "count_bytes8_buffer2": cursor.i32(),
        "count_nodes": cursor.i32(),
        "count_objects_buffer2": cursor.i32(),
        "count_arrays_buffer2": cursor.i32(),
        "count_array_elements": cursor.i32(),
    }
    if cursor.position != 120:
        raise MapPatchError(f"unexpected BinaryKV3 v5 header length {cursor.position}")
    if magic != module.BINARY_KV3_V5_MAGIC:
        raise MapPatchError(f"unexpected BinaryKV3 magic 0x{magic:08x}")
    if format_guid != module.GENERIC_KV3_FORMAT_GUID:
        raise MapPatchError(f"unexpected BinaryKV3 format GUID {format_guid.hex()}")
    if compression_method not in (0, 1, 2):
        raise MapPatchError(f"unsupported BinaryKV3 compression method {compression_method}")
    if dictionary_id != 0:
        raise MapPatchError(f"unexpected compression dictionary id {dictionary_id}")
    if compression_method == 1 and compression_frame_size != 16384:
        raise MapPatchError(f"unexpected LZ4 compression frame size {compression_frame_size}")
    if compression_method != 1 and compression_frame_size != 0:
        raise MapPatchError(f"unexpected compression frame size {compression_frame_size}")
    if any(value < 0 for value in header.values()):
        raise MapPatchError(f"negative BinaryKV3 header field: {header}")
    if header["size_uncompressed_total"] != (
        header["size_uncompressed_buffer1"] + header["size_uncompressed_buffer2"]
    ):
        raise MapPatchError("BinaryKV3 uncompressed buffer sizes do not add to total")
    frame1_start = 120
    frame2_start = frame1_start + header["size_compressed_buffer1"]
    frame2_end = frame2_start + header["size_compressed_buffer2"]
    if frame2_end > len(data_block):
        raise MapPatchError("BinaryKV3 compressed buffer slices escape the block")
    suffix = data_block[frame2_end:]
    # In v5 the compressed-total field covers the two value buffers.  When
    # binary-blob metadata is present, the blob frames and their final trailer
    # follow those buffers.  Hideout's entity resource has 460 entries, all
    # zero bytes, so the suffix is exactly the standalone trailer.
    if len(data_block) < 120 + header["size_compressed_total"]:
        raise MapPatchError("BinaryKV3 compressed data is truncated")
    if 120 + header["size_compressed_total"] != frame2_end:
        raise MapPatchError("BinaryKV3 compressed buffer sizes disagree with total")
    if header["count_blocks"]:
        if header["size_binary_blobs"] != 0 or header["size_block_compressed_sizes"] != 0:
            raise MapPatchError("non-empty map BinaryKV3 blob frames are unsupported")
        if suffix != struct.pack("<I", module.BUFFER_TRAILER):
            raise MapPatchError("map BinaryKV3 blob suffix is not a lone trailer")
    elif suffix:
        raise MapPatchError("BinaryKV3 has unexpected bytes after its buffers")
    frame1 = data_block[frame1_start:frame2_start]
    frame2 = data_block[frame2_start:frame2_end]
    if compression_method == 0:
        buffer1, buffer2 = frame1, frame2
    elif compression_method == 1:
        buffer1 = _decompress_lz4(frame1, header["size_uncompressed_buffer1"])
        buffer2 = _decompress_lz4(frame2, header["size_uncompressed_buffer2"])
    else:
        try:
            buffer1 = module.decompress_zstd(frame1)
            buffer2 = module.decompress_zstd(frame2)
        except Exception as exc:  # pragma: no cover - future stock variant
            raise MapPatchError(f"Zstandard BinaryKV3 decompression failed: {exc}") from exc
    if len(buffer1) != header["size_uncompressed_buffer1"] or len(buffer2) != header["size_uncompressed_buffer2"]:
        raise MapPatchError("BinaryKV3 decompressed buffer lengths disagree with header")

    auxiliary, buffer1_lane_end, buffer1_padding = module.split_scalar_lanes(
        buffer1,
        "buffer1_auxiliary",
        header["count_bytes1"],
        header["count_bytes2"],
        header["count_bytes4"],
        header["count_bytes8"],
    )
    if buffer1_lane_end != len(buffer1):
        raise MapPatchError("BinaryKV3 buffer1 lanes do not close")
    if auxiliary.four.remaining < 4:
        raise MapPatchError("BinaryKV3 buffer1 Bytes4 lacks string count")
    count_strings = auxiliary.four.i32()
    string_start = auxiliary.one.position
    strings = module.parse_string_pool(auxiliary.one, count_strings)

    object_lengths_size = header["count_objects_buffer2"] * 4
    if object_lengths_size > len(buffer2):
        raise MapPatchError("BinaryKV3 object-length lane escapes buffer2")
    object_lengths = module.ByteStream("buffer2.object_lengths", buffer2[:object_lengths_size])
    main, main_lane_end, buffer2_padding = module.split_scalar_lanes(
        buffer2,
        "buffer2_main",
        header["count_bytes1_buffer2"],
        header["count_bytes2_buffer2"],
        header["count_bytes4_buffer2"],
        header["count_bytes8_buffer2"],
        start_offset=object_lengths_size,
    )
    blob_metadata_size = header["count_blocks"] * 4 + 4 if header["count_blocks"] else 4
    if len(buffer2) < blob_metadata_size + header["count_types"]:
        raise MapPatchError("BinaryKV3 buffer2 is shorter than its type stream")
    types_start = len(buffer2) - blob_metadata_size - header["count_types"]
    if main_lane_end != types_start:
        raise MapPatchError(
            f"BinaryKV3 buffer2 lanes do not meet type stream: {main_lane_end} != {types_start}"
        )
    type_stream = module.ByteStream(
        "buffer2.types", buffer2[types_start : types_start + header["count_types"]]
    )
    metadata_start = types_start + header["count_types"]
    if header["count_blocks"]:
        lengths_end = metadata_start + header["count_blocks"] * 4
        blob_lengths = module.ByteStream(
            "binary_blob_lengths", buffer2[metadata_start:lengths_end]
        )
        trailer = struct.unpack_from("<I", buffer2, lengths_end)[0]
        binary_blobs = module.ByteStream("binary_blobs", b"")
    else:
        blob_lengths = module.ByteStream("binary_blob_lengths", b"")
        binary_blobs = module.ByteStream("binary_blobs", b"")
        trailer = struct.unpack_from("<I", buffer2, metadata_start)[0]
    if trailer != module.BUFFER_TRAILER:
        raise MapPatchError(f"unexpected BinaryKV3 trailer 0x{trailer:08x}")

    evidence: dict[str, Any] = {
        "binary_kv3_header": {
            "magic": f"0x{magic:08x}",
            "format_guid": format_guid.hex(),
            "compression_method": compression_method,
            "compression_frame_size": compression_frame_size,
            **header,
        },
        "lane_layout": {
            "buffer1_padding": buffer1_padding,
            "buffer2_padding": buffer2_padding,
            "string_pool_entries": len(strings),
            "object_length_stream_bytes": len(object_lengths.data),
            "type_stream_bytes": len(type_stream.data),
            "binary_blob_length_entries": header["count_blocks"],
            "trailer": f"0x{trailer:08x}",
        },
    }
    base_decoder = module.BinaryKV3Decoder

    class FlagDecoder(base_decoder):
        """Retain KV3 token flags/extras that the shared AST normally elides."""

        def read_value(self, token: Any, lanes: Any, path: tuple[str, ...], depth: int) -> dict[str, Any]:
            node = super().read_value(token, lanes, path, depth)
            node["flag"] = token.flag
            node["extra"] = token.extra
            return node

        def read_typed_array(self, datatype: int, path: tuple[str, ...], depth: int) -> dict[str, Any]:
            node = super().read_typed_array(datatype, path, depth)
            items = node.get("items", [])
            if items:
                # The subtype token precedes every item body.  It is shared by
                # the typed-array entries, so the first retained item carries
                # the exact flag/extra pair needed to emit it again.
                node["subtype_flag"] = items[0].get("flag")
                node["subtype_extra"] = items[0].get("extra")
            return node

    decoder = FlagDecoder(
        strings=strings,
        main=main,
        auxiliary=auxiliary,
        object_lengths=object_lengths,
        types=module.TypeReader(type_stream),
        binary_blob_lengths=blob_lengths,
        binary_blobs=binary_blobs,
        header=header,
    )
    root = decoder.read_node((), 0)
    if root.get("kind") != "object":
        raise MapPatchError(f"expected map entity root object, got {root.get('kind')!r}")
    result = decoder.finish(root)
    evidence.update({key: value for key, value in result.items() if key != "root"})
    return root, evidence


class _EntityKV3Writer:
    """v5 writer based on the native writer, retaining empty blob entries."""

    def __init__(self, native: Any) -> None:
        self._native = native
        self._writer = native._KV3Writer()
        self.blob_lengths: list[int] = []
        self.blobs = bytearray()
        self.main_arrays = 0
        self.main_array_elements = 0
        self.auxiliary_arrays = 0

    def _walk_append_scalar(self, kind: str, value: Any, *, auxiliary: bool) -> bool:
        if kind != "binary_blob":
            return False
        raw = bytes(value or b"")
        self.blob_lengths.append(len(raw))
        self.blobs.extend(raw)
        return True

    def _emit_type(self, node: Mapping[str, Any] | str, *, flag: int | None = None, extra: int | None = None) -> None:
        """Emit one type token, retaining the stock KV3 flag/extra bytes."""

        if isinstance(node, str):
            kind = node
        else:
            kind = str(node.get("kind"))
            flag = node.get("flag")
            extra = node.get("extra")
        try:
            base = self._writer.BASE[kind]
        except KeyError as exc:
            raise MapPatchError(f"writer cannot encode KV3 kind {kind!r}") from exc
        if base >= 0x40:
            raise MapPatchError(f"invalid KV3 base type {base} for {kind!r}")
        raw = base
        if flag is not None:
            if not 0 <= int(flag) <= 0xFF:
                raise MapPatchError(f"invalid KV3 flag {flag!r}")
            raw |= 0x80
        if extra is not None:
            if not 0 <= int(extra) <= 0xFF:
                raise MapPatchError(f"invalid KV3 extra {extra!r}")
            raw |= 0x40
        self._writer.types.append(raw)
        if flag is not None:
            self._writer.types.append(int(flag))
        if extra is not None:
            self._writer.types.append(int(extra))

    def _value(self, node: dict[str, Any], *, auxiliary: bool = False) -> None:
        kind = node.get("kind")
        self._writer.nodes += 1
        self._emit_type(node)
        self._body(node, auxiliary=auxiliary)

    def _body(self, node: dict[str, Any], *, auxiliary: bool = False) -> None:
        """Write a node body after its type token has already been emitted."""

        kind = node.get("kind")
        if kind == "binary_blob":
            if not self._walk_append_scalar(kind, node.get("value", b""), auxiliary=auxiliary):
                raise AssertionError("binary blob writer path unexpectedly declined")
            return
        if kind == "object":
            items = list(node.get("items", []))
            self._writer.objects += 1
            self._writer.object_lengths.append(len(items))
            for item in items:
                self._writer.value_key(str(item["name"]))
                self._value(item["value"], auxiliary=False)
            return
        if kind == "array":
            items = list(node.get("items", []))
            self._writer.arrays += 1
            self._writer.array_elements += len(items)
            self.main_arrays += 1
            self.main_array_elements += len(items)
            self._writer.main4.extend(struct.pack("<i", len(items)))
            for item in items:
                self._value(item, auxiliary=False)
            return
        if kind in {"array_typed", "array_type_byte_length", "array_type_auxiliary_buffer"}:
            items = list(node.get("items", []))
            if not items:
                raise MapPatchError("cannot emit empty typed KV3 array")
            self._writer.arrays += 1
            self._writer.array_elements += len(items)
            if kind == "array_type_auxiliary_buffer":
                self.auxiliary_arrays += 1
            else:
                self.main_arrays += 1
                self.main_array_elements += len(items)
            if kind == "array_typed":
                self._writer.main4.extend(struct.pack("<i", len(items)))
            else:
                if len(items) > 255:
                    raise MapPatchError("typed byte-length array exceeds 255 elements")
                self._writer.main1.append(len(items))
            self._emit_type(
                str(node.get("subtype")),
                flag=node.get("subtype_flag"),
                extra=node.get("subtype_extra"),
            )
            use_aux = kind == "array_type_auxiliary_buffer"
            for item in items:
                self._writer.nodes += 1
                self._body(item, auxiliary=use_aux)
            return
        self._writer._value_body(node, auxiliary=auxiliary)

    def build(self, root: dict[str, Any]) -> bytes:
        # Keep the exact native writer's lane layout, but make all value
        # traversal pass through the blob-aware recursion above.
        self._value(root)
        writer = self._writer
        strings = b"".join(value.encode("utf-8") + b"\0" for value in writer.strings)
        auxiliary_one = strings + bytes(writer.aux1)
        auxiliary_two = bytes(writer.aux2)
        auxiliary_four = struct.pack("<i", len(writer.strings)) + bytes(writer.aux4)
        auxiliary_eight = bytes(writer.aux8)
        buffer1 = writer._pack_lanes(auxiliary_one, auxiliary_two, auxiliary_four, auxiliary_eight)
        object_lengths = b"".join(struct.pack("<i", value) for value in writer.object_lengths)
        # Buffer 2 starts with the object-length lane.  Scalar-lane alignment
        # is relative to that prefix, not to a fresh zero-based temporary
        # buffer (the Hideout object count makes the prefix 4-byte aligned but
        # not 8-byte aligned).  Packing the main lanes directly avoids an
        # otherwise invisible four-byte drift before the 8-byte lane.
        buffer2 = bytearray(object_lengths)
        buffer2.extend(writer.main1)
        writer._align(buffer2, 2)
        buffer2.extend(writer.main2)
        writer._align(buffer2, 4)
        buffer2.extend(writer.main4)
        if writer.main8:
            writer._align(buffer2, 8)
            buffer2.extend(writer.main8)
        buffer2.extend(writer.types)
        for length in self.blob_lengths:
            buffer2.extend(struct.pack("<i", length))
        buffer2.extend(struct.pack("<I", 0xFFEEDD00))
        buffer2_bytes = bytes(buffer2)
        frame1 = _lz4_literal_block(buffer1)
        frame2 = _lz4_literal_block(buffer2_bytes)
        if self.blobs:
            raise MapPatchError("non-empty BinaryKV3 blobs are not supported by the literal writer")
        size_total = len(buffer1) + len(buffer2_bytes)
        output = bytearray()
        output.extend(
            struct.pack(
                "<I16sIHH",
                0x4B563305,
                bytes.fromhex("7c161274e9069846aff2e63eb59037e7"),
                1,
                0,
                16384,
            )
        )
        output.extend(
            struct.pack(
                "<iiiiHH",
                len(auxiliary_one),
                len(auxiliary_four) // 4,
                len(auxiliary_eight) // 8,
                len(writer.types),
                writer.objects,
                writer.arrays,
            )
        )
        output.extend(
            struct.pack(
                "<iiiiiiiiiiiiiiiiii",
                size_total,
                len(frame1) + len(frame2),
                len(self.blob_lengths),
                len(self.blobs),
                len(auxiliary_two) // 2,
                0,
                len(buffer1),
                len(frame1),
                len(buffer2_bytes),
                len(frame2),
                len(writer.main1),
                len(writer.main2) // 2,
                len(writer.main4) // 4,
                len(writer.main8) // 8,
                writer.nodes - writer.array_elements,
                writer.objects,
                self.main_arrays,
                self.main_array_elements,
            )
        )
        result = bytes(output) + frame1 + frame2
        if self.blob_lengths:
            # Zero-length blobs have no compressed frames, but v5 still emits
            # the BinaryKV3 end marker after the blob section.
            result += struct.pack("<I", 0xFFEEDD00)
        return result


def _resource_blocks(data: bytes) -> tuple[int, list[tuple[bytes, bytes]]]:
    if len(data) < 16:
        raise MapPatchError("compiled resource is shorter than its header")
    file_size, header_version, resource_version, block_offset, block_count = struct.unpack_from(
        "<IHHII", data, 0
    )
    if file_size != len(data) or header_version != 12:
        raise MapPatchError("compiled resource header is not a closed Version 12 resource")
    table_start = 8 + block_offset
    table_end = table_start + block_count * 12
    if table_start < 16 or table_end > len(data):
        raise MapPatchError("compiled resource block table escapes the file")
    blocks: list[tuple[bytes, bytes]] = []
    for index in range(block_count):
        entry = table_start + index * 12
        tag, relative, size = struct.unpack_from("<4sII", data, entry)
        start = entry + 4 + relative
        end = start + size
        if start < table_end or end > len(data):
            raise MapPatchError(f"resource block {tag!r} escapes the file")
        blocks.append((tag, data[start:end]))
    return resource_version, blocks


def _build_resource_blocks(blocks: Sequence[tuple[bytes, bytes]], resource_version: int) -> bytes:
    if not blocks:
        raise MapPatchError("cannot write a resource without blocks")
    out = bytearray(struct.pack("<IHHII", 0, 12, resource_version, 8, len(blocks)))
    for tag, payload in blocks:
        if len(tag) != 4:
            raise MapPatchError(f"resource block tag must be four bytes: {tag!r}")
        out.extend(tag)
        out.extend(struct.pack("<I", 0))
        out.extend(struct.pack("<I", len(payload)))
    out.extend(b"\0" * ((-len(out)) % 16))
    table_start = 16
    for index, (_, payload) in enumerate(blocks):
        out.extend(b"\0" * ((-len(out)) % 16))
        entry = table_start + index * 12
        body_offset = len(out)
        struct.pack_into("<I", out, entry + 4, body_offset - (entry + 4))
        out.extend(payload)
    struct.pack_into("<I", out, 0, len(out))
    return bytes(out)


def patch_entity_resource(
    resource: bytes, placement: Mapping[str, Any] | None = None
) -> bytes:
    """Return a patched ``default_ents.vents_c`` resource."""

    resource_version, blocks = _resource_blocks(resource)
    data_index = next((i for i, (tag, _) in enumerate(blocks) if tag == b"DATA"), None)
    if data_index is None:
        raise MapPatchError("entity resource has no DATA block")
    root, _ = _decode_entity_data(blocks[data_index][1])
    patch_entity_ast(root, placement)
    native = _load_kv3_layout_patch()
    blocks = list(blocks)
    blocks[data_index] = (b"DATA", _EntityKV3Writer(native).build(root))
    return _build_resource_blocks(blocks, resource_version)


@dataclass
class _VPKEntry:
    path: str
    extension: str
    directory: str
    filename: str
    crc: int
    preload: bytes
    archive: int
    offset: int
    length: int


def _read_cstring(tree: bytes, position: int) -> tuple[str, int]:
    end = tree.find(b"\0", position)
    if end < 0:
        raise MapPatchError("unterminated VPK tree string")
    try:
        value = tree[position:end].decode("utf-8")
    except UnicodeDecodeError as exc:
        raise MapPatchError("VPK tree contains invalid UTF-8") from exc
    return value, end + 1


def _parse_vpk_tree(tree: bytes) -> list[_VPKEntry]:
    entries: list[_VPKEntry] = []
    position = 0
    while True:
        extension, position = _read_cstring(tree, position)
        if extension == "":
            if position != len(tree):
                raise MapPatchError("unexpected bytes after VPK tree terminator")
            return entries
        while True:
            directory, position = _read_cstring(tree, position)
            if directory == "":
                break
            while True:
                filename, position = _read_cstring(tree, position)
                if filename == "":
                    break
                if position + VPK_ENTRY.size > len(tree):
                    raise MapPatchError("truncated VPK entry metadata")
                crc, preload_length, archive, offset, length, terminator = VPK_ENTRY.unpack_from(
                    tree, position
                )
                position += VPK_ENTRY.size
                if terminator != 0xFFFF:
                    raise MapPatchError("unsupported VPK entry terminator")
                end = position + preload_length
                if end > len(tree):
                    raise MapPatchError("VPK preload bytes escape the tree")
                preload = tree[position:end]
                position = end
                entries.append(
                    _VPKEntry(
                        path=f"{directory}/{filename}.{extension}",
                        extension=extension,
                        directory=directory,
                        filename=filename,
                        crc=crc,
                        preload=preload,
                        archive=archive,
                        offset=offset,
                        length=length,
                    )
                )


def _build_vpk_tree(entries: Sequence[_VPKEntry], payload_lengths: Mapping[str, int]) -> bytes:
    """Build a VPK tree retaining the source entry order and metadata."""

    tree = bytearray()
    index = 0
    offset = 0
    while index < len(entries):
        extension = entries[index].extension
        tree.extend(extension.encode("utf-8") + b"\0")
        while index < len(entries) and entries[index].extension == extension:
            directory = entries[index].directory
            tree.extend(directory.encode("utf-8") + b"\0")
            while (
                index < len(entries)
                and entries[index].extension == extension
                and entries[index].directory == directory
            ):
                entry = entries[index]
                new_length = int(payload_lengths.get(entry.path, entry.length))
                tree.extend(entry.filename.encode("utf-8") + b"\0")
                tree.extend(
                    VPK_ENTRY.pack(
                        entry.crc,
                        len(entry.preload),
                        DIRECTORY_ARCHIVE_INDEX,
                        offset,
                        new_length,
                        0xFFFF,
                    )
                )
                tree.extend(entry.preload)
                offset += new_length
                index += 1
            tree.extend(b"\0")
        tree.extend(b"\0")
    tree.extend(b"\0")
    return bytes(tree)


def _iter_entry_payloads(source: BinaryIO, entries: Sequence[_VPKEntry], data_start: int):
    for entry in entries:
        if entry.archive != DIRECTORY_ARCHIVE_INDEX:
            raise MapPatchError(
                f"split VPK archive entry is unsupported for a single-file output: {entry.path}"
            )
        source.seek(data_start + entry.offset)
        remaining = entry.length
        while remaining:
            chunk = source.read(min(1024 * 1024, remaining))
            if not chunk:
                raise MapPatchError(f"VPK payload truncated: {entry.path}")
            remaining -= len(chunk)
            yield entry, chunk


def patch_map_archive(
    source: pathlib.Path | str,
    output: pathlib.Path | str,
    placement: Mapping[str, Any] | None = None,
    *,
    entity_path: str = DEFAULT_ENTITY_PATH,
) -> pathlib.Path:
    """Write a patched full map archive to ``output`` and return its path.

    The source must be a single-file VPK2 archive, as the installed Hideout
    map is.  All payloads except ``entity_path`` are copied byte-for-byte;
    the new tree and MD5 section are regenerated because the entity payload's
    length changes and therefore subsequent offsets necessarily move.
    """

    source_path = pathlib.Path(source).resolve()
    output_path = pathlib.Path(output).resolve()
    if source_path == output_path:
        raise MapPatchError("refusing to overwrite the installed/source VPK in place")
    product_root = pathlib.Path(__file__).resolve().parent
    local_builds = (pathlib.Path.home() / "research" / "deadlock-doom-port" / "builds").resolve()
    if not any(output_path.is_relative_to(root) for root in (product_root, local_builds)):
        raise MapPatchError(f"output must stay inside doom-projector or {local_builds}")
    if output_path.exists():
        raise MapPatchError(f"output already exists; choose a fresh path: {output_path}")
    if not source_path.is_file():
        raise MapPatchError(f"source VPK does not exist: {source_path}")
    output_path.parent.mkdir(parents=True, exist_ok=True)

    with source_path.open("rb") as src:
        header_data = src.read(VPK_HEADER.size)
        if len(header_data) != VPK_HEADER.size:
            raise MapPatchError("source VPK is shorter than its header")
        signature, version, tree_size, data_size, *_ = VPK_HEADER.unpack(header_data)
        if signature != VPK_SIGNATURE or version != VPK_VERSION:
            raise MapPatchError("source is not a VPK2 archive")
        tree = src.read(tree_size)
        if len(tree) != tree_size:
            raise MapPatchError("source VPK tree is truncated")
        entries = _parse_vpk_tree(tree)
        if any(entry.archive != DIRECTORY_ARCHIVE_INDEX or entry.offset + entry.length > data_size for entry in entries):
            raise MapPatchError("source is not a closed single-file map VPK")
        matches = [entry for entry in entries if entry.path == entity_path]
        if len(matches) != 1:
            raise MapPatchError(f"expected one {entity_path!r} entry, found {len(matches)}")
        target = matches[0]
        if target.archive != DIRECTORY_ARCHIVE_INDEX:
            raise MapPatchError("target entity entry is not stored in the directory archive")
        data_start = VPK_HEADER.size + tree_size
        src.seek(data_start + target.offset)
        original_entity = src.read(target.length)
        if len(original_entity) != target.length or zlib_crc32(target.preload + original_entity) != target.crc:
            raise MapPatchError("target entity payload failed its VPK CRC")
        if target.preload:
            raise MapPatchError("map entity payload must not have VPK preload bytes")
        patched_entity = patch_entity_resource(original_entity, placement)
        verify_entity_patch(patched_entity, expected_orientation=_placement(placement)["orientation"])
        patched_crc = zlib_crc32(patched_entity)
        payload_lengths = {entry.path: (len(patched_entity) if entry is target else entry.length) for entry in entries}
        # Rebuild the metadata with the patched CRC while retaining source
        # order.  Object identity is intentional: entries are dataclasses.
        target.crc = patched_crc
        new_tree = _build_vpk_tree(entries, payload_lengths)
        new_data_size = sum(payload_lengths[entry.path] for entry in entries)
        if sum(entry.length for entry in entries) != data_size:
            raise MapPatchError("source VPK entry lengths do not match its data section")
        # This is a new unsigned local add-on. The source Valve signature and
        # archive hashes describe the original and do not transfer to it.
        output_header = VPK_HEADER.pack(
            VPK_SIGNATURE,
            VPK_VERSION,
            len(new_tree),
            new_data_size,
            0,
            OTHER_MD5_SECTION_SIZE,
            0,
        )
        first_two = hashlib.md5(new_tree).digest() + hashlib.md5(b"").digest()
        with tempfile.TemporaryDirectory(prefix="doom-map-", dir=output_path.parent) as stage:
            temp_path = pathlib.Path(stage) / output_path.name
            checksum = hashlib.md5()
            with temp_path.open("xb") as out:
                def write(data):
                    out.write(data)
                    checksum.update(data)

                write(output_header)
                write(new_tree)
                for entry in entries:
                    if entry is target:
                        write(patched_entity)
                    else:
                        for _, chunk in _iter_entry_payloads(src, [entry], data_start):
                            write(chunk)
                if out.tell() != VPK_HEADER.size + len(new_tree) + new_data_size:
                    raise MapPatchError("written map data did not match the directory index")
                write(first_two)
                out.write(checksum.digest())
            temp_path.rename(output_path)
    return output_path


def zlib_crc32(data: bytes) -> int:
    # Kept as a tiny local helper to avoid importing the VPK packer's CLI
    # module (and to keep this file usable as a standalone build step).
    import zlib

    return zlib.crc32(data) & 0xFFFFFFFF


def _read_entity_from_vpk(path: pathlib.Path, entity_path: str) -> bytes:
    with path.open("rb") as source:
        header = VPK_HEADER.unpack(source.read(VPK_HEADER.size))
        _, _, tree_size, _, _, _, _ = header
        tree = source.read(tree_size)
        entries = _parse_vpk_tree(tree)
        matches = [entry for entry in entries if entry.path == entity_path]
        if len(matches) != 1:
            raise MapPatchError(f"expected one {entity_path!r} entry, found {len(matches)}")
        entry = matches[0]
        if entry.archive != DIRECTORY_ARCHIVE_INDEX:
            raise MapPatchError("entry is in a split archive")
        source.seek(VPK_HEADER.size + tree_size + entry.offset)
        payload = source.read(entry.length)
        if len(payload) != entry.length:
            raise MapPatchError(f"entry is truncated: {entity_path}")
        return payload


def _semantic_node(node: Any) -> Any:
    """Drop decoder-only indexes so two KV3 ASTs can be compared semantically."""

    if isinstance(node, dict):
        ignored = {"name_index", "string_index", "members", "finite"}
        return {
            key: _semantic_node(value)
            for key, value in node.items()
            if key not in ignored
        }
    if isinstance(node, list):
        return [_semantic_node(value) for value in node]
    return node


def verify_watch_preserved(stock_resource: bytes, candidate_resource: bytes) -> dict[str, Any]:
    """Assert that the stock Watch entity is unchanged in a patched resource."""

    _, stock_blocks = _resource_blocks(stock_resource)
    _, candidate_blocks = _resource_blocks(candidate_resource)
    stock_data = next((payload for tag, payload in stock_blocks if tag == b"DATA"), None)
    candidate_data = next((payload for tag, payload in candidate_blocks if tag == b"DATA"), None)
    if stock_data is None or candidate_data is None:
        raise MapPatchError("stock/candidate resource is missing DATA")
    stock_root, _ = _decode_entity_data(stock_data)
    candidate_root, _ = _decode_entity_data(candidate_data)
    stock_watch, _ = _find_watch_entity(stock_root)
    candidate_watch, _ = _find_watch_entity(candidate_root)
    if _semantic_node(stock_watch) != _semantic_node(candidate_watch):
        raise MapPatchError("stock Watch world-panel entity changed during patch")
    return {
        "watch_preserved": True,
        "stock_watch_sha256": hashlib.sha256(repr(_semantic_node(stock_watch)).encode()).hexdigest(),
    }


def verify_entity_patch(
    resource: bytes,
    *,
    expected_css_class: str = DEFAULT_CSS_CLASS,
    expected_layout: str = DEFAULT_LAYOUT,
    expected_orientation: int = 0,
) -> dict[str, Any]:
    """Decode a candidate resource and report Watch/surface invariants."""

    version, blocks = _resource_blocks(resource)
    data = next((payload for tag, payload in blocks if tag == b"DATA"), None)
    if data is None:
        raise MapPatchError("candidate resource has no DATA block")
    root, evidence = _decode_entity_data(data)
    entities = _object_value(root, "m_entityKeyValues")
    assert entities is not None
    watch_count = 0
    surface_count = 0
    surface_layouts: set[str] = set()
    surface_orientations: set[int] = set()
    for entity in entities.get("items", []):
        values = _entity_values(entity)
        if _value_text(values.get("targetname")) == "[PR#]watchLabel":
            watch_count += 1
        if _value_text(values.get("css_class")) == expected_css_class:
            surface_count += 1
            layout = _value_text(values.get("dialog_layout_name"))
            if layout is not None:
                surface_layouts.add(layout)
            orientation = values.get("orientation", {}).get("value")
            try:
                surface_orientations.add(int(orientation))
            except (TypeError, ValueError):
                pass
    if watch_count != 1 or surface_count != 1:
        raise MapPatchError(
            f"candidate invariants failed: watch={watch_count}, surface={surface_count}"
        )
    if surface_layouts != {expected_layout} or surface_orientations != {expected_orientation}:
        raise MapPatchError(
            "candidate surface fields disagree with the requested layout/orientation: "
            f"layouts={sorted(surface_layouts)!r}, orientations={sorted(surface_orientations)!r}"
        )
    return {
        "resource_version": version,
        "entity_count": len(entities.get("items", [])),
        "watch_count": watch_count,
        "surface_count": surface_count,
        "evidence": evidence,
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=pathlib.Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=pathlib.Path, required=True)
    parser.add_argument("--origin", nargs=3, type=float, metavar=("X", "Y", "Z"))
    parser.add_argument("--angles", nargs=3, type=float, metavar=("P", "Y", "R"))
    parser.add_argument("--orientation", type=int, default=0)
    parser.add_argument("--width", type=float, default=DEFAULT_PLACEMENT["width"])
    parser.add_argument("--height", type=float, default=DEFAULT_PLACEMENT["height"])
    parser.add_argument("--panel-dpi", type=float, default=DEFAULT_PLACEMENT["panel_dpi"])
    parser.add_argument("--interact-distance", type=float, default=DEFAULT_PLACEMENT["interact_distance"])
    parser.add_argument("--start-in-room", action="store_true", help="place both local demo spawns facing the projection screen")
    args = parser.parse_args(argv)
    output = args.output.resolve()
    placement: dict[str, Any] = {
        "start_in_room": args.start_in_room,
        "orientation": args.orientation,
        "width": args.width,
        "height": args.height,
        "panel_dpi": args.panel_dpi,
        "interact_distance": args.interact_distance,
    }
    if args.origin is not None:
        placement["origin"] = tuple(args.origin)
    if args.angles is not None:
        placement["angles"] = tuple(args.angles)
    result = patch_map_archive(args.source.resolve(), output, placement)
    report = verify_entity_patch(_read_entity_from_vpk(result, DEFAULT_ENTITY_PATH), expected_orientation=args.orientation)
    print(f"Wrote {result} ({result.stat().st_size} bytes)")
    print(
        f"entities={report['entity_count']} watch={report['watch_count']} "
        f"doom_surface={report['surface_count']}"
    )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, MapPatchError, ValueError) as exc:
        print(f"map_patch: error: {exc}", file=sys.stderr)
        raise SystemExit(2)
