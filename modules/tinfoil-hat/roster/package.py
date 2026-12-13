# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow>=12"]
# ///
"""Build verified Tinfoil Hat VPKs from staged roster models and portraits."""

import argparse
from collections import Counter
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
import unicodedata
import zlib

from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "portraits"))
from compile_texture import compile_texture
from companions import EXTRA_MODELS


ROSTER_SIZE = 44
CARD_STATES = ("normal", "critical", "gloat")
MATERIAL_DIR = "materials/devkey_tinfoil_hat/"
REQUIRED_MATERIALS = {MATERIAL_DIR + name for name in (
    "foil.vmat_c", "foil_color.vtex_c", "foil_normal_roughness.vtex_c",
    "foil_outline.vtex_c", "foil_shadow.vtex_c", "foil_white.vtex_c",
)}
RESOURCE_PATH = r"(?:[a-z0-9_-]+/)*[a-z0-9_-]+"
LIST_ENTRY = re.compile(r"(\S+) CRC:([0-9a-fA-F]+) size:(\d+)")


@dataclass(frozen=True)
class HeroOverrides:
    model: str
    companion_models: tuple[str, ...]
    cards: tuple[str, ...]
    filename_slug: str


def validate_resource(path, prefix, extension):
    if (not isinstance(path, str) or not path.startswith(prefix)
            or not re.fullmatch(RESOURCE_PATH + re.escape(extension), path)):
        raise ValueError(f"Invalid {extension} resource path {path!r}")


def label_slug(label):
    if not isinstance(label, str):
        return ""
    ascii_label = unicodedata.normalize("NFKD", label).encode("ascii", "ignore").decode("ascii")
    return "-".join(re.findall(r"[a-z0-9]+", ascii_label.lower().replace("&", " and ")))


def load_inventory(path):
    rows = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(rows, list) or not rows:
        raise ValueError("Inventory must be a non-empty list of heroes")
    heroes = {}
    ids = set()
    resource_owners = {}
    labels = {}
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Expected a hero object in the inventory")
        hero, hero_id = row.get("hero"), row.get("id")
        if (not isinstance(hero, str) or not re.fullmatch(r"hero_[a-z0-9]+(?:_[a-z0-9]+)*", hero)
                or type(hero_id) is not int or hero_id < 1):
            raise ValueError(f"Invalid inventory hero or ID {hero!r}, {hero_id!r}")
        if hero in heroes or hero_id in ids:
            raise ValueError(f"Inventory repeats hero or ID {hero}, {hero_id}")

        model, cards = row.get("model"), row.get("cards")
        companions = EXTRA_MODELS.get(hero, ())
        for resource in (model, *companions):
            validate_resource(resource, "models/", ".vmdl_c")
        if not isinstance(cards, dict) or cards.keys() != set(CARD_STATES):
            raise ValueError(f"Expected normal, critical, and gloat cards for {hero}")
        card_paths = tuple(cards[state] for state in CARD_STATES)
        for card in card_paths:
            validate_resource(card, "panorama/images/", ".vtex_c")
        for resource in (model, *companions, *card_paths):
            if resource in resource_owners:
                raise ValueError(f"Repeated override {resource} for {resource_owners[resource]} and {hero}")
            resource_owners[resource] = hero
        heroes[hero] = (model, companions, card_paths)
        ids.add(hero_id)
        labels[hero] = label_slug(row.get("label"))

    # Resolve names against the whole inventory so partial build names stay stable.
    fallback_owners = {hero.removeprefix("hero_").replace("_", "-"): hero for hero in heroes}
    counts = Counter(labels.values())
    overrides = {}
    for fallback, hero in fallback_owners.items():
        model, companions, cards = heroes[hero]
        slug = labels[hero]
        if not slug or counts[slug] > 1 or fallback_owners.get(slug, hero) != hero:
            slug = fallback
        overrides[hero] = HeroOverrides(model, companions, cards, slug)
    return overrides


def check_inputs(heroes, stock, models, cards, viewer, vyper_vpk):
    check_model_report(models / "models.json", heroes)
    files = [viewer, vyper_vpk]
    for overrides in heroes.values():
        for model in (overrides.model, *overrides.companion_models):
            files.extend((stock / model, models / model))
        for card in overrides.cards:
            files.extend((stock / card, (cards / card).with_suffix(".png")))
    missing = [path for path in files if not path.is_file() or not path.stat().st_size]
    if missing:
        details = "\n".join(f"  {path}" for path in missing[:12])
        if len(missing) > 12:
            details += f"\n  ({len(missing) - 12} more)"
        raise ValueError(f"Missing or empty input files ({len(missing)})\n{details}")


def check_model_report(path, heroes):
    if not path.exists() and not path.is_symlink():
        return
    report = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(report, dict):
        raise ValueError(f"Expected a report keyed by hero in {path}")
    for hero in heroes:
        result = report.get(hero)
        if not isinstance(result, dict) or not result:
            raise ValueError(f"No build result for {hero} in {path}")
        if "error" in result:
            raise ValueError(f"Model compilation failed for {hero} in {path}: {result['error']}")


def run_viewer(viewer, *options):
    return subprocess.check_output(
        [viewer, *options], encoding="utf-8", stderr=subprocess.STDOUT,
    )


def archive_entries(viewer, archive, *filters):
    entries = {}
    listing = run_viewer(viewer, "-i", archive, "--vpk_list", *filters)
    for line in listing.splitlines():
        entry = LIST_ENTRY.fullmatch(line.strip())
        if not entry:
            raise ValueError(f"Unexpected VPK listing for {archive.name}: {line!r}")
        path, crc, size = entry.groups()
        if path in entries:
            raise ValueError(f"VPK {archive.name} repeats {path}")
        entries[path] = (int(crc, 16), int(size))
    return entries


