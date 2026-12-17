# SPDX-License-Identifier: MPL-2.0
"""Shared Panorama resource encoding for the release and local layout tests."""

from pathlib import Path
import struct
from zlib import crc32

from tools import build_ui as ui


DASHBOARD = Path("panorama/layout/dashboard.vxml_c")
HUD = Path("panorama/layout/hud.vxml_c")


def read_layout_blocks(resource):
    data = resource.read_bytes()
    size, header_version, version, table_offset, count = struct.unpack_from("<IHHII", data)
    table_start = 8 + table_offset
    table_end = table_start + 12 * count
    if size != len(data) or (header_version, version) != (12, 3) or not 16 <= table_start <= table_end <= size:
        raise ValueError(f"Unexpected layout header in {resource.name}")

    blocks = {}
    for offset in range(table_start, table_end, 12):
        tag, relative, length = struct.unpack_from("<4sII", data, offset)
        start = offset + 4 + relative
        end = start + length
        if tag in blocks or not table_end <= start <= end <= size:
            raise ValueError(f"Unexpected block {tag!r} in {resource.name}")
        blocks[tag] = data[start:end]
    return blocks


def compile_layout(viewer, resource, patch=None, *, include_script=True, script_ref):
    blocks = read_layout_blocks(resource)
    parsed = ui.dump_blocks(viewer, resource)
    top = parsed["LaCo"]["m_AST"]["m_pRoot"]["vecChildren"]
    weak_references = parsed["RED2"]["m_WeakReferenceList"]
    script_reference = ui.ResourceName(script_ref)
    if not top or top[0]["eType"] != "STYLES" or any(node["eType"] == "SCRIPTS" for node in top):
        raise ValueError(f"Unexpected stock script structure in {resource.name}")
    if script_reference in weak_references:
        raise ValueError(f"Script reference already present in {resource.name}")

    if patch:
        patch(resource.name, top[-1])
    if include_script:
        reference = {"eType": "REFERENCE_COMPILED", "name": script_ref}
        include = {"eType": "INCLUDE", "child": reference, "sourceLineColumn": [0, 0]}
        top.insert(1, {"eType": "SCRIPTS", "child": include, "sourceLineColumn": [0, 0]})
        weak_references.append(script_reference)
    blocks[b"LaCo"] = ui.write_kv3(parsed["LaCo"])
    blocks[b"RED2"] = ui.write_kv3(parsed["RED2"])
    return ui.write_resource(3, blocks)


def compile_script(source, *, script_ref):
    edit_info = {
        "m_InputDependencies": [{
            "m_RelativeFilename": script_ref.removesuffix(".vjs") + ".js",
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
    return ui.write_resource(4, {b"RED2": ui.write_kv3(edit_info), b"DATA": source})


def identity_patch(name, root):
    if name != HUD.name or root.get("name") != "CitadelHud" or root.get("eType") != "PANEL":
        raise ValueError("Check the native HUD")
    prop = ui.property_node
    for key in ("PopupManager", "CitadelHudHeroShop", "BTIdentityOnly"):
        count = sum(prop("id", key) in ui.children(node) for node in ui.walk(root))
        if count != (0 if key == "BTIdentityOnly" else 1):
            raise ValueError(f"Unexpected HUD anchor {key}")
    root["vecChildren"].append({
        "eType": "PANEL", "name": "CitadelBuildDetails", "sourceLineColumn": [0, 0],
        "vecChildren": [prop("id", "BTIdentityOnly"), prop("hide_mods", "true"),
                        prop("hittest", "false"), prop("hittestchildren", "false"),
                        prop("acceptsfocus", "false"),
                        prop("style", "visibility: collapse; ignore-parent-flow: true; opacity: 0;")],
    })
