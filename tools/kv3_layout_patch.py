"""Decode, modify and serialize Panorama layout resources."""

from __future__ import annotations

import struct
import xml.sax.saxutils
import zlib
from typing import Any

from . import kv3_base


class LayoutError(RuntimeError):
    """Raised when the retained LaCo graph cannot be interpreted safely."""


def _load_decoder() -> Any:
    return kv3_base


class FullKV3Decoder:
    """Mixin implementing value retention for the existing strict decoder.

    The retained scientific decoder intentionally records only structural
    summaries.  LaCo needs the strings and nested objects to reconstruct the
    layout, so this class mirrors those already-pinned node semantics while
    consuming exactly the same lanes and type stream.
    """

    def read_value(self, token: Any, lanes: Any, path: tuple[str, ...], depth: int) -> dict[str, Any]:
        if depth > 256:
            raise self._decoder_module.DecodeError("binary_kv3_decode", "maximum structural depth exceeded")
        self.max_depth = max(self.max_depth, depth)
        self.value_nodes += 1
        base = token.base
        kind = self._decoder_module.TYPE_NAMES[base]
        self.hash_piece("type", bytes((base, token.flag or 0, token.extra or 0)))

        if base == 1:
            return {"kind": kind}
        if base == 2:
            value = lanes.one.u8()
            if value not in (0, 1):
                raise self._decoder_module.DecodeError("binary_kv3_decode", f"non-canonical boolean byte {value}")
            return {"kind": kind, "value": bool(value)}
        if base == 3:
            raw = lanes.eight.read(8)
            return {"kind": kind, "value": self._decoder_module.struct.unpack("<q", raw)[0]}
        if base == 4:
            raw = lanes.eight.read(8)
            return {"kind": kind, "value": self._decoder_module.struct.unpack("<Q", raw)[0]}
        if base == 5:
            raw = lanes.eight.read(8)
            value = self._decoder_module.struct.unpack("<d", raw)[0]
            return {"kind": kind, "value": value, "finite": self._decoder_module.math.isfinite(value)}
        if base == 6:
            # The pinned BinaryKV3 reader takes string IDs from the main Bytes4
            # lane even when a typed array's scalar lane is auxiliary.
            index = self.main.four.i32()
            value = self.string_at(index, "value")
            return {"kind": kind, "string_index": index, "value": value}
        if base == 7:
            length = self.binary_blob_lengths.i32()
            if length < 0:
                raise self._decoder_module.DecodeError("binary_kv3_decode", f"negative binary blob length {length}")
            raw = self.binary_blobs.read(length)
            return {"kind": kind, "length": length, "value": raw}
        if base == 8:
            return self.read_untyped_array(lanes.four.i32(), path, depth)
        if base == 9:
            return self.read_object(path, depth)
        if base in (10, 24, 25):
            return self.read_typed_array(base, path, depth)
        if base == 11:
            return {"kind": kind, "value": lanes.four.i32()}
        if base == 12:
            return {"kind": kind, "value": lanes.four.u32()}
        if base == 13:
            return {"kind": kind, "value": True}
        if base == 14:
            return {"kind": kind, "value": False}
        if base == 15:
            return {"kind": kind, "value": 0}
        if base == 16:
            return {"kind": kind, "value": 1}
        if base == 17:
            return {"kind": kind, "value": 0.0}
        if base == 18:
            return {"kind": kind, "value": 1.0}
        if base == 19:
            raw = lanes.four.read(4)
            value = self._decoder_module.struct.unpack("<f", raw)[0]
            return {"kind": kind, "value": value, "finite": self._decoder_module.math.isfinite(value)}
        if base == 20:
            return {"kind": kind, "value": lanes.two.i16()}
        if base == 21:
            return {"kind": kind, "value": lanes.two.u16()}
        if base == 22:
            return {"kind": kind, "value": lanes.one.i8()}
        if base == 23:
            return {"kind": kind, "value": lanes.one.u8()}
        if base == 26:
            return {"kind": kind, "value": 0}
        if base == 27:
            return {"kind": kind, "value": 1}
        raise self._decoder_module.DecodeError("binary_kv3_decode", f"unsupported value type {base}")

    def read_untyped_array(self, length: int, path: tuple[str, ...], depth: int) -> dict[str, Any]:
        self.validate_array_length(length)
        self.array_count += 1
        self.main_array_count += 1
        self.array_elements += length
        return {
            "kind": "array",
            "items": [self.read_node(path + (f"[{index}]",), depth + 1) for index in range(length)],
        }

    def read_typed_array(self, datatype: int, path: tuple[str, ...], depth: int) -> dict[str, Any]:
        use_byte_length = datatype != 10
        use_auxiliary = datatype == 25
        length = self.main.one.u8() if use_byte_length else self.main.four.i32()
        if length == 0:
            raise self._decoder_module.DecodeError("binary_kv3_decode", "typed KV3 arrays cannot be empty")
        subtype = self.types.read()
        self.validate_array_length(length)
        self.array_count += 1
        self.array_elements += length
        if use_auxiliary:
            self.auxiliary_array_count += 1
            scalar_lanes = self.auxiliary
        else:
            self.main_array_count += 1
            scalar_lanes = self.main
        return {
            "kind": self._decoder_module.TYPE_NAMES[datatype],
            "subtype": self._decoder_module.TYPE_NAMES[subtype.base],
            "uses_auxiliary_buffer": use_auxiliary,
            "items": [
                self.read_value(subtype, scalar_lanes, path + (f"[{index}]",), depth + 1)
                for index in range(length)
            ],
        }

    def read_object(self, path: tuple[str, ...], depth: int) -> dict[str, Any]:
        length = self.object_lengths.i32()
        if length < 0 or length > self._decoder_module.MAX_CONTAINER_ELEMENTS or length > self.main.four.remaining // 4:
            raise self._decoder_module.DecodeError(
                "binary_kv3_decode",
                f"object member count invalid: {length}; main Bytes4 entries remaining={self.main.four.remaining // 4}",
            )
        self.object_count += 1
        self.object_members += length
        seen: set[str] = set()
        items: list[dict[str, Any]] = []
        for _ in range(length):
            token = self.types.read()
            name_index = self.main.four.i32()
            name = self.string_at(name_index, "object_key")
            if name in seen:
                self.duplicate_object_keys += 1
            seen.add(name)
            child_path = path + (name,)
            child = self.read_value(token, self.main, child_path, depth + 1)
            items.append({"name": name, "name_index": name_index, "value": child})
        return {"kind": "object", "members": length, "items": items}


