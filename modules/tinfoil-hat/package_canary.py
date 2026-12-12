# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow>=12"]
# ///
"""Build the individual and combined Tinfoil Hat model-and-portrait VPKs."""

import argparse
import hashlib
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from PIL import Image

sys.dont_write_bytecode = True
from portraits.compile_texture import compile_texture


PORTRAITS = Path("panorama/images/heroes")
MATERIAL = Path("materials/devkey_tinfoil_hat")
VYPER = Path("models/heroes_staging/viper/viper.vmdl_c")
MO_KRILL = Path("models/heroes_staging/digger/digger.vmdl_c")
REM = Path("models/heroes_wip/familiar/familiar_wip.vmdl_c")
SUFFIXES = ("", "_critical", "_gloat")


def build_cards(stock, art, prefix, overlay):
    destination = overlay / PORTRAITS
    destination.mkdir(parents=True)
    for suffix in SUFFIXES:
        stem = f"{prefix}_card{suffix}_psd"
        template = (stock / PORTRAITS / (stem + ".vtex_c")).read_bytes()
        with Image.open(art / (stem + ".png"), formats=["PNG"]) as image:
            payload = compile_texture(template, image)
        with (destination / (stem + ".vtex_c")).open("xb") as stream:
            stream.write(payload)


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").digest()


def add_to_pack(source, pack):
    for entry in source.rglob("*"):
        if not entry.is_file():
            continue
        relative = entry.relative_to(source)
        target = pack / relative
        if target.exists():
            if target.stat().st_size != entry.stat().st_size or digest(target) != digest(entry):
                raise ValueError(f"The hero packages disagree on {relative.as_posix()}")
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(entry, target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("viewer", "vyper-vpk", "mo-krill-model", "stock-portraits", "cards", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--rem-model", type=Path, help="Include Rem's compiled nightcap model and cards")
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Output must be a new directory")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="tinfoil-hero-compare-", dir=args.output.parent) as temporary:
        scratch = Path(temporary)
        vyper = scratch / "vyper"
        pack = scratch / "pack"
        release = scratch / "packages"
        release.mkdir()
        subprocess.run([args.viewer, "-i", args.vyper_vpk, "--vpk_verify"], check=True)
        subprocess.run([args.viewer, "-i", args.vyper_vpk, "-o", vyper, "--quiet"], check=True)
        if not (vyper / VYPER).is_file() or not (vyper / MATERIAL / "foil.vmat_c").is_file():
            raise ValueError("Expected the tested Vyper foil finish VPK")

        overrides = [("mo-krill", "mo-and-krill", "digger", MO_KRILL, args.mo_krill_model)]
        if args.rem_model:
            overrides.append(("rem", "rem", "familiar", REM, args.rem_model))

        versions = [(vyper, "tinfoil-hat-vyper-model-and-hud.vpk")]
        build_cards(args.stock_portraits, args.cards / "vyper", "kali", vyper)
        add_to_pack(vyper, pack)
        for art, name, prefix, model, source in overrides:
            overlay = scratch / art
            (overlay / model).parent.mkdir(parents=True)
            shutil.copyfile(source, overlay / model)
            shutil.copytree(vyper / MATERIAL, overlay / MATERIAL)
            build_cards(args.stock_portraits, args.cards / art, prefix, overlay)
            add_to_pack(overlay, pack)
            versions.append((overlay, f"tinfoil-hat-{name}-model-and-hud.vpk"))

        combined = "tinfoil-hat-vyper-mo-and-krill"
        if args.rem_model:
            combined += "-rem"
        versions.append((pack, combined + ".vpk"))

        packages = []
        for source, name in versions:
            package = release / name
            subprocess.run([args.viewer, "-i", source, "--vpk_create", package, "--quiet"], check=True)
            subprocess.run([args.viewer, "-i", package, "--vpk_verify"], check=True)
            packages.append((package.name, package.stat().st_size, digest(package).hex()))

        release.rename(args.output.resolve())
        for name, size, sha256 in packages:
            print(f"{name}  {size} bytes  {sha256}")


if __name__ == "__main__":
    main()
