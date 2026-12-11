"""Build the offline DoomGeneric engine and embeddable JavaScript assets."""

from __future__ import annotations

import argparse
from base64 import b64encode
from ctypes import CDLL, c_char_p, c_int, create_string_buffer
from ctypes.util import find_library
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import shutil
import subprocess
import tarfile


ROOT = Path(__file__).resolve().parent
DOOMGENERIC_REV = "e257a09527062bfb986b6e5e0780839b6cbd5b71"
WAD_DIR = ROOT.parent / "web" / "assets" / "doom"
WAD_SHA256 = "7323bcc168c5a45ff10749b339960e98314740a734c30d4b9f3337001f9e703d"
EXPORTS = (
    "_initialize", "doom_wad_alloc", "doom_create", "doom_tick",
    "doom_key", "doom_frame", "doom_packed_frame", "doom_ammo",
    "doom_read_sound", "doom_music_state",
)
WRAPS = (
    "M_FileExists", "system",
    "I_GetSfxLumpNum", "I_StartSound", "I_SoundIsPlaying", "I_StopSound",
    "I_RegisterSong", "I_PlaySong", "I_StopSong",
)
BLOCK_BYTES = 512 * 1024


def check_source(source):
    revision_file = source / ".source-revision"
    if revision_file.is_file():
        revision = revision_file.read_text(encoding="ascii").strip()
    else:
        revision = subprocess.check_output(["git", "-C", source, "rev-parse", "HEAD"], text=True).strip()
        subprocess.run([
            "git", "-C", source, "diff", "--ignore-cr-at-eol", "--exit-code",
            "HEAD", "--", "doomgeneric", "LICENSE", "README.md",
        ], stdout=subprocess.DEVNULL, check=True)
    if revision != DOOMGENERIC_REV:
        raise SystemExit(f"Check out DoomGeneric {DOOMGENERIC_REV}")


def compile_wasm(source, sdk, work):
    source = source.resolve()
    check_source(source)
    engine = source / "doomgeneric"
    makefile = (engine / "Makefile").read_text(encoding="utf-8")
    match = re.search(r"^SRC_DOOM = (.+)$", makefile, re.MULTILINE)
    sources = [engine / (name[:-2] + ".c") for name in match[1].split()
               if name not in {"doomgeneric_xlib.o", "w_file_stdc.o"}]
    wasm = work / "doom.wasm"
    subprocess.run([
        sdk / "bin/clang",
        "-Os", "-std=gnu11", "-Wno-pointer-sign", "-Wno-unused-result",
        f"-ffile-prefix-map={source}=doomgeneric", f"-ffile-prefix-map={ROOT}=.",
        "-DNORMALUNIX", "-D_DEFAULT_SOURCE", "-DCMAP256",
        "-DDOOMGENERIC_RESX=320", "-DDOOMGENERIC_RESY=200",
        "-fwrapv", "-fno-strict-aliasing", "-mexec-model=reactor",
        "-D_WASI_EMULATED_SIGNAL", "-I", engine,
        *sources, ROOT / "port.c", ROOT / "sound.c", "-lm", "-lwasi-emulated-signal",
        *(f"-Wl,--wrap={name}" for name in WRAPS), "-Wl,--stack-first", "-Wl,-z,stack-size=1048576",
        "-Wl,--initial-memory=67108864", "-Wl,--max-memory=67108864",
        "-Wl,--strip-all", *(f"-Wl,--export={name}" for name in EXPORTS),
        "-o", wasm
    ], check=True)
    return wasm


def translated_engine(wasm, binaryen, work):
    optimized = work / "doom-legal.wasm"
    subprocess.run([
        binaryen / "bin/wasm-opt", wasm, "-Oz",
        "--enable-bulk-memory", "--enable-bulk-memory-opt",
        "--enable-sign-ext", "--enable-nontrapping-float-to-int",
        "--llvm-memory-copy-fill-lowering", "--llvm-nontrapping-fptoint-lowering",
        "--signext-lowering", "--legalize-js-interface", "-o", optimized,
    ], check=True)
    js = work / "wasm2js.mjs"
    subprocess.run([binaryen / "bin/wasm2js", optimized, "--all-features", "-Oz", "-o", js], check=True)
    return js


def pack_lz4(blocks):
    lz4 = CDLL(find_library("lz4") or "liblz4.so.1")
    lz4.LZ4_compressBound.argtypes = [c_int]
    lz4.LZ4_compress_default.argtypes = [c_char_p, c_char_p, c_int, c_int]
    for raw in blocks:
        dest = create_string_buffer(lz4.LZ4_compressBound(len(raw)))
        size = lz4.LZ4_compress_default(raw, dest, len(raw), len(dest))
        if not size:
            raise RuntimeError("LZ4 compression failed")
        yield len(raw), b64encode(dest.raw[:size]).decode("ascii")


