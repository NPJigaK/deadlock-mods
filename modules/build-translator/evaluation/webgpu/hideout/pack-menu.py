# SPDX-License-Identifier: MPL-2.0
"""Build the local two-panel Hideout experiment into an empty test directory."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
from official_names import tooltip_code
sys.path.insert(0, str(HERE.parents[2]))
from tools import build_ui as ui

stock_tooltip = ui.patch_layout


def patch_tooltip(layout, *, static_html):
    stock_tooltip(layout, static_html=static_html)
    for n in ui.walk(layout["m_AST"]["m_pRoot"]["vecChildren"][-1]):
        children = ui.children(n)
        if ui.property_node("class", "NotesContainer") in children:
            prop = ui.property_node
            index = next(i for i, node in enumerate(children)
                         if prop("id", "BuildTranslatorAnnotation") in ui.children(node))
            # Keep the original stationary when the delayed indicator appears.
            # The translated label still gets the full width.
            source = children[index]["vecChildren"]
            if any(child.get("name") == "style" for child in source):
                raise ValueError("Stock annotation already has inline styles")
            source.append(prop("style", "padding-right: 22px;"))
            children[index:index] = [
                {
                    "eType": "PANEL", "name": "Panel", "sourceLineColumn": [0, 0],
                    "vecChildren": [prop("id", "BTNoteProgress"), prop("visible", "false"),
                                    prop("hittest", "false"), prop("style",
                                        "ignore-parent-flow: true; horizontal-align: right; vertical-align: top; "
                                        "width: 18px; height: 18px; "
                                        'background-image: url("s2r://panorama/images/control_icons/spinner_png.vtex"); '
                                        "background-size: contain; wash-color: #f6dfab; animation-name: RotateIcon; "
                                        "animation-duration: 2s; animation-timing-function: linear; "
                                        "animation-iteration-count: infinite;")],
                },
                {
                    "eType": "PANEL", "name": "Label", "sourceLineColumn": [0, 0],
                    "vecChildren": [prop("id", "BTNoteState"), prop("visible", "false"),
                                    prop("style", "horizontal-align: right; font-size: 14px; color: #f6dfab;")],
                },
            ]
            return
    raise ValueError("Missing annotation container")


def patch_dashboard(layout, *, static_html):
    top = layout["m_AST"]["m_pRoot"]["vecChildren"]
    root = top[-1]
    if [n["eType"] for n in top] != ["STYLES", "SNIPPETS", "PANEL"] or root["name"] != "CitadelDB":
        raise ValueError("Unrecognized stock dashboard")
    reference = {"eType": "REFERENCE_COMPILED", "name": ui.SCRIPT_REF}
    include = {"eType": "INCLUDE", "child": reference, "sourceLineColumn": [0, 0]}
    top.insert(1, {"eType": "SCRIPTS", "child": include, "sourceLineColumn": [0, 0]})
    prop = ui.property_node
    root["vecChildren"].append({
        "eType": "PANEL", "name": "HTML", "sourceLineColumn": [0, 0],
        "vecChildren": [prop("id", "BTPrepareBrowser"), prop("hittest", "false"),
                        prop("hittestchildren", "false"),
                        prop("style", "ignore-parent-flow: true; width: 2px; height: 2px; opacity: 0.01;")],
    })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("site", "url-file", "stock", "viewer", "packer", "out"):
        parser.add_argument("--" + flag, type=Path, required=True)
    parser.add_argument("--action", choices=["prepare", "simulate", "seed", "retire"], required=True)
    parser.add_argument("--companion", nargs=2, type=Path, metavar=("SITE", "URL_FILE"))
    parser.add_argument("--official-names", action="store_true", help="Use installed UI names in the local Hy Q8 tooltip")
    parser.add_argument("--control", choices=["ui", "idle"],
                        help="Observe hovers without translating. Only idle prepares the model.")
    args = parser.parse_args()
    if args.control and args.action != "prepare":
        parser.error("A control needs the prepare action")
    if args.official_names and args.action not in {"prepare", "simulate"}:
        parser.error("Names require a tooltip")
    url, lock = endpoint(parser, args.site, args.url_file, args.official_names)
    second = ""
    if args.companion:
        if args.action not in {"seed", "retire"}:
            parser.error("Use a companion only to install or retire both test sites")
        other, other_lock = endpoint(parser, *args.companion)
        if urlsplit(url).netloc != urlsplit(other).netloc or urlsplit(url).scheme != urlsplit(other).scheme \
                or url.startswith(other) or other.startswith(url) or lock == other_lock:
            parser.error("Expected two separate stages in sibling directories of one test origin")
        second = other + "#" + args.action + "-" + other_lock
    build(args, url, lock, second)


def endpoint(parser, site, url_file, names=False):
    url = url_file.read_text(encoding="utf-8-sig").strip()
    parsed = urlsplit(url)
    if (not parsed.hostname or not url.endswith("/") or parsed.username is not None
            or parsed.query or parsed.fragment or re.search(r"[\s\\]", url)
            or not (parsed.scheme == "https" or
                    (parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1")))):
        parser.error("Supply a dedicated HTTPS directory or a local test directory")
    config = (site / "settings.js").read_text(encoding="utf-8").strip()
    settings = json.loads(config.removeprefix("export const settings = ").removesuffix(";"))
    lock = settings["lock"]
    if names and (settings.get("prompt") != "hy" or settings.get("nameHints") is not True
                  or settings.get("maxNameHints") != 4):
        parser.error("Restage hy-q8-menu with support for four names per note")
    if not settings.get("request") or not re.fullmatch("[a-f0-9]{64}", lock):
        parser.error("Expected a staged menu experiment")
    return url, lock


def build(args, url, lock, second):
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=False)
    overlay = out / "overlay"
    overlay.mkdir()
    ui.UI_JS = out / "empty.js"
    ui.UI_JS.write_text("", encoding="utf-8")

    def compile_panel(name, target, patch):
        src = (HERE / name).read_text(encoding="utf-8")
        if src.count("URL_HERE") != 1:
            raise ValueError("Panel template changed")
        rendered = src.replace("URL_HERE", json.dumps(target)).replace("LOCK_HERE", json.dumps(lock))
        rendered = rendered.replace("NEXT_HERE", json.dumps(second))
        if name == "tooltip.js" and args.control:
            marker = "var observeOnly = false;"
            if rendered.count(marker) != 1:
                raise ValueError("Missing hover control flag")
            rendered = rendered.replace(marker, "var observeOnly = true;")
        if name == "tooltip.js" and args.official_names:
            marker = "// OPTIONAL_OFFICIAL_NAMES"
            if rendered.count(marker) != 1:
                raise ValueError("Missing name slot")
            rendered = rendered.replace(marker, tooltip_code(args.stock, args.viewer))
        script = out / name
        script.write_text(rendered, encoding="utf-8")
        ui.patch_layout = patch
        layout, _ = ui.build_ui(args.stock, script, overlay, args.viewer)
        blocks = ui.dump_blocks(args.viewer.resolve(), layout)
        if ui.SCRIPT_REF not in repr(blocks["LaCo"]):
            raise ValueError("Missing script reference")

    # Each command runs in its own process. Retirement needs only the dashboard.
    if args.action not in {"seed", "retire"}:
        compile_panel("tooltip.js", url, patch_tooltip)
    ui.LAYOUT = Path("panorama/layout/dashboard.vxml_c")
    ui.SCRIPT = Path("panorama/scripts/build_translator_prepare.vjs_c")
    ui.SCRIPT_REF = ui.SCRIPT.as_posix().removesuffix("_c")
    # A fresh page entering release owns the same browser lock but starts
    # no engine. Both controls open the normal HTML panel in the tooltip.
    action = "release" if args.control == "ui" else args.action
    compile_panel("menu.js", url + "#" + action + "-" + lock, patch_dashboard)
    vpk = out / "test_dir.vpk"
    subprocess.run([args.packer, "--no-progress", "--single-file", "--version", "1",
                    "--output", vpk, overlay], check=True)
    subprocess.run([args.packer, "--no-progress", "--verify-checksums", "all", vpk], check=True)
    if vpk.stat().st_size > 512 * 1024:
        raise ValueError("Unexpected test package size")
    data = vpk.read_bytes()
    if (url + "#" + action + "-" + lock).encode() not in data:
        raise ValueError("Unexpected boot target")
    if second and second.encode() not in data:
        raise ValueError("Missing second boot target")
    print(args.control or args.action, len(data), hashlib.sha256(data).hexdigest())


if __name__ == "__main__":
    main()
