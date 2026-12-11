"""Build a Deadlock Doom projector VPK in the workspace without installing it."""

from __future__ import annotations

import argparse
import hashlib
import json
import pathlib
import re
import tempfile
import xml.etree.ElementTree as ET
import zlib
from itertools import groupby
from urllib.parse import parse_qs, urlsplit

from tools import source2

ROOT = pathlib.Path(__file__).resolve().parent
LOCAL_BUILDS = pathlib.Path.home() / "research" / "deadlock-doom-port" / "builds"


STOCK_LAYOUT = "panorama/layout/hideout/hideout_in_world_label.vxml_c"
SCREEN_LAYOUT = "panorama/layout/doom_projector/surface.vxml_c"
SCRIPT = "panorama/scripts/doom_projector/projector.vjs_c"
ARCHIVE = "doom_projector_dir.vpk"
MAP_RESOURCE = "maps/dl_hideout.vpk"
HTML_ID = "DeadlockDoomProjectorHTML"
ROOT_ID = "DeadlockDoomProjectorSurface"
ACTIVATE_ID = "DeadlockDoomProjectorActivate"
CLOSE_ID = "DeadlockDoomProjectorClose"
PATTERN_ID = "DeadlockDoomProjectorPattern"


def page_url(value: str) -> str:
    if not value:
        return value
    parts = urlsplit(value)
    if (
        parts.scheme != "https"
        or not parts.hostname
        or parts.username is not None
        or parts.password is not None
        or any(ord(c) < 33 for c in value)
        or "\\" in value
    ):
        raise argparse.ArgumentTypeError("use an HTTPS page URL without credentials")
    return value


def uses_input_bridge(url: str) -> bool:
    query = parse_qs(urlsplit(url).query, keep_blank_values=True)
    return query.get("mode") == ["doom"] and query.get("bridge") == ["1"]


def add_scripts(layout, root, paths):
    scripts = source2._script_group(layout, root)
    if scripts is None:
        scripts = layout._object_node([("eType", layout._string_node("SCRIPTS"))])
        layout._append_child(layout._root_node(root), scripts)
    for path in paths:
        layout._append_child(scripts, layout._include_node(path))


def find_panel(layout, node, panel_id):
    if layout._type(node) == "PANEL" and dict(layout._attributes(node)).get("id") == panel_id:
        return node
    for child in layout._node_children(node):
        match = find_panel(layout, child, panel_id)
        if match is not None:
            return match
    return None


def controls(layout, target):
    stock_watch = target == "watch"
    caption_style = (
        "color: #f1d6af; horizontal-align: center; vertical-align: center; "
        "text-align: center;"
    )
    corner_style = (
        "background-color: #16100de8; border: 1px solid #d7ab71; z-index: 2; "
        "horizontal-align: right; vertical-align: top;"
    )

    def button(panel_id, label, style, font_size):
        return layout._panel_node("Button", [("id", panel_id), ("hittest", "true"), ("style", style)], [
            layout._panel_node("Label", [
                ("text", label), ("hittest", "false"),
                ("style", f"{caption_style} font-size: {font_size}px;"),
            ]),
        ])

    if stock_watch:
        activate_style = close_style = f"{corner_style} padding: 2px 5px;"
        activate_font = close_font = 10
    else:
        activate_style = (
            "width: 100%; height: 100%; z-index: 2; background-color: #16100dbb; "
            "border: 3px solid #d7ab71;"
        )
        close_style = f"{corner_style} width: 64px; height: 64px;"
        activate_font, close_font = 80, 48

    pattern_size = 10 if stock_watch else 48
    pattern = layout._panel_node("Label", [
        ("id", PATTERN_ID),
        ("text", "PROJECTOR"),
        ("hittest", "false"),
        ("style", f"visibility: collapse; {caption_style} font-size: {pattern_size}px;"),
    ])
    return [
        pattern,
        button(ACTIVATE_ID, "DOOM", activate_style, activate_font),
        button(CLOSE_ID, "×", f"{close_style} visibility: collapse;", close_font),
    ]