def wasm2js_wrapper(js):
    # Strip module syntax from Binaryen's generated ES module. The translation
    # is otherwise copied as-is and receives its imports from a Panorama closure.
    text = js.read_text(encoding="utf-8")
    pattern = r"^import \* as (\w+) from ['\"]([^'\"]+)['\"];?\n"
    imports = []
    def bind_import(match):
        local, name = match.groups()
        imports.append(f"var {local} = imports[{json.dumps(name)}];")
        return ""
    text = re.sub(pattern, bind_import, text, flags=re.MULTILINE)
    # Convert each direct alias to an entry returned by the engine factory.
    exports = []
    def bind_export(match):
        public, local = match.groups()
        exports.append(f"{json.dumps(public)}: {local}")
        return ""
    text = re.sub(r"^export var (\w+) = (.+);\n", bind_export, text, flags=re.MULTILINE)
    if re.search(r"^(import|export)\b", text, re.MULTILINE) or len(exports) < len(EXPORTS):
        raise RuntimeError("Unrecognized wasm2js module format")
    return "\n".join([
        "$.DeadlockDoomEngineAssets = { blocks: [] };",
        "$.DeadlockDoomEngineAssets.instantiate = function (imports) {",
        *imports, text, f"return {{ {', '.join(exports)} }};", "};", "",
    ])


def source_archive(source, output):
    port_files = [
        ROOT / name for name in (
            "README.md", "build.py", "fetch_freedoom.py", "port.c", "sound.c", "host.js", "smoke.mjs",
        )
    ]
    port_files.extend(sorted((ROOT / "licenses").glob("*.txt")))

    def add_bytes(out, name, data):
        entry = tarfile.TarInfo(str(name))
        entry.size = len(data)
        out.addfile(entry, io.BytesIO(data))

    with output.open("wb") as f, gzip.GzipFile(filename="", fileobj=f, mode="wb", mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode="w") as out:
            add_bytes(out, "doomgeneric/.source-revision", (DOOMGENERIC_REV + "\n").encode("ascii"))
            if (source / ".source-revision").is_file():
                source_files = [source / "LICENSE", source / "README.md"]
                source_files.extend(sorted(p for p in (source / "doomgeneric").rglob("*") if p.is_file()))
                for path in source_files:
                    add_bytes(out, Path("doomgeneric") / path.relative_to(source), path.read_bytes())
            else:
                upstream = subprocess.check_output([
                    "git", "-C", source, "archive", "--format=tar", DOOMGENERIC_REV,
                    "LICENSE", "README.md", "doomgeneric",
                ])
                with tarfile.open(fileobj=io.BytesIO(upstream)) as repo:
                    for member in repo:
                        if member.isfile():
                            with repo.extractfile(member) as handle:
                                add_bytes(out, Path("doomgeneric") / member.name, handle.read())
            for path in port_files:
                add_bytes(out, path.relative_to(ROOT), path.read_bytes())


def package(args, js):
    wad = args.wad_dir / "freedoom1.wad"
    with wad.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != WAD_SHA256:
            raise SystemExit("Freedoom IWAD checksum mismatch")
    (args.output / "core.js").write_text(wasm2js_wrapper(js), encoding="utf-8")
    scripts = ["core.js"]
    with wad.open("rb") as f:
        for i, (raw_size, encoded) in enumerate(pack_lz4(iter(lambda: f.read(BLOCK_BYTES), b""))):
            name = f"wad-{i:03}.js"
            (args.output / name).write_text(
                f'$.DeadlockDoomEngineAssets.blocks.push([{raw_size},"{encoded}"]);\n',
                encoding="ascii",
            )
            scripts.append(name)
    shutil.copyfile(ROOT / "host.js", args.output / "host.js")
    scripts.append("host.js")
    source_archive(args.source, args.output / "engine-source.tar.gz")
    license_files = {
        "doomgeneric-GPL-2.txt": args.source / "LICENSE",
        "FREEDOOM-COPYING.txt": args.wad_dir / "FREEDOOM-COPYING.txt",
        "FREEDOOM-CREDITS.txt": args.wad_dir / "FREEDOOM-CREDITS.txt",
    }
    license_files.update({p.name: p for p in sorted((ROOT / "licenses").glob("*.txt"))})
    for name, path in license_files.items():
        shutil.copyfile(path, args.output / name)
    manifest = {
        "scripts": scripts,
        "doomgenericCommit": DOOMGENERIC_REV,
        "wadSha256": WAD_SHA256,
        "wadBytes": wad.stat().st_size,
        "correspondingSource": "engine-source.tar.gz",
        "licenses": list(license_files),
    }
    (args.output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT / ".build/doomgeneric")
    parser.add_argument("--sdk", type=Path, required=True)
    parser.add_argument("--binaryen", type=Path, required=True)
    parser.add_argument("--wad-dir", type=Path, default=WAD_DIR, help="Directory containing freedoom1.wad and its notices.")
    parser.add_argument("--output", type=Path, default=ROOT / "out")
    args = parser.parse_args()
    work = ROOT / ".build"
    work.mkdir(exist_ok=True)
    wasm = compile_wasm(args.source, args.sdk, work)
    js = translated_engine(wasm, args.binaryen, work)
    args.output.mkdir(parents=True, exist_ok=True)
    package(args, js)


if __name__ == "__main__":
    main()
