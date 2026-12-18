# SPDX-License-Identifier: MPL-2.0
"""Build one local player archive and its matching immutable HTTPS site. Never deploy."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
MODULE = HERE.parent
sys.path.insert(0, str(MODULE))
from tools.panorama_resources import DASHBOARD, HUD, compile_layout, compile_script, identity_patch, ui
from hud.assemble import source, SCRIPTS, UI_LOCALES
from official_index import build_index, load_aliases
from verify_site import ASSETS as SITE_FILES, check_stage, validate_origin, verify_site

VERSION = "0.1.0-beta.10"
PREVIEW = "https://build-translator.invalid"
SCRIPT = Path("panorama/scripts/build_translator.vjs_c")
VPK = "build_translator_dir.vpk"
ASSETS = set(SITE_FILES)
LAYOUTS = (DASHBOARD, HUD)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def info(path):
    with path.open("rb") as stream:
        return {"bytes": path.stat().st_size, "sha256": hashlib.file_digest(stream, "sha256").hexdigest()}


def origin(value):
    return PREVIEW if value is None else "https://" + validate_origin(value)


def player_guide(url, *, preview, verified):
    notice = ""
    if preview:
        notice = "UNCONFIGURED LOCAL PREVIEW. No engine host. Translation is unavailable.\n\n"
    elif not verified:
        notice = "LOCAL CANDIDATE. Confirm that the matching engine is live before use.\n\n"
    return notice + (HERE / "PLAYER.md").read_text("utf-8") + f"\nEngine directory\n{url}\n"


def validate_targets():
    rows = json.loads((HERE / "targets.json").read_text("utf-8"))
    names = {row["code"]: row["name"] for row in rows}
    match = re.search(r"export const targets = Object\.freeze\((\{.*?\})\);",
                      (HERE / "runtime/targets.mjs").read_text("utf-8"))
    if (len(names) != 102 or len(rows) != len(names) or not match or json.loads(match[1]) != names
            or any(not row["label"].strip() for row in rows)):
        raise ValueError("Check the model card, language picker and prompt catalog together")


def patch(name, root):
    if root.get("eType") != "PANEL" or name not in {p.name for p in LAYOUTS}:
        raise ValueError("Unexpected stock panel")
    if name == HUD.name:
        identity_patch(name, root)
    elif root.get("name") != "CitadelDB":
        raise ValueError("Unexpected dashboard root")
    prop = ui.property_node
    if any(prop("id", "BTTranslatorBrowser") in ui.children(node) for node in ui.walk(root)):
        raise ValueError("Translator panel already present")
    root["vecChildren"].append({
        "eType": "PANEL", "name": "HTML", "sourceLineColumn": [0, 0],
        "vecChildren": [prop("id", "BTTranslatorBrowser"), prop("hittest", "false"),
                        prop("hittestchildren", "false"), prop("acceptsfocus", "false"),
                        prop("style", "ignore-parent-flow: true; width: 2px; height: 2px; opacity: 0.01;")],
    })


def pack(work, viewer, stock, code):
    def run(*args):
        subprocess.run([viewer, *args, "--quiet"], cwd=work, check=True)

    tree = work / "overlay"
    ref = SCRIPT.as_posix().removesuffix("_c")
    inputs = {}
    for layout in LAYOUTS:
        raw = work / layout.name
        run("-i", stock, "-f", layout.as_posix(), "-o", raw)
        inputs[layout.as_posix()] = info(raw)
        (tree / layout).parent.mkdir(exist_ok=True, parents=True)
        (tree / layout).write_bytes(compile_layout(viewer, raw, patch, script_ref=ref))
    (tree / SCRIPT).parent.mkdir(parents=True)
    (tree / SCRIPT).write_bytes(compile_script(code, script_ref=ref))
    vpk = work / VPK
    run("-i", tree, "--vpk_create", vpk)
    subprocess.run([viewer, "-i", vpk, "--vpk_verify"], cwd=work, check=True)
    check = work / "unpacked"
    run("-i", vpk, "-o", check)
    expected = {p.as_posix(): info(tree / p) for p in (*LAYOUTS, SCRIPT)}
    actual = {p.relative_to(check).as_posix(): info(p) for p in check.rglob("*") if p.is_file()}
    if actual != expected:
        raise ValueError(f"VPK round trip failed for {sorted(actual)}")
    return vpk, inputs, expected


def archive(path, files):
    with ZipFile(path, "x") as output:
        for name, data in sorted(files.items()):
            item = ZipInfo(name, (2026, 12, 17, 0, 0, 0))
            item.create_system = 3
            item.external_attr = 0o100644 << 16
            output.writestr(item, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(path) as packed:
        if packed.namelist() != sorted(files) or packed.testzip() is not None:
            raise ValueError("ZIP integrity or inventory failure")
        for name, data in files.items():
            if packed.getinfo(name).file_size != len(data) or sha(packed.read(name)) != sha(data):
                raise ValueError("ZIP content mismatch")


def stage(args, work, dest):
    validate_targets()
    host = origin(args.origin)
    preview = host == PREVIEW
    tmp = work / "runtime"
    lock = subprocess.check_output(["node", HERE / "runtime/stage.mjs", tmp,
                                    args.packages.resolve(strict=True), args.llama_license.resolve(strict=True)],
                                   text=True).strip()
    if not re.fullmatch("[a-f0-9]{64}", lock) or {p.name for p in tmp.iterdir()} != ASSETS:
        raise ValueError("Unexpected runtime inventory")
    scope = f"build-translator/{lock}/"
    url = host + "/" + scope
    site = dest / "site" / scope
    site.parent.mkdir(parents=True)
    tmp.rename(site)
    if args.verify_live:
        if verify_site(site, host) != url:
            raise ValueError("The remote engine scope differs from the packaged URL")
    else:
        check_stage(site)
    names = build_index(args.stock.resolve(strict=True), args.viewer.resolve(strict=True))
    aliases = load_aliases(names)
    # Keep the stock index immutable. The HUD can remove an alias as well as add one.
    code = source(url, names).encode("utf-8")
    if any(token in code for token in (b"$.Msg(", b"BTMock", b"BTProbe", b"test_dir.vpk",
                                        b"trycloudflare.com", b"file://", b"127.0.0.1", b"localhost")):
        raise ValueError("Review test-only code in HUD")
    subprocess.run(["node", "--check"], input=code, check=True)
    # Run the actual HUD dictionary compiler against this game's fingerprints.
    subprocess.run(["node", "-e", "global.$={GetContextPanel:()=>({})};require('node:vm').runInThisContext("
                    "require('node:fs').readFileSync(0,'utf8'))"], input=code, check=True)
    vpk, inputs, contents = pack(work, args.viewer.resolve(strict=True), args.stock.resolve(strict=True), code)
    name = "build-translator-" + VERSION
    suffix = "-UNCONFIGURED" if preview else "-candidate"
    player = dest / (name + suffix + ".zip")
    runtime = dest / (name + "-runtime.zip")
    readme = player_guide(url, preview=preview, verified=args.verify_live)
    files = {
        VPK: vpk.read_bytes(),
        "build_translator/README.txt": readme.encode("utf-8"),
        "build_translator/licenses/MPL-2.0.txt": (MODULE.parents[1] / "LICENSES/MPL-2.0.txt").read_text("utf-8").encode("utf-8"),
        "build_translator/licenses/runtime.txt": (site / "licenses.txt").read_bytes(),
        "build_translator/source/build_translator.js.txt": code,
    }
    # Only reviewed text sources. Do not recurse through a development directory.
    sources = ["languages.js", "targets.json", "hud/assemble.py", "official_index.py", "dictionary-v1.json",
               *("ui/" + code + ".json" for code in UI_LOCALES),
               *("hud/" + n for n in SCRIPTS), "runtime/stage.mjs", "runtime/worker-fence.js",
               *("runtime/" + n for n in ASSETS if n.endswith((".js", ".mjs")) and
                 n not in {"settings.js", "sha256.js", "wllama.js"})]
    for rel in sources:
        files["build_translator/source/" + rel + ".txt"] = (HERE / rel).read_text("utf-8").encode("utf-8")
    archive(player, files)
    archive(runtime, {scope + n: (site / n).read_bytes() for n in ASSETS})
    manifest = {
        "version": VERSION, "status": "unconfigured-preview" if preview else "local-candidate",
        "published": False, "endpoint": url, "runtimeLock": lock, "httpsVerified": args.verify_live,
        "archives": {p.name: info(p) for p in (player, runtime)}, "playerVpk": info(vpk),
        "stockLayouts": inputs, "vpkContents": contents,
        "officialNames": {kind: sum(bool(entry and entry[0] == kind) for entry in names.values())
                          for kind in ("item", "hero", "ability")},
        "nameAliases": len(aliases),
        "runtimeFiles": {n: info(site / n) for n in sorted(ASSETS)},
        "model": json.loads((site / "settings.js").read_text("utf-8").split(" = ", 1)[1].strip().removesuffix(";"))["file"],
    }
    (dest / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    return player.name


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("stock", "viewer", "packages", "llama-license", "out"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--origin", help="Owned HTTPS origin. Omit only for a nonfunctional packaging preview.")
    parser.add_argument("--verify-live", action="store_true",
                        help="Require matching HTTPS responses for every engine file before packaging.")
    args = parser.parse_args()
    if args.verify_live and not args.origin:
        parser.error("--verify-live requires --origin")
    out = args.out.resolve()
    if out.exists():
        raise FileExistsError(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="bt-build-", dir=out.parent) as directory:
        work = Path(directory)
        dest = work / "package"
        name = stage(args, work, dest)
        dest.rename(out)
    print(out / name)


if __name__ == "__main__":
    main()
