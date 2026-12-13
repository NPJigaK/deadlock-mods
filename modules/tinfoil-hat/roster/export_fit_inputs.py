"""Export bind-pose model geometry for the local roster fitting pass."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import struct
import subprocess
from tempfile import TemporaryDirectory


# These sculpts identify the stock cap or horns by their material name.
MATERIAL_REFERENCES = {"hero_atlas", "hero_doorman", "hero_punkgoat"}


def has_materials(path):
    with path.open("rb") as stream:
        header = stream.read(20)
        if len(header) != 20 or header[:4] != b"glTF" or header[16:] != b"JSON":
            return False
        size, = struct.unpack_from("<I", header, 12)
        return bool(json.loads(stream.read(size)).get("materials"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("viewer", "stock-vpk", "inventory", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)

    def export(entry):
        hero = entry["hero"]
        destination = args.output / (hero + ".glb")
        needs_materials = hero in MATERIAL_REFERENCES
        if destination.is_file() and (not needs_materials or has_materials(destination)):
            return
        with TemporaryDirectory(prefix="export-", dir=args.output) as folder:
            staged = Path(folder) / destination.name
            options = ["--gltf_export_materials"] if needs_materials else []
            result = subprocess.run(
                [args.viewer, "-i", args.stock_vpk, "-f", entry["model"], "-o", staged,
                 "--gltf_export_format", "glb", "--quiet", *options],
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
            )
            if (result.returncode or not staged.is_file()
                    or (needs_materials and not has_materials(staged))):
                raise ValueError(f"{hero} export failed\n{result.stdout}")
            staged.replace(destination)
        print(f"{hero}  {destination.stat().st_size} bytes", flush=True)

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(export, json.loads(args.inventory.read_text(encoding="utf-8"))))


if __name__ == "__main__":
    main()