def _install_full_decoder(module: Any) -> None:
    """Make the retained parser use the full-value mixin for one parse."""

    base = module.BinaryKV3Decoder
    if issubclass(base, FullKV3Decoder):
        return

    class Decoder(FullKV3Decoder, base):
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, **kwargs)
            self._decoder_module = module

    module.BinaryKV3Decoder = Decoder


def _object_items(node: dict[str, Any]) -> list[dict[str, Any]]:
    if node.get("kind") != "object":
        raise LayoutError(f"expected object, got {node.get('kind')!r}")
    return list(node.get("items", []))


def _object_value(node: dict[str, Any], name: str, *, required: bool = True) -> dict[str, Any] | None:
    for item in _object_items(node):
        if item["name"] == name:
            return item["value"]
    if required:
        raise LayoutError(f"required LaCo property {name!r} is missing")
    return None


def _string_value(node: dict[str, Any], context: str) -> str:
    if node.get("kind") != "string":
        raise LayoutError(f"{context} must be a KV3 string, got {node.get('kind')!r}")
    value = node.get("value")
    if not isinstance(value, str):
        raise LayoutError(f"{context} has no decoded string value")
    return value


def _node_children(node: dict[str, Any]) -> list[dict[str, Any]]:
    children = _object_value(node, "vecChildren", required=False)
    if children is not None:
        if children.get("kind") not in {"array", "array_typed", "array_type_byte_length", "array_type_auxiliary_buffer"}:
            raise LayoutError("vecChildren is not an array")
        return list(children.get("items", []))
    child = _object_value(node, "child", required=False)
    return [] if child is None else [child]


def _xml_escape(value: str) -> str:
    return xml.sax.saxutils.escape(value, {"\"": "&quot;", "'": "&apos;"})


def _reference(value: dict[str, Any]) -> str:
    # ``placeholder`` in the retained stock layout is a valueless attribute;
    # ValveResourceFormat's ``GetStringProperty`` prints it as an empty quoted
    # value, so preserve that source shape instead of rejecting the AST.
    value_node = _object_value(value, "name", required=False)
    value_text = "" if value_node is None else _string_value(value_node, "reference name")
    kind = _string_value(_object_value(value, "eType"), "reference type")
    if kind == "REFERENCE_COMPILED":
        return "s2r://" + value_text
    if kind == "REFERENCE_PASSTHROUGH":
        return "file://" + value_text
    if kind == "PANEL_ATTRIBUTE_VALUE":
        return _xml_escape(value_text)
    raise LayoutError(f"unknown LaCo attribute value type {kind!r}")