def embedded_controls(layout, scale):
    from distribution.title_art import TITLE_TEXTURE

    panel = layout._panel_node
    full = "width: 100%; height: 100%;"
    center = "horizontal-align: center;"
    text_color = "#f4e9d3"

    def label(text, size, position, color=text_color):
        return panel("Label", [
            ("text", text), ("hittest", "false"),
            ("style", f"font-size: {size * scale}px; color: {color}; {position}"),
        ])

    def footer(text):
        return panel("Panel", [
            ("hittest", "false"),
            ("style", "width: 100%; height: 16%; vertical-align: bottom; background-color: #100f13;"),
        ], [label(text, 10, center + " vertical-align: center;")])

    art = panel("Image", [
        ("hittest", "false"), ("scaling", "stretch-to-fit-preserve-aspect"),
        ("style", "width: 100%; height: 84%;"),
    ])
    # Valve's cooked layout stores Image.src as a typed resource reference.
    layout._append_child(art, layout._object_node([
        ("eType", layout._string_node("PANEL_ATTRIBUTE")), ("name", layout._string_node("src")),
        ("child", layout._object_node([
            ("eType", layout._string_node("REFERENCE_COMPILED")), ("name", layout._string_node(TITLE_TEXTURE)),
        ])),
    ]))
    title = panel("Panel", [("id", "DeadlockDoomTitle"), ("hittest", "false"), ("style", full)], [
        art, footer("Press F8 to start"),
    ])

    rows = [label("Controls", 13, center + " margin-top: 2%;")]
    for i, (keys, action) in enumerate([
        ("I / K", "Forward / back"), ("J / L", "Strafe left / right"),
        ("U / O", "Turn left / right"), ("H", "Fire"), ("P", "Use door / switch"),
    ]):
        top = f"margin-top: {20 + i * 12}%;"
        rows.append(label(keys, 10, top + " margin-left: 16%;", "#ecc78a"))
        rows.append(label(action, 10, top + " margin-left: 43%;"))
    guide = panel("Panel", [
        ("id", "DeadlockDoomPauseGuide"), ("hittest", "false"),
        ("style", full + " background-color: #221f22; visibility: collapse;"),
    ], [*rows, footer("Press F8 to resume")])
    close = panel("Button", [
        ("id", CLOSE_ID), ("hittest", "true"),
        ("style", f"width: {11 * scale}px; height: {11 * scale}px; margin: {2 * scale}px; "
         "horizontal-align: right; background-color: #160f0c; z-index: 2; visibility: collapse;"),
    ], [label("×", 10, center + " vertical-align: center;")])
    return [
        panel("Button", [("id", ACTIVATE_ID), ("hittest", "true"),
                         ("style", full + " z-index: 2; background-color: #08080a;")], [title, guide]),
        close,
    ]


def compiled_layout(layout, stock: bytes, target: str, local_renderer=False, *, embedded=False, scripts=(SCRIPT,)):
    root, _ = layout._decode_bytes(layout._resource_block(stock, b"LaCo"))
    ast = layout._root_node(root)
    if embedded:
        surface_type, surface_id = "Panel", "DeadlockDoomEmbeddedFrame"
    elif local_renderer:
        surface_type, surface_id = "Image", "DeadlockDoomLocalFrame"
    else:
        surface_type, surface_id = "CitadelHTMLPanel", HTML_ID
    browser = layout._panel_node(surface_type, [
        ("id", surface_id),
        *([("scaling", "stretch-to-fit-preserve-aspect")] if local_renderer else []),
        ("hittest", "false"),
        ("acceptsfocus", "false"),
        ("style", "width: 100%; height: 100%; visibility: collapse;"),
    ])

    if target == "watch":
        host = find_panel(layout, ast, "Watch")
        if host is None or find_panel(layout, ast, HTML_ID) is not None:
            raise ValueError("the installed hideout label has no unique Watch branch")
    else:
        # LaCo uses the same root structure as the game's other world panels.
        # Reuse the installed resource envelope to preserve its loader format.
        remove = {"PANEL", "SCRIPTS", "SNIPPETS"}
        children = layout._object_value(ast, "vecChildren")["items"]
        children[:] = [node for node in children if layout._type(node) not in remove]
        host = layout._panel_node("Panel", [
            ("id", ROOT_ID),
            ("class", "doom-projector-surface"),
            ("hittest", "true"),
            ("hittestchildren", "true"),
            ("style", "width: 100%; height: 100%;"),
        ])
        layout._append_child(ast, host)

    panes = [browser]
    if local_renderer:
        panes.append(layout._panel_node("Image", [
            ("id", "DeadlockDoomLocalBack"),
            ("scaling", "stretch-to-fit-preserve-aspect"),
            ("hittest", "false"),
            ("style", "width:100%; height:100%; visibility:collapse;"),
        ]))
    buttons = embedded_controls(layout, 6) if embedded else controls(layout, target)
    for child in [*panes, *buttons]:
        layout._append_child(host, child)
    add_scripts(layout, root, scripts)
    compiled = layout._build_authentic_layout_resource(root, stock)
    original_blocks = dict(layout._resource_blocks(stock))
    patched_blocks = dict(layout._resource_blocks(compiled))
    if original_blocks.keys() != patched_blocks.keys() or any(
        data != patched_blocks[tag] for tag, data in original_blocks.items() if tag != b"LaCo"
    ):
        raise ValueError("non-layout resource blocks changed")

    result, _ = layout._decode_bytes(patched_blocks[b"LaCo"])
    xml = layout._render(result)
    parsed = ET.fromstring(xml)
    host_id = "Watch" if target == "watch" else ROOT_ID
    hosts = parsed.findall(f".//*[@id='{host_id}']")
    required_controls = (ACTIVATE_ID, CLOSE_ID) if embedded else (ACTIVATE_ID, CLOSE_ID, PATTERN_ID)
    if (
        len(hosts) != 1
        or len(hosts[0].findall(f"./{surface_type}[@id='{surface_id}']")) != 1
        or any(len(hosts[0].findall(f"./*[@id='{panel_id}']")) != 1 for panel_id in required_controls)
        or source2._script_refs(layout, result)[-len(scripts):] != list(scripts)
    ):
        raise ValueError("projector HTML or script did not survive the layout round-trip")
    return compiled, xml


