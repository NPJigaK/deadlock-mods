# SPDX-License-Identifier: MPL-2.0
"""Build the tooltip override from the stock layout in an installed Deadlock VPK."""

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import re
import struct
import subprocess
import tempfile
from uuid import UUID
from zlib import crc32


LAYOUT = Path("panorama/layout/tooltips/citadel_tooltip_mod_details.vxml_c")
SCRIPT = Path("panorama/scripts/build_translator_shop.vjs_c")
SCRIPT_REF = str(SCRIPT.as_posix().removesuffix("_c"))
UI_JS = Path(__file__).resolve().parents[1] / "ui" / "shop-tooltip.js"
STATIC_HTML_MARKER = "// build-translator: static-html-panel"
TOKEN = re.compile(r'\s+|"(?:\\.|[^"\\])*"|[\w-]+|[{}\[\]=,:]')
KV3_GENERIC = UUID("7412167c-06e9-4698-aff2-e63eb59037e7").bytes_le


@dataclass(frozen=True)
class ResourceName:
    value: str


def read_kv3(text):
    """Read the scalar and collection forms used by the stock tooltip dumps."""
    tokens = []
    cursor = 0
    for match in TOKEN.finditer(text):
        if match.start() != cursor:
            raise ValueError(f"Unexpected KV3 text at {cursor}")
        cursor = match.end()
        if not match[0].isspace():
            tokens.append(match[0])
    if cursor != len(text):
        raise ValueError(f"Unexpected KV3 text at {cursor}")

    index = 0

    def take(expected=None):
        nonlocal index
        if index == len(tokens):
            raise ValueError("Truncated KV3 text")
        token = tokens[index]
        index += 1
        if expected is not None and token != expected:
            raise ValueError(f"Expected {expected!r}, got {token!r}")
        return token

    def value():
        token = take()
        if token == "{":
            result = {}
            while tokens[index] != "}":
                key = take()
                if key.startswith('"'):
                    key = json.loads(key)
                take("=")
                result[key] = value()
            take("}")
            return result
        if token == "[":
            result = []
            while tokens[index] != "]":
                result.append(value())
                if tokens[index] != "]":
                    take(",")
            take("]")
            return result
        if token.startswith('"'):
            return json.loads(token)
        if token == "resource_name":
            take(":")
            return ResourceName(json.loads(take()))
        if token in ("true", "false", "null"):
            return {"true": True, "false": False, "null": None}[token]
        return int(token)

    parsed = value()
    if index != len(tokens):
        raise ValueError("Unexpected tokens after the KV3 root")
    return parsed


def write_kv3(value):
    """Write uncompressed BinaryKV3 v5 in the subset used by Panorama."""
    # Lane structure: https://github.com/ValveResourceFormat/ValveResourceFormat/blob/master/ValveResourceFormat/Resource/ResourceTypes/BinaryKV3.cs
    strings = {}
    types = bytearray()
    words = bytearray()
    object_lengths = bytearray()
    nodes = arrays = elements = 0

    def word(number):
        words.extend(struct.pack("<i", number))

    def string_id(text):
        return strings.setdefault(text, len(strings)) if text else -1

    def write(item):
        nonlocal nodes, arrays, elements
        nodes += 1
        if isinstance(item, dict):
            types.append(9)  # object
            object_lengths.extend(struct.pack("<I", len(item)))
            for name, child in item.items():
                word(string_id(name))
                write(child)
        elif isinstance(item, list):
            types.append(8)  # array
            arrays += 1
            elements += max(1, len(item))
            word(len(item))
            for child in item:
                write(child)
        elif isinstance(item, ResourceName):
            types.extend((0x86, 2))  # string flagged as resource name
            word(string_id(item.value))
        elif isinstance(item, str):
            types.append(6)
            word(string_id(item))
        elif item is None:
            types.append(1)
        elif isinstance(item, bool):
            types.append(13 if item else 14)
        elif isinstance(item, int):
            unsigned = item >= 0
            types.append(12 if unsigned else 11)
            words.extend(struct.pack("<I" if unsigned else "<i", item))
        else:
            raise TypeError(f"Unsupported KV3 value: {type(item)}")

    write(value)
    string_bytes = b"".join(name.encode("utf-8") + b"\0" for name in strings)
    first = string_bytes + bytes(-len(string_bytes) % 4) + struct.pack("<I", len(strings))
    second = object_lengths + words + types + struct.pack("<I", 0xFFEEDD00)
    objects = len(object_lengths) // 4
    size = len(first) + len(second)
    header = struct.pack(
        "<I16sIHH4I2H18I", 0x4B563305, KV3_GENERIC, 0, 0, 0,
        len(string_bytes), 1, 0, len(types), objects, arrays,
        size, size, 0, 0, 0, 0, len(first), 0,
        len(second), 0, 0, 0, len(words) // 4, 0, nodes, objects, arrays, elements,
    )
    return header + first + second


def write_resource(version, blocks):
    header = bytearray(struct.pack("<IHHII", 0, 12, version, 8, len(blocks)))
    payload = bytearray(bytes(len(blocks) * 12))
    for index, (tag, block) in enumerate(blocks.items()):
        payload.extend(bytes(-(len(header) + len(payload)) % 16))
        field = index * 12
        relative_offset = len(payload) - (field + 4)
        struct.pack_into("<4sII", payload, field, tag, relative_offset, len(block))
        payload.extend(block)
    struct.pack_into("<I", header, 0, len(header) + len(payload))
    return header + payload


def children(node):
    if "child" in node:
        return [node["child"]]
    return node.get("vecChildren", [])


def walk(node):
    yield node
    for child in children(node):
        yield from walk(child)