def _attributes(node: dict[str, Any]) -> list[tuple[str, str]]:
    result: list[tuple[str, str]] = []
    for child in _node_children(node):
        kind = _string_value(_object_value(child, "eType"), "child eType")
        if kind != "PANEL_ATTRIBUTE":
            continue
        name = _string_value(_object_value(child, "name"), "panel attribute name")
        value = _reference(_object_value(child, "child"))
        result.append((name, value))
    return result


def _append_child(node: dict[str, Any], child: dict[str, Any]) -> None:
    existing = _object_value(node, "vecChildren", required=False)
    if existing is None:
        node.setdefault("items", []).append({"name": "vecChildren", "name_index": -1, "value": {"kind": "array", "items": [child]}})
        return
    existing.setdefault("items", []).append(child)


def _string_node(value: str) -> dict[str, Any]:
    return {"kind": "string", "value": value, "string_index": -1}


def _object_node(properties: list[tuple[str, dict[str, Any]]]) -> dict[str, Any]:
    return {
        "kind": "object",
        "members": len(properties),
        "items": [{"name": name, "name_index": -1, "value": value} for name, value in properties],
    }


def _include_node(path: str) -> dict[str, Any]:
    reference = _object_node(
        [("eType", _string_node("REFERENCE_COMPILED")), ("name", _string_node(path))]
    )
    return _object_node(
        [("eType", _string_node("INCLUDE")), ("child", reference)]
    )