def check_output(output, game_root):
    output = output.resolve()
    if not inside_build_roots(output) or output.is_relative_to(game_root.resolve()):
        raise ValueError(f"choose a new directory inside doom-projector or {LOCAL_BUILDS}")
    if output.exists():
        raise ValueError(f"output already exists: {output}")
    return output


def inside_build_roots(path):
    return path.is_relative_to(ROOT) or path.is_relative_to(LOCAL_BUILDS.resolve())


def checked_client(citadel):
    version = dict(re.findall(r"^([A-Za-z]+)=([^\r\n]+)", (citadel / "steam.inf").read_text(), re.M))
    return {name: version.get(name) for name in ("ClientVersion", "SourceRevision")}


def stream_map_package(output_path, map_path, resources):
    """Pack the full map as a nested VPK using bounded reads."""
    map_path = map_path.resolve()
    if not inside_build_roots(map_path) or map_path.name != "dl_hideout.vpk":
        raise ValueError("--map-archive must point to the workspace-built dl_hideout.vpk")
    map_crc = 0
    map_bytes = 0
    with map_path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            map_crc = zlib.crc32(chunk, map_crc)
            map_bytes += len(chunk)
    if not 28 <= map_bytes < 2**32:
        raise ValueError("map archive size is outside the VPK range")

    entries = []
    for relative, data in [*resources, (MAP_RESOURCE, map_path)]:
        path = pathlib.PurePosixPath(relative)
        length, crc = (map_bytes, map_crc) if data == map_path else (len(data), zlib.crc32(data))
        entries.append((path.suffix[1:], str(path.parent), path.stem, data, length, crc))
    entries.sort(key=lambda entry: entry[:3])

    tree = bytearray()
    offset = 0
    for extension, by_extension in groupby(entries, key=lambda entry: entry[0]):
        tree += extension.encode() + b"\0"
        for directory, by_directory in groupby(by_extension, key=lambda entry: entry[1]):
            tree += directory.encode() + b"\0"
            for _, _, stem, _, length, crc in by_directory:
                tree += stem.encode() + b"\0"
                tree += source2.VPK_ENTRY.pack(crc, 0, 0x7FFF, offset, length, 0xFFFF)
                offset += length
            tree += b"\0"
        tree += b"\0"
    tree += b"\0"
    header = source2.VPK_HEADER.pack(source2.VPK_SIGNATURE, 2, len(tree), offset, 0, 48, 0)
    checksums = hashlib.md5(tree).digest() + hashlib.md5(b"").digest()
    file_md5 = hashlib.md5()
    with output_path.open("xb") as out:
        def write(data):
            out.write(data)
            file_md5.update(data)

        write(header)
        write(tree)
        for _, _, _, data, _, _ in entries:
            if data != map_path:
                write(data)
                continue
            copied = 0
            current_crc = 0
            with map_path.open("rb") as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                    write(chunk)
                    copied += len(chunk)
                    current_crc = zlib.crc32(chunk, current_crc)
            if (copied, current_crc) != (map_bytes, map_crc):
                raise ValueError("map bytes changed while the archive was being built")
        write(checksums)
        out.write(file_md5.digest())


