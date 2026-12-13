"""Inventory the installed playable roster and extract its model and card inputs."""

import argparse
import json
from pathlib import Path
import re
import subprocess
import sys

sys.dont_write_bytecode = True
from companions import EXTRA_MODELS


HERO = re.compile(r"^\t(hero_[a-z0-9_]+) = *$", re.MULTILINE)
FIELD = re.compile(r"^\t\t(\w+) = (.+?)\s*$", re.MULTILINE)
CARDS = {"normal": "", "critical": "Critical", "gloat": "Gloat"}
LOCALIZATION = Path("resource/localization/citadel_gc_hero_names/citadel_gc_hero_names_english.txt")


def hero_labels(stock_vpk):
    path = stock_vpk.parent / LOCALIZATION
    if not path.is_file():
        return {}
    text = path.read_text(encoding="utf-8-sig")
    return dict(re.findall(r'^\s*"(hero_[a-z0-9_]+):n"\s+"([^"\r\n]+)"', text, re.MULTILINE))


def released_heroes(data):
    definitions = list(HERO.finditer(data))
    heroes = []
    for index, match in enumerate(definitions):
        end = definitions[index + 1].start() if index + 1 < len(definitions) else len(data)
        fields = dict(FIELD.findall(data[match.end():end]))
        if (fields.get("m_bDisabled") != "false"
                or fields.get("m_eHeroDevelopmentState") != '"EHeroDevState_Release"'):
            continue
        model, = re.findall(r'resource_name:"(.*\.vmdl)"', fields["m_strModelName"])
        cards = {}
        for state, suffix in CARDS.items():
            icon, = re.findall(r'\{images\}/(.*)\.psd"', fields["m_strIconHeroCard" + suffix])
            cards[state] = f"panorama/images/{icon}_psd.vtex_c"
        heroes.append({"hero": match[1], "id": int(fields["m_HeroID"]), "model": model + "_c", "cards": cards})
    if not heroes or len(heroes) != len({hero["id"] for hero in heroes}):
        raise ValueError("The local released roster is empty or repeats a hero ID")
    return sorted(heroes, key=lambda hero: hero["id"])


def extract(viewer, stock, files, output, decompile=False):
    args = [str(viewer), "-i", str(stock), "-f", ",".join(sorted(set(files))), "-o", str(output), "--quiet"]
    if decompile:
        args.append("--vpk_decompile")
    subprocess.run(args, check=True)
    absent = [path for path in files if not (output / path).is_file()]
    if absent and not decompile:
        raise ValueError(f"Missing installed resources: {', '.join(absent)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("viewer", "stock-vpk", "output"):
        parser.add_argument("--" + name, required=True, type=Path)
    args = parser.parse_args()
    data = subprocess.check_output(
        [args.viewer, "-i", args.stock_vpk, "-f", "scripts/heroes.vdata_c", "--block", "DATA"],
        encoding="utf-8",
    )
    heroes = released_heroes(data)
    labels = hero_labels(args.stock_vpk)
    for hero in heroes:
        if hero["hero"] in labels:
            hero["label"] = labels[hero["hero"]]
    images = sorted({value for hero in heroes for value in hero["cards"].values()})
    images.append("panorama/images/hero_badges/hero_image_mask_psd.vtex_c")
    inputs = images + [hero["model"] for hero in heroes]
    inputs.extend(model for hero in heroes for model in EXTRA_MODELS.get(hero["hero"], ()))
    stock = args.output / "stock"
    stock.mkdir(parents=True, exist_ok=True)
    (args.output / "inventory.json").write_text(json.dumps(heroes, indent=2) + "\n", encoding="utf-8")
    print(f"Found {len(heroes)} released heroes", flush=True)
    extract(args.viewer, args.stock_vpk, inputs, stock)
    extract(args.viewer, args.stock_vpk, images, stock, decompile=True)
    for image in images:
        if not (stock / image).with_suffix(".png").is_file():
            raise ValueError(f"No decoded PNG for {image}")


if __name__ == "__main__":
    main()