def _panel_node(name: str, attrs: list[tuple[str, str]] | None = None, children: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    props: list[tuple[str, dict[str, Any]]] = [("eType", _string_node("PANEL")), ("name", _string_node(name))]
    child_nodes: list[dict[str, Any]] = []
    for attr_name, attr_value in attrs or []:
        value = _object_node(
            [("eType", _string_node("PANEL_ATTRIBUTE_VALUE")), ("name", _string_node(attr_value))]
        )
        child_nodes.append(_object_node(
            [("eType", _string_node("PANEL_ATTRIBUTE")), ("name", _string_node(attr_name)), ("child", value)]
        ))
    child_nodes.extend(children or [])
    if child_nodes:
        props.append(("vecChildren", {"kind": "array", "items": child_nodes}))
    return _object_node(props)


def _type(node: dict[str, Any]) -> str:
    return _string_value(_object_value(node, "eType"), "node type")


def _print_node(node: dict[str, Any], indent: int = 0) -> list[str]:
    kind = _type(node)
    pad = "    " * indent
    if kind in {"ROOT", "STYLES", "SCRIPTS", "SNIPPETS"}:
        name = {"ROOT": "root", "STYLES": "styles", "SCRIPTS": "scripts", "SNIPPETS": "snippets"}[kind]
        children = _node_children(node)
        attrs = _attributes(node)
        if not children:
            return [f"{pad}<{name}{_print_attrs(attrs)} />"]
        lines = [f"{pad}<{name}{_print_attrs(attrs)}>"]
        for child in children:
            lines.extend(_print_node(child, indent + 1))
        lines.append(f"{pad}</{name}>")
        return lines
    if kind == "PANEL":
        name = _string_value(_object_value(node, "name"), "panel name")
        children = [child for child in _node_children(node) if _type(child) != "PANEL_ATTRIBUTE"]
        attrs = _attributes(node)
        if not children:
            return [f"{pad}<{name}{_print_attrs(attrs)} />"]
        lines = [f"{pad}<{name}{_print_attrs(attrs)}>"]
        for child in children:
            lines.extend(_print_node(child, indent + 1))
        lines.append(f"{pad}</{name}>")
        return lines
    if kind == "INCLUDE":
        return [f"{pad}<include src=\"{_reference(_object_value(node, 'child'))}\" />"]
    if kind == "SCRIPT_BODY":
        content = _string_value(_object_value(node, "name"), "script body")
        return [f"{pad}<script><![CDATA[{content}]]></script>"]
    if kind == "SNIPPET":
        name = _string_value(_object_value(node, "name"), "snippet name")
        lines = [f"{pad}<snippet name=\"{_xml_escape(name)}\">"]
        for child in _node_children(node):
            lines.extend(_print_node(child, indent + 1))
        lines.append(f"{pad}</snippet>")
        return lines
    raise LayoutError(f"unknown LaCo node type {kind!r}")


def _print_attrs(attrs: list[tuple[str, str]]) -> str:
    return "".join(f" {name}=\"{value}\"" for name, value in attrs)


def _root_node(root: dict[str, Any]) -> dict[str, Any]:
    ast = _object_value(root, "m_AST")
    return _object_value(ast, "m_pRoot")


def _render(root: dict[str, Any]) -> str:
    lines = ["<!-- xml reconstructed from retained LaCo AST by kv3_layout_patch.py -->"]
    lines.extend(_print_node(_root_node(root)))
    return "\n".join(lines) + "\n"


def _lz4_literal_block(data: bytes) -> bytes:
    """Encode a raw LZ4 block as one literal-only sequence."""

    length = len(data)
    token = min(length, 15) << 4
    output = bytearray([token])
    if length >= 15:
        remaining = length - 15
        while remaining >= 255:
            output.append(255)
            remaining -= 255
        output.append(remaining)
    output.extend(data)
    return bytes(output)


class _KV3Writer:
    """Small v5 BinaryKV3 writer for the decoded LaCo subset.

    The Panorama AST uses objects, strings, scalar source-line integers, and
    arrays.  These are all encoded with the official v5 lane layout.  New
    nodes use ordinary unflagged KV3 types; flags are not needed by the
    Panorama AST printer and are therefore not guessed or fabricated.
    """

    BASE = {
        "null": 1,
        "boolean": 2,
        "int64": 3,
        "uint64": 4,
        "double": 5,
        "string": 6,
        "binary_blob": 7,
        "array": 8,
        "object": 9,
        "array_typed": 10,
        "int32": 11,
        "uint32": 12,
        "boolean_true": 13,
        "boolean_false": 14,
        "int64_zero": 15,
        "int64_one": 16,
        "double_zero": 17,
        "double_one": 18,
        "float": 19,
        "int16": 20,
        "uint16": 21,
        "int8": 22,
        "uint8": 23,
        "array_type_byte_length": 24,
        "array_type_auxiliary_buffer": 25,
        "uint32_zero": 26,
        "uint32_one": 27,
    }

    def __init__(self) -> None:
        self.strings: list[str] = []
        self.string_ids: dict[str, int] = {}
        self.aux1 = bytearray()
        self.aux2 = bytearray()
        self.aux4 = bytearray()
        self.aux8 = bytearray()
        self.main1 = bytearray()
        self.main2 = bytearray()
        self.main4 = bytearray()
        self.main8 = bytearray()
        self.object_lengths: list[int] = []
        self.types = bytearray()
        self.objects = 0
        self.arrays = 0
        self.array_elements = 0
        self.nodes = 0

    def string_id(self, value: str) -> int:
        index = self.string_ids.get(value)
        if index is not None:
            return index
        index = len(self.strings)
        self.string_ids[value] = index
        self.strings.append(value)
        return index

    @staticmethod
    def _align(buffer: bytearray, alignment: int) -> None:
        buffer.extend(b"\0" * ((-len(buffer)) % alignment))

    def _append_scalar(self, kind: str, value: Any, *, auxiliary: bool) -> None:
        one, two, four, eight = (
            (self.aux1, self.aux2, self.aux4, self.aux8)
            if auxiliary
            else (self.main1, self.main2, self.main4, self.main8)
        )
        if kind == "boolean":
            one.append(1 if value else 0)
        elif kind == "int64":
            eight.extend(struct.pack("<q", int(value)))
        elif kind == "uint64":
            eight.extend(struct.pack("<Q", int(value)))
        elif kind == "double":
            eight.extend(struct.pack("<d", float(value)))
        elif kind == "int32":
            four.extend(struct.pack("<i", int(value)))
        elif kind == "uint32":
            four.extend(struct.pack("<I", int(value)))
        elif kind == "float":
            four.extend(struct.pack("<f", float(value)))
        elif kind == "int16":
            two.extend(struct.pack("<h", int(value)))
        elif kind == "uint16":
            two.extend(struct.pack("<H", int(value)))
        elif kind == "int8":
            one.extend(struct.pack("<b", int(value)))
        elif kind == "uint8":
            one.extend(struct.pack("<B", int(value)))
        elif kind in {"boolean_true", "boolean_false", "int64_zero", "int64_one", "double_zero", "double_one", "uint32_zero", "uint32_one", "null"}:
            return
        else:
            raise LayoutError(f"writer cannot encode scalar kind {kind!r}")

    def _type(self, kind: str) -> None:
        try:
            self.types.append(self.BASE[kind])
        except KeyError as exc:
            raise LayoutError(f"writer cannot encode KV3 kind {kind!r}") from exc

    def value(self, node: dict[str, Any], *, auxiliary: bool = False) -> None:
        kind = node.get("kind")
        self.nodes += 1
        self._type(kind)
        self._value_body(node, auxiliary=auxiliary)

    def _value_body(self, node: dict[str, Any], *, auxiliary: bool = False) -> None:
        """Write a value after its type token has already been emitted."""

        kind = node.get("kind")
        if kind == "object":
            items = list(node.get("items", []))
            self.objects += 1
            self.object_lengths.append(len(items))
            for item in items:
                self.value_key(str(item["name"]))
                self.value(item["value"], auxiliary=False)
            return
        if kind == "array":
            items = list(node.get("items", []))
            self.arrays += 1
            self.array_elements += len(items)
            self.main4.extend(struct.pack("<i", len(items)))
            for item in items:
                self.value(item, auxiliary=False)
            return
        if kind in {"array_typed", "array_type_byte_length", "array_type_auxiliary_buffer"}:
            items = list(node.get("items", []))
            if not items:
                raise LayoutError("writer cannot emit an empty typed KV3 array")
            self.arrays += 1
            self.array_elements += len(items)
            if kind == "array_typed":
                self.main4.extend(struct.pack("<i", len(items)))
            else:
                if len(items) > 255:
                    raise LayoutError("writer typed byte-length array exceeds 255 elements")
                self.main1.append(len(items))
            subtype = str(node.get("subtype"))
            self._type(subtype)
            use_aux = kind == "array_type_auxiliary_buffer"
            for item in items:
                self.nodes += 1
                self._value_body(item, auxiliary=use_aux)
            return
        self._scalar_or_value(node, auxiliary=auxiliary)

    def value_key(self, name: str) -> None:
        self.main4.extend(struct.pack("<i", self.string_id(name)))

    def _scalar_or_value(self, node: dict[str, Any], *, auxiliary: bool) -> None:
        kind = str(node.get("kind"))
        if kind == "string":
            # The official reader consumes string IDs from the main Bytes4
            # lane, including when the containing typed array uses auxiliary
            # scalar lanes.
            self.main4.extend(struct.pack("<i", self.string_id(str(node.get("value", "")))))
            return
        if kind in {"object", "array", "array_typed", "array_type_byte_length", "array_type_auxiliary_buffer"}:
            self._type(kind)
            self._value_body(node, auxiliary=auxiliary)
            return
        self._append_scalar(kind, node.get("value"), auxiliary=auxiliary)

    def _buffer(self, *, auxiliary: bool) -> bytes:
        one, two, four, eight = (
            (self.aux1, self.aux2, self.aux4, self.aux8)
            if auxiliary
            else (self.main1, self.main2, self.main4, self.main8)
        )
        return self._pack_lanes(one, two, four, eight)

    @staticmethod
    def _pack_lanes(one: bytes | bytearray, two: bytes | bytearray, four: bytes | bytearray, eight: bytes | bytearray) -> bytes:
        result = bytearray(one)
        _KV3Writer._align(result, 2)
        result.extend(two)
        _KV3Writer._align(result, 4)
        result.extend(four)
        if eight:
            _KV3Writer._align(result, 8)
            result.extend(eight)
        return bytes(result)

    def build(self, root: dict[str, Any]) -> bytes:
        self.value(root)
        strings = b"".join(value.encode("utf-8") + b"\0" for value in self.strings)
        auxiliary_one = strings + bytes(self.aux1)
        auxiliary_two = bytes(self.aux2)
        auxiliary_four = struct.pack("<i", len(self.strings)) + bytes(self.aux4)
        auxiliary_eight = bytes(self.aux8)
        buffer1 = self._pack_lanes(auxiliary_one, auxiliary_two, auxiliary_four, auxiliary_eight)
        object_lengths = b"".join(struct.pack("<i", value) for value in self.object_lengths)
        main = self._buffer(auxiliary=False)
        buffer2 = bytearray(object_lengths)
        buffer2.extend(main)
        buffer2.extend(self.types)
        buffer2.extend(struct.pack("<I", 0xFFEEDD00))
        buffer2_bytes = bytes(buffer2)
        frame1 = _lz4_literal_block(buffer1)
        frame2 = _lz4_literal_block(buffer2_bytes)
        size_total = len(buffer1) + len(buffer2_bytes)
        output = bytearray()
        output.extend(struct.pack(
            "<I16sIHH",
            0x4B563305,
            bytes.fromhex("7c161274e9069846aff2e63eb59037e7"),
            1,
            0,
            16384,
        ))
        output.extend(struct.pack(
            "<iiiiHH",
            len(auxiliary_one),
            len(auxiliary_four) // 4,
            len(auxiliary_eight) // 8,
            len(self.types),
            self.objects,
            self.arrays,
        ))
        # Remaining v5 header fields after the two 16-bit allocation hints.
        output.extend(struct.pack(
            "<iiiiiiiiiiiiiiiiii",
            size_total,
            len(frame1) + len(frame2),
            0,
            0,
            len(auxiliary_two) // 2,
            0,
            len(buffer1),
            len(frame1),
            len(buffer2_bytes),
            len(frame2),
            len(self.main1),
            len(self.main2) // 2,
            len(self.main4) // 4,
            len(self.main8) // 8,
            self.nodes,
            self.objects,
            self.arrays,
            self.array_elements,
        ))
        return bytes(output) + frame1 + frame2


def _resource_block(data: bytes, wanted: bytes) -> bytes:
    """Extract one block by tag from a compiled Source 2 resource."""

    if len(data) < 16:
        raise LayoutError("compiled resource is shorter than its header")
    file_size, header_version, _resource_version, block_offset, block_count = struct.unpack_from("<IHHII", data, 0)
    if file_size != len(data) or header_version != 12:
        raise LayoutError("compiled resource header is not a closed Version 12 resource")
    table_start = 8 + block_offset
    table_end = table_start + block_count * 12
    if table_start < 16 or table_end > len(data):
        raise LayoutError("compiled resource block table escapes the file")
    for index in range(block_count):
        entry = table_start + index * 12
        tag, relative, size = struct.unpack_from("<4sII", data, entry)
        start = entry + 4 + relative
        end = start + size
        if start < table_end or end > len(data):
            raise LayoutError(f"resource block {tag!r} escapes the file")
        if tag == wanted:
            return data[start:end]
    raise LayoutError(f"resource has no {wanted.decode('ascii', errors='replace')} block")


def _resource_blocks(data: bytes) -> list[tuple[bytes, bytes]]:
    """Return all closed resource blocks in table order."""

    if len(data) < 16:
        raise LayoutError("compiled resource is shorter than its header")
    file_size, header_version, resource_version, block_offset, block_count = struct.unpack_from("<IHHII", data, 0)
    if file_size != len(data) or header_version != 12:
        raise LayoutError("compiled resource header is not a closed Version 12 resource")
    table_start = 8 + block_offset
    table_end = table_start + block_count * 12
    if table_start < 16 or table_end > len(data):
        raise LayoutError("compiled resource block table escapes the file")
    result: list[tuple[bytes, bytes]] = []
    for index in range(block_count):
        entry = table_start + index * 12
        tag, relative, size = struct.unpack_from("<4sII", data, entry)
        start = entry + 4 + relative
        end = start + size
        if start < table_end or end > len(data):
            raise LayoutError(f"resource block {tag!r} escapes the file")
        result.append((tag, data[start:end]))
    return result


def _build_resource_blocks(blocks: list[tuple[bytes, bytes]], resource_version: int = 3) -> bytes:
    """Write a Version 12 resource with aligned block bodies."""

    if not blocks:
        raise LayoutError("cannot write a resource without blocks")
    output = bytearray(struct.pack("<IHHII", 0, 12, resource_version, 8, len(blocks)))
    for tag, payload in blocks:
        if len(tag) != 4:
            raise LayoutError(f"resource block tag must be four bytes: {tag!r}")
        output.extend(tag)
        output.extend(struct.pack("<I", 0))
        output.extend(struct.pack("<I", len(payload)))
    _KV3Writer._align(output, 16)
    table_start = 16
    for index, (tag, payload) in enumerate(blocks):
        _KV3Writer._align(output, 16)
        entry = table_start + index * 12
        body_offset = len(output)
        struct.pack_into("<I", output, entry + 4, body_offset - (entry + 4))
        output.extend(payload)
    struct.pack_into("<I", output, 0, len(output))
    return bytes(output)


def _build_authentic_layout_resource(root: dict[str, Any], stock_resource: bytes) -> bytes:
    """Preserve stock RED2/DATA blocks and replace LaCo with the patched AST."""

    blocks = _resource_blocks(stock_resource)
    by_tag = {tag: payload for tag, payload in blocks}
    if b"RED2" not in by_tag or b"DATA" not in by_tag or b"LaCo" not in by_tag:
        raise LayoutError("stock layout resource lacks RED2/DATA/LaCo blocks")
    replacement = []
    for tag, payload in blocks:
        replacement.append((tag, _KV3Writer().build(root) if tag == b"LaCo" else payload))
    return _build_resource_blocks(replacement, resource_version=3)


def _decode_bytes(data: bytes) -> tuple[dict[str, Any], dict[str, Any]]:
    module = _load_decoder()
    _install_full_decoder(module)
    evidence: dict[str, Any] = {"input": "memory", "bytes": len(data)}
    decoded = _parse_binary_kv3_data(module, data, evidence)
    return decoded["root"], decoded


def _lz4_block_decompress(data: bytes, expected_size: int) -> bytes:
    """Decode one Source 2 BinaryKV3 raw LZ4 block.

    Valve's ``KV3BinaryCompressionMethod.Lz4`` stores a raw block (not an
    LZ4 frame).  This is the small standard block decoder needed for the
    retained LaCo payload; it has no external dependencies and checks every
    input/output boundary.
    """

    output = bytearray()
    cursor = 0

    def extended_length(initial: int) -> int:
        nonlocal cursor
        length = initial
        if initial != 15:
            return length
        while True:
            if cursor >= len(data):
                raise LayoutError("truncated LZ4 length extension")
            value = data[cursor]
            cursor += 1
            length += value
            if value != 255:
                return length

    while cursor < len(data):
        token = data[cursor]
        cursor += 1
        literal_length = extended_length(token >> 4)
        literal_end = cursor + literal_length
        if literal_end > len(data):
            raise LayoutError("LZ4 literal run escapes compressed block")
        if len(output) + literal_length > expected_size:
            raise LayoutError("LZ4 literal run exceeds declared output size")
        output.extend(data[cursor:literal_end])
        cursor = literal_end

        # A final sequence may contain literals only.  In that case the
        # decoder is complete when the compressed input is consumed.
        if cursor == len(data):
            break
        if cursor + 2 > len(data):
            raise LayoutError("truncated LZ4 match offset")
        offset = data[cursor] | (data[cursor + 1] << 8)
        cursor += 2
        if offset == 0 or offset > len(output):
            raise LayoutError(f"invalid LZ4 match offset {offset}")
        match_length = extended_length(token & 0x0F) + 4
        if len(output) + match_length > expected_size:
            raise LayoutError("LZ4 match run exceeds declared output size")
        match_start = len(output) - offset
        for index in range(match_length):
            output.append(output[match_start + index])

    if len(output) != expected_size:
        raise LayoutError(f"LZ4 output size {len(output)} != declared {expected_size}")
    return bytes(output)


def _parse_binary_kv3_data(module: Any, data_block: bytes, evidence: dict[str, Any]) -> dict[str, Any]:
    """Parse the retained v5 block, adding the LZ4 method used by LaCo.

    The standalone BinaryKV3 base is intentionally scoped to the lane/type /
    object logic needed by this product. Panorama LaCo blocks in the retained
    stock resource use the same v5 layout with method 1, so this adapter adds
    only the source-grounded LZ4 framing branch.
    """

    if len(data_block) < 120:
        raise LayoutError("LaCo DATA block is shorter than the v5 header")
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
        raise LayoutError(f"unexpected LaCo header length {cursor.position}")
    if magic != module.BINARY_KV3_V5_MAGIC:
        raise LayoutError(f"unexpected BinaryKV3 magic 0x{magic:08x}")
    if format_guid != module.GENERIC_KV3_FORMAT_GUID:
        raise LayoutError(f"unexpected BinaryKV3 format GUID {format_guid.hex()}")
    if compression_method not in (0, 1, 2):
        raise LayoutError(f"unsupported BinaryKV3 compression method {compression_method}")
    if dictionary_id != 0:
        raise LayoutError(f"unexpected compression dictionary id {dictionary_id}")
    if compression_method == 1 and compression_frame_size != 16384:
        raise LayoutError(f"unexpected LZ4 compression frame size {compression_frame_size}")
    if compression_method != 1 and compression_frame_size != 0:
        raise LayoutError(f"unexpected compression frame size {compression_frame_size}")
    if any(value < 0 for value in header.values()):
        raise LayoutError(f"negative BinaryKV3 header field: {header}")
    if header["count_blocks"] != 0 or header["size_binary_blobs"] != 0 or header["size_block_compressed_sizes"] != 0:
        raise LayoutError("stock LaCo adapter expects no external blocks/blob bytes")
    if header["size_uncompressed_total"] != header["size_uncompressed_buffer1"] + header["size_uncompressed_buffer2"]:
        raise LayoutError("LaCo uncompressed buffer sizes do not add to total")
    if len(data_block) != 120 + header["size_compressed_total"]:
        raise LayoutError("LaCo compressed total does not close at block end")

    frame1_start = 120
    frame2_start = frame1_start + header["size_compressed_buffer1"]
    frame1_end = frame2_start
    frame2_end = frame2_start + header["size_compressed_buffer2"]
    if frame2_end != len(data_block):
        raise LayoutError("LaCo compressed buffer slices leave trailing bytes")
    frame1 = data_block[frame1_start:frame1_end]
    frame2 = data_block[frame2_start:frame2_end]
    if compression_method == 0:
        if len(frame1) != header["size_uncompressed_buffer1"] or len(frame2) != header["size_uncompressed_buffer2"]:
            raise LayoutError("uncompressed LaCo buffers have inconsistent sizes")
        buffer1, buffer2 = frame1, frame2
    elif compression_method == 1:
        buffer1 = _lz4_block_decompress(frame1, header["size_uncompressed_buffer1"])
        buffer2 = _lz4_block_decompress(frame2, header["size_uncompressed_buffer2"])
    else:
        try:
            buffer1 = module.decompress_zstd(frame1)
            buffer2 = module.decompress_zstd(frame2)
        except Exception as exc:  # pragma: no cover - only future stock variants
            raise LayoutError(f"Zstandard LaCo decompression failed: {exc}") from exc
        if len(buffer1) != header["size_uncompressed_buffer1"] or len(buffer2) != header["size_uncompressed_buffer2"]:
            raise LayoutError("Zstandard LaCo buffer sizes disagree with header")

    auxiliary, buffer1_lane_end, buffer1_padding = module.split_scalar_lanes(
        buffer1,
        "buffer1_auxiliary",
        header["count_bytes1"],
        header["count_bytes2"],
        header["count_bytes4"],
        header["count_bytes8"],
    )
    if buffer1_lane_end != len(buffer1):
        raise LayoutError(f"LaCo buffer1 lanes do not close: {buffer1_lane_end} != {len(buffer1)}")
    if auxiliary.four.remaining < 4:
        raise LayoutError("LaCo buffer1 Bytes4 lacks string count")
    count_strings = auxiliary.four.i32()
    string_start = auxiliary.one.position
    strings = module.parse_string_pool(auxiliary.one, count_strings)
    object_lengths_size = header["count_objects_buffer2"] * 4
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
    if len(buffer2) < 4 + header["count_types"]:
        raise LayoutError("LaCo buffer2 is shorter than its type stream/trailer")
    trailer = module.struct.unpack_from("<I", buffer2, len(buffer2) - 4)[0]
    if trailer != module.BUFFER_TRAILER:
        raise LayoutError(f"unexpected LaCo buffer2 trailer 0x{trailer:08x}")
    types_start = len(buffer2) - 4 - header["count_types"]
    if main_lane_end != types_start:
        raise LayoutError(f"LaCo buffer2 lanes do not meet type stream: {main_lane_end} != {types_start}")
    type_stream = module.ByteStream("buffer2.types", buffer2[types_start:types_start + header["count_types"]])
    evidence["binary_kv3_header"] = {
        "magic": f"0x{magic:08x}",
        "format_guid": format_guid.hex(),
        "compression_method": compression_method,
        "compression_frame_size": compression_frame_size,
        **header,
    }
    evidence["lane_layout"] = {
        "buffer1_padding": buffer1_padding,
        "buffer2_padding": buffer2_padding,
        "string_pool_bytes": auxiliary.one.position - string_start,
        "string_pool_entries": len(strings),
        "object_length_stream_bytes": len(object_lengths.data),
        "type_stream_bytes": len(type_stream.data),
        "trailer": f"0x{trailer:08x}",
    }
    decoder = module.BinaryKV3Decoder(
        strings=strings,
        main=main,
        auxiliary=auxiliary,
        object_lengths=object_lengths,
        types=module.TypeReader(type_stream),
        binary_blob_lengths=module.ByteStream("binary_blob_lengths", b""),
        binary_blobs=module.ByteStream("binary_blobs", b""),
        header=header,
    )
    root = decoder.read_node((), 0)
    if root.get("kind") != "object":
        raise LayoutError(f"expected LaCo object root, got {root.get('kind')}")
    return decoder.finish(root)
