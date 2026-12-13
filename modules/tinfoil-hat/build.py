"""Build the shared foil cap or a verified roster from an installed Deadlock VPK."""

import argparse
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import mkdtemp


MODULE = Path(__file__).resolve().parent
LOCAL = MODULE / ".local"
ARMOR = "models/heroes_staging/viper/materials/viper_armor.vmat_c"
REM = "models/heroes_wip/familiar/familiar_wip.vmdl_c"


def run(*command):
    subprocess.run(command, cwd=MODULE, check=True)


def script(path, *args, python="3.12"):
    run("uv", "run", "--python", python, path, *args)


def build_models(root, viewer, stock_vpk, npm):
    stock, inventory = root / "stock", root / "inventory.json"
    geometry, fits, models = root / "geometry", root / "fits", root / "compiled"
    tools = root / "tooling"
    tools.mkdir()
    decoder = tools / "node_modules/meshoptimizer/meshopt_decoder.mjs"
    run(npm, "install", "--prefix", tools, "--ignore-scripts", "--no-audit", "--no-fund",
        "meshoptimizer@1.3.0")
    script("roster/stock.py", "--viewer", viewer, "--stock-vpk", stock_vpk, "--output", root, python="3.14")
    script("roster/export_fit_inputs.py", "--viewer", viewer, "--stock-vpk", stock_vpk,
           "--inventory", inventory, "--output", geometry, python="3.14")

    # The package tool takes its shared resources from a VPK. Only the six
    # material files are needed here. The roster step builds Vyper once.
    material = root / "material"
    run(viewer, "-i", stock_vpk, "-f", ARMOR, "-o", stock, "--quiet")
    script("vyper/compiled_material.py", "--template", stock / ARMOR,
           "--source-material", LOCAL / "vyper/material_content/materials/devkey_tinfoil_hat/foil.vmat",
           "--output-root", material, python="3.14")
    run(viewer, "-i", material, "--vpk_create", root / "foil-materials.vpk", "--quiet")

    script("roster/fit_caps.py", "--inventory", inventory, "--geometry", geometry,
           "--placements", "roster/cap_placements.json", "--output", fits)
    for folder, hero in (("vyper", "viper"), ("doorman", "doorman"), ("abrams", "atlas"),
                         ("billy", "punkgoat"), ("rat_king", "ratking")):
        script(folder + "/fit.py", geometry / f"hero_{hero}.glb", "--no-preview")
    script("mo_krill/fit.py", geometry / "hero_krill.glb", "--no-preview", "--replace-mo-hat")
    script("roster/seven_celeste.py")
    rem = root / "rem" / REM
    script("rem/compiled_model.py", "--stock-model", stock / REM, "--decoder", decoder,
           "--output", rem, python="3.14")
    script("roster/compile_models.py", "--inventory", inventory, "--stock", stock, "--fits", fits,
           "--output", models, "--signature-fits", LOCAL, "--rem-model", rem,
           "--meshopt-decoder", decoder, python="3.14")
    script("roster/check_companions.py", "--inventory", inventory, "--models", models, python="3.14")
    run(viewer, "-i", models, "--recursive", "-e", "vmdl_c", "--test", "--test_gltf", "--threads", "4")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--viewer", type=Path, help="Source 2 Viewer CLI executable")
    parser.add_argument("--stock-vpk", type=Path, help="Installed game/citadel/pak01_dir.vpk")
    parser.add_argument("--art", type=Path, help="Optional flat directory of painted RGBA portraits")
    args = parser.parse_args()
    if bool(args.viewer) != bool(args.stock_vpk) or (args.art and not args.viewer):
        parser.error("A roster build needs both --viewer and --stock-vpk")
    npm = "npm.cmd" if os.name == "nt" else "npm"
    required = ["uv"]
    if args.viewer:
        args.viewer, args.stock_vpk = args.viewer.resolve(), args.stock_vpk.resolve()
        for path in (args.viewer, args.stock_vpk):
            if not path.is_file():
                parser.error(f"File not found: {path}")
        required.extend(["node", npm])
    if args.art:
        args.art = args.art.resolve()
        if not args.art.is_dir():
            parser.error(f"Artwork directory not found: {args.art}")
        required.append("ffmpeg")
    for tool in required:
        if not shutil.which(tool):
            parser.error(f"Missing program on PATH: {tool}")

    try:
        script("prototype/build.py", "--single")
        script("vyper/build_material.py")
        if not args.viewer:
            print("Built the shared cap and foil material under .local/")
            return
        runs = LOCAL / "roster/steam-build-27334807"
        runs.mkdir(parents=True, exist_ok=True)
        root = Path(mkdtemp(prefix="run-", dir=runs))
        print(f"Roster build: {root}", flush=True)
        build_models(root, args.viewer, args.stock_vpk, shutil.which(npm))
        cards = root / "cards"
        if args.art:
            run("node", "roster/painted_portraits.mjs", "--inventory-root", root,
                "--art", args.art, "--output", cards)
        else:
            script("roster/portraits.py", "--inventory-root", root, "--output", cards)
        script("roster/package.py", "--viewer", args.viewer, "--inventory-root", root,
               "--models", root / "compiled", "--vyper-vpk", root / "foil-materials.vpk",
               "--cards", cards, "--output", root / "packages")
    except (OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Build stopped. {error}\n")


if __name__ == "__main__":
    main()