def property_node(name, value):
    return {
        "eType": "PANEL_ATTRIBUTE", "name": name,
        "child": {"eType": "PANEL_ATTRIBUTE_VALUE", "name": value},
    }


def patch_layout(layout, *, static_html):
    root = layout["m_AST"]["m_pRoot"]
    top = root["vecChildren"]
    tooltip = top[-1]
    if [node["eType"] for node in top] != ["STYLES", "SNIPPETS", "PANEL"] or tooltip.get("name") != "CitadelTooltipModDetails":
        raise ValueError("Unrecognized stock tooltip layout")

    annotation_text = property_node("text", "#Citadel_Item_Build_Annotation")
    notes = [node for node in walk(tooltip) if property_node("class", "NotesContainer") in children(node)]
    if len(notes) != 1:
        raise ValueError("Stock build notes container changed")
    lines = notes[0]["vecChildren"]
    matches = [node for node in lines if node.get("name") == "Label" and annotation_text in children(node)]
    if len(matches) != 1 or property_node("class", "ModifiesLabel") not in children(matches[0]):
        raise ValueError("Stock build annotation label changed")
    annotation = matches[0]
    annotation["vecChildren"].append(property_node("id", "BuildTranslatorAnnotation"))
    lines.insert(lines.index(annotation) + 1, {
        "eType": "PANEL", "name": "Label", "sourceLineColumn": [0, 0],
        "vecChildren": [
            property_node("id", "BuildTranslatorTranslation"),
            property_node("class", "ModifiesLabel"),
            property_node("visible", "false"),
        ],
    })

    reference = {"eType": "REFERENCE_COMPILED", "name": SCRIPT_REF}
    include = {"eType": "INCLUDE", "child": reference, "sourceLineColumn": [0, 0]}
    top.insert(1, {"eType": "SCRIPTS", "child": include, "sourceLineColumn": [0, 0]})

    if static_html:
        tooltip["vecChildren"].append({
            "eType": "PANEL", "name": "HTML", "sourceLineColumn": [0, 0],
            "vecChildren": [
                property_node("id", "BuildTranslatorBrowser"),
                property_node("hittest", "false"),
                property_node("hittestchildren", "false"),
                property_node("style", "ignore-parent-flow: true; width: 2px; height: 2px; opacity: 0.01;"),
            ],
        })


def dump_blocks(source2viewer, resource):
    output = subprocess.run(
        [str(source2viewer), "-i", str(resource), "--block", "LaCo,RED2"],
        cwd=resource.parent, check=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding="utf-8",
    ).stdout
    chunks = re.split(r'--- Data for block "(LaCo|RED2)" ---\s*<!-- [^\n]+ -->\s*', output)
    blocks = dict(zip(chunks[1::2], chunks[2::2], strict=True))
    if set(blocks) != {"LaCo", "RED2"} or "PanoramaLayout [Version 3] [Header Version: 12]" not in chunks[0]:
        raise ValueError("Source 2 Viewer did not return both stock tooltip blocks")
    return {name: read_kv3(text) for name, text in blocks.items()}


def build_ui(stock_vpk: Path, provider_js: Path, output_dir: Path, source2viewer: Path) -> tuple[Path, Path]:
    source2viewer = source2viewer.resolve(strict=True)
    stock_vpk = stock_vpk.resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="build-translator-ui-") as temporary:
        stock = Path(temporary) / LAYOUT.name
        subprocess.run(
            [str(source2viewer), "-i", str(stock_vpk), "-f", LAYOUT.as_posix(), "-o", str(stock), "--quiet"],
            cwd=stock.parent, check=True,
        )
        blocks = dump_blocks(source2viewer, stock)

    provider = provider_js.read_text(encoding="utf-8-sig")
    patch_layout(blocks["LaCo"], static_html=STATIC_HTML_MARKER in provider.splitlines())
    blocks["RED2"]["m_WeakReferenceList"].append(ResourceName(SCRIPT_REF))
    layout = write_resource(3, {
        b"RED2": write_kv3(blocks["RED2"]), b"DATA": bytes(6), b"LaCo": write_kv3(blocks["LaCo"]),
    })
    source = (provider + "\n;\n" + UI_JS.read_text(encoding="utf-8")).encode("utf-8")
    edit_info = {
        "m_InputDependencies": [{
            "m_RelativeFilename": SCRIPT_REF.removesuffix(".vjs") + ".js",
            "m_SearchPath": "citadel", "m_nFileCRC": crc32(source), "m_bOptional": False,
            "m_bFileExists": True, "m_bIsGameFile": False,
        }],
        "m_AdditionalInputDependencies": [],
        "m_ArgumentDependencies": [],
        "m_SpecialDependencies": [{
            "m_String": "Panorama Preprocessor Presence/Version", "m_CompilerIdentifier": "CompileJavaScript",
            "m_nFingerprint": 0, "m_nUserData": 0,
        }],
        "m_SpecialInputDependencies": [],
        "m_AdditionalRelatedFiles": [],
        "m_ChildResourceList": [],
        "m_WeakReferenceList": [],
        "m_SearchableUserData": {"IsChildResource": 0},
        "m_SubassetReferences": None,
        "m_SubassetDefinitions": None,
    }
    script = write_resource(4, {b"RED2": write_kv3(edit_info), b"DATA": source})
    paths = output_dir / LAYOUT, output_dir / SCRIPT
    for path, content in zip(paths, (layout, script), strict=True):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
    return paths


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stock-vpk", required=True, type=Path)
    parser.add_argument("--provider-js", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    parser.add_argument("--source2viewer", required=True, type=Path)
    args = parser.parse_args()
    for path in build_ui(args.stock_vpk, args.provider_js, args.output_dir, args.source2viewer):
        print(path)


if __name__ == "__main__":
    main()
