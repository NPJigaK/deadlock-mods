"""Package the native Doom port and all player-side assets into one DMM VPK."""

import argparse
import hashlib
import json
from pathlib import Path
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile

import build
from distribution import doom_audio, title_art


HIDEOUT_HUD = "panorama/layout/hud_hideout.vxml_c"
HIDEOUT_KEYS = "panorama/scripts/doom_projector/hideout_keys.vjs_c"


def hud_resources(reader, layout, native, game_root):
    stock = reader.read_stock_resource(game_root, HIDEOUT_HUD).data
    root, _ = layout._decode_bytes(layout._resource_block(stock, b"LaCo"))
    build.add_scripts(layout, root, (HIDEOUT_KEYS,))
    controller = (build.ROOT / "panorama" / "hideout_keys.js").read_bytes()
    return [
        (HIDEOUT_HUD, layout._build_authentic_layout_resource(root, stock)),
        (HIDEOUT_KEYS, native.build_resource(controller, ".js")),
    ]


def engine_resources(engine_dir, native):
    manifest = json.loads((engine_dir / "manifest.json").read_text(encoding="utf-8"))
    paths = []
    resources = []
    for name in manifest["scripts"]:
        path = Path(name)
        if path.name != name or path.suffix != ".js":
            raise ValueError(f"invalid engine script in manifest: {name}")
        target = f"panorama/scripts/doom_projector/engine/{path.stem}.vjs_c"
        script = (engine_dir / name).read_bytes()
        compiled = native.build_resource(script, ".js")
        native._validate_resource(compiled, ".js", script)
        paths.append(target)
        resources.append((target, compiled))
    for name in [manifest["correspondingSource"], *manifest["licenses"]]:
        if Path(name).name != name:
            raise ValueError(f"invalid attribution path: {name}")
        resources.append((f"doom_projector/source/{name.lower()}", (engine_dir / name).read_bytes()))
    return paths, resources, manifest


def package(args):
    output = build.check_output(args.output_dir, args.game_root)
    reader, layout, native = build.source2._helpers()
    stock = reader.read_stock_resource(args.game_root, build.STOCK_LAYOUT)
    paths, resources, manifest = engine_resources(args.engine_dir, native)
    wad_path = build.ROOT / "web" / "assets" / "doom" / "freedoom1.wad"
    with wad_path.open("rb") as wad:
        if hashlib.file_digest(wad, "sha256").hexdigest() != manifest["wadSha256"]:
            raise ValueError("sound assets must use the same IWAD as the embedded engine")
    resources.extend(doom_audio.build_audio_resources(args.game_root, wad_path, args.music_dir).items())
    resources.extend(title_art.build_title_resources(wad_path).items())
    controller = (build.ROOT / "panorama" / "embedded_projector.js").read_bytes()
    resources.append((build.SCRIPT, native.build_resource(controller, ".js")))
    resources.extend(hud_resources(reader, layout, native, args.game_root))
    scripts = [*paths, build.SCRIPT]
    if args.map_archive:
        surface, _ = build.compiled_layout(layout, stock.data, "screen", embedded=True, scripts=scripts)
        resources.append((build.SCREEN_LAYOUT, surface))
    else:
        from distribution import rank_surface
        resources.extend(rank_surface.build_resources(
            args.game_root, scripts=scripts, surface="embedded", playback_material=args.playback_material,
        ).items())
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="doom-package-", dir=output.parent) as temporary:
        staging = Path(temporary) / "package"
        staging.mkdir()
        archive = staging / build.ARCHIVE
        expected = {name for name, _ in resources}
        if args.map_archive:
            build.stream_map_package(archive, args.map_archive, resources)
            expected.add(build.MAP_RESOURCE)
        else:
            contents = Path(temporary) / "resources"
            for name, data in resources:
                target = contents / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data)
            packer = build.source2._pack_helper()
            vpk = packer.build_vpk(contents)
            if packer.verify_vpk(vpk) != len(expected):
                raise ValueError("VPK payload verification failed")
            archive.write_bytes(vpk)
        index = build.source2._scan_vpk_targets(archive, {name.casefold() for name in expected})
        if index["entry_count"] != len(expected) or len(index["target_collisions"]) != len(expected):
            raise ValueError("the packaged VPK index differs from the requested resources")
        # DMM imports one ordinary VPK from a mod archive. Keep corresponding
        # source and credits inside that VPK so they travel with every copy.
        with ZipFile(staging / "doom-projector.zip", "x", ZIP_DEFLATED, compresslevel=1) as bundle:
            bundle.write(archive, build.ARCHIVE)
        receipt = {
            "client": build.checked_client(stock.vpk_path.parent),
            "engine": manifest["doomgenericCommit"],
            "iwad_sha256": manifest["wadSha256"],
            "vpk_sha256": index["sha256"],
            "vpk_bytes": archive.stat().st_size,
            "entries": index["entry_count"],
            "surface": "nested-hideout-map" if args.map_archive else "rank-model-projection-quad",
            "playback_material": None if args.map_archive else args.playback_material,
        }
        (staging / "build.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
        staging.rename(output)
    return output / "doom-projector.zip"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--game-root", type=Path, default=build.source2.DEFAULT_GAME_ROOT)
    parser.add_argument("--engine-dir", type=Path, default=build.ROOT / "embedded" / "out")
    parser.add_argument("--music-dir", type=Path, default=build.ROOT / "out" / "music")
    parser.add_argument("--map-archive", type=Path, help="development variant using the complete locally generated Hideout map")
    parser.add_argument("--playback-material", choices=("stock", "unlit"), default="unlit")
    parser.add_argument("--output-dir", type=Path, required=True)
    try:
        print(package(parser.parse_args()))
    except (OSError, ValueError, RuntimeError) as error:
        parser.exit(1, f"{error}\n")