def verify_entries(label, actual, expected):
    missing = expected.keys() - actual.keys()
    extra = actual.keys() - expected.keys()
    different = {path for path in actual.keys() & expected.keys() if actual[path] != expected[path]}
    if missing or extra or different:
        raise ValueError(
            f"Resource mismatch in {label}\n  Missing: {sorted(missing)}\n"
            f"  Extra: {sorted(extra)}\n  Size or CRC differs: {sorted(different)}"
        )


def file_entry(path):
    crc = size = 0
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            size += len(chunk)
            crc = zlib.crc32(chunk, crc)
    return crc, size


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def extract_material(viewer, source, overlay):
    run_viewer(viewer, "-i", source, "--vpk_verify")
    filters = ("-f", MATERIAL_DIR)
    expected = archive_entries(viewer, source, *filters)
    missing = REQUIRED_MATERIALS - expected.keys()
    if missing:
        raise ValueError(f"{source.name} lacks foil resources: {sorted(missing)}")
    for resource in expected:
        if not resource.startswith(MATERIAL_DIR) or not re.fullmatch(RESOURCE_PATH + r"\.(?:vmat_c|vtex_c)", resource):
            raise ValueError(f"Unexpected foil resource {resource!r} in {source.name}")

    run_viewer(viewer, "-i", source, *filters, "-o", overlay, "--quiet")
    actual = {path.relative_to(overlay).as_posix(): file_entry(path)
              for path in overlay.rglob("*") if path.is_file()}
    verify_entries(source.name, actual, expected)
    return actual


def stage_hero(overrides, stock, models, cards, overlay):
    entries = {}
    for resource in (overrides.model, *overrides.companion_models):
        model = models / resource
        stock_model = stock / resource
        if model.stat().st_size == stock_model.stat().st_size and digest(model) == digest(stock_model):
            raise ValueError(f"Staged model is byte-identical to stock: {resource}")
        target = overlay / resource
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(model, target)
        entries[resource] = file_entry(target)

    for card in overrides.cards:
        png = (cards / card).with_suffix(".png")
        template = (stock / card).read_bytes()
        try:
            with Image.open(png, formats=["PNG"]) as art:
                payload = compile_texture(template, art)
        except (OSError, ValueError, struct.error) as error:
            raise ValueError(f"Cannot compile {card} from {png}: {error}") from error
        target = overlay / card
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(payload)
        entries[card] = (zlib.crc32(payload), len(payload))
    return entries


def pack(viewer, overlay, archive, entries, filtered):
    filters = ("-f", ",".join(sorted(entries))) if filtered else ()
    run_viewer(viewer, "-i", overlay, "--vpk_create", archive, "--quiet", *filters)
    run_viewer(viewer, "-i", archive, "--vpk_verify")
    verify_entries(archive.name, archive_entries(viewer, archive), entries)
    print(f"{archive.name}  {len(entries)} resources  {archive.stat().st_size} bytes  {digest(archive)}", flush=True)


def build(args, heroes, stock, cards):
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="tinfoil-roster-", dir=args.output.parent) as temporary:
        scratch = Path(temporary)
        overlay, release = scratch / "overlay", scratch / "packages"
        release.mkdir()
        shared = extract_material(args.viewer, args.vyper_vpk, overlay)
        combined = shared.copy()
        prefix = "tinfoil-hat-partial-" if args.hero else "tinfoil-hat-"
        for overrides in heroes.values():
            resources = stage_hero(overrides, stock, args.models, cards, overlay)
            combined.update(resources)
            archive = release / f"{prefix}{overrides.filename_slug}-model-and-hud.vpk"
            pack(args.viewer, overlay, archive, shared | resources, filtered=True)

        name = f"partial-{len(heroes)}-heroes" if args.hero else "all-supported-heroes"
        pack(args.viewer, overlay, release / f"tinfoil-hat-{name}.vpk", combined, filtered=False)
        release.rename(args.output)
    print(f"Wrote {len(heroes) + 1} verified VPKs to {args.output}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("viewer", "inventory-root", "models", "vyper-vpk", "output"):
        parser.add_argument("--" + name, type=Path, required=True)
    parser.add_argument("--cards", type=Path, help="Repainted PNG root (default: inventory root/cards)")
    parser.add_argument("--hero", action="append", metavar="HERO_KEY", help="Build a labeled partial set; repeat to select more heroes")
    args = parser.parse_args()

    try:
        if args.output.exists() or args.output.is_symlink():
            raise ValueError("Output must be a new directory")
        args.output = args.output.resolve()
        args.viewer = args.viewer.resolve()
        heroes = load_inventory(args.inventory_root / "inventory.json")
        if args.hero:
            unknown = set(args.hero) - heroes.keys()
            if unknown:
                raise ValueError(f"Unknown inventory heroes: {sorted(unknown)}")
            heroes = {key: overrides for key, overrides in heroes.items() if key in args.hero}
        elif len(heroes) != ROSTER_SIZE:
            raise ValueError(f"Expected {ROSTER_SIZE} heroes for a full build, got {len(heroes)}")

        stock = args.inventory_root / "stock"
        cards = args.cards if args.cards else args.inventory_root / "cards"
        check_inputs(heroes, stock, args.models, cards, args.viewer, args.vyper_vpk)
        build(args, heroes, stock, cards)
    except subprocess.CalledProcessError as error:
        parser.exit(1, f"{parser.prog}: Source 2 Viewer exited with code {error.returncode}\n{error.output}")
    except (OSError, ValueError) as error:
        parser.exit(1, f"{parser.prog}: {error}\n")


if __name__ == "__main__":
    main()