def build(args):
    stock_reader, layout, native = source2._helpers()
    packer = source2._pack_helper()
    output = check_output(args.output_dir, args.game_root)
    stock = stock_reader.read_stock_resource(args.game_root, STOCK_LAYOUT)
    citadel = stock.vpk_path.parent
    target_layout = STOCK_LAYOUT if args.target == "watch" else SCREEN_LAYOUT
    if args.map_archive and args.target != "screen":
        raise ValueError("the patched map requires --target screen")
    if args.preview_on_load and (args.target != "screen" or not args.page_url):
        raise ValueError("--preview-on-load requires --target screen and --page-url")
    if args.local_renderer and (args.target != "screen" or args.page_url):
        raise ValueError("--local-renderer uses the dedicated screen and its loopback companion")
    resources = [target_layout, SCRIPT] + ([MAP_RESOURCE] if args.map_archive else [])
    inventory = source2._inventory_addons(citadel, {path.casefold() for path in resources})
    if inventory["target_collisions"]:
        raise ValueError(f"an installed add-on already owns a projector resource: {target_layout}")

    layout_bytes, layout_xml = compiled_layout(layout, stock.data, args.target, args.local_renderer)
    input_bridge = args.target == "screen" and uses_input_bridge(args.page_url)
    config = json.dumps({
        "mode": {"watch": "stock-watch", "screen": "dedicated-surface"}[args.target],
        "pageUrl": args.page_url,
        "previewOnLoad": args.preview_on_load,
        "inputBridge": input_bridge,
        "htmlId": HTML_ID,
        "activationId": ACTIVATE_ID,
        "closeId": CLOSE_ID,
        "patternId": PATTERN_ID,
    }, ensure_ascii=True)
    source_name = "local_projector.js" if args.local_renderer else "projector.js"
    script = f"$.DeadlockDoomProjectorConfig = {config};\n".encode() + (ROOT / "panorama" / source_name).read_bytes()
    compiled_script = native.build_resource(script, ".js")
    native._validate_resource(compiled_script, ".js", script)

    compiled = [(target_layout, layout_bytes), (SCRIPT, compiled_script)]
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="doom-projector-", dir=output.parent) as scratch:
        stage = pathlib.Path(scratch) / "stage"
        stage.mkdir()
        vpk_path = stage / ARCHIVE
        if args.map_archive:
            stream_map_package(vpk_path, args.map_archive, compiled)
            index = source2._scan_vpk_targets(vpk_path, set(resources))
            if index["entry_count"] != 3 or len(index["target_collisions"]) != 3:
                raise ValueError("the map package index did not round-trip")
            package_hash = index["sha256"]
        else:
            resource_root = pathlib.Path(scratch) / "resources"
            for relative, data in compiled:
                path = resource_root / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
            vpk = packer.build_vpk(resource_root)
            if packer.verify_vpk(vpk) != 2:
                raise ValueError("projector VPK did not round-trip with two resources")
            vpk_path.write_bytes(vpk)
            package_hash = source2._sha256_bytes(vpk)
        (stage / "layout.xml").write_text(layout_xml, encoding="utf-8")
        receipt = {
            "client": checked_client(citadel),
            "target": args.target,
            "page_url": args.page_url or None,
            "preview_on_load": args.preview_on_load,
            "local_renderer": args.local_renderer,
            "input_bridge": input_bridge,
            "stock_layout": {"path": STOCK_LAYOUT, "sha256": stock.sha256},
            "resources": resources,
            "vpk_sha256": package_hash,
        }
        (stage / "build.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
        stage.rename(output)
    print(output / ARCHIVE)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game-root", type=pathlib.Path, default=source2.DEFAULT_GAME_ROOT)
    parser.add_argument("--output-dir", type=pathlib.Path, required=True)
    parser.add_argument("--target", choices=("screen", "watch"), default="screen")
    parser.add_argument("--local-renderer", action="store_true", help="display the local companion's Doom framebuffer")
    parser.add_argument("--page-url", type=page_url, default="")
    parser.add_argument("--preview-on-load", action="store_true", help="show the HTTPS page without taking game input")
    parser.add_argument("--map-archive", type=pathlib.Path, help="include the workspace-built dl_hideout.vpk")
    args = parser.parse_args()
    try:
        build(args)
    except (OSError, ValueError, RuntimeError) as exc:
        parser.exit(1, f"{exc}\n")


if __name__ == "__main__":
    main()
