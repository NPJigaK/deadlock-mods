# SPDX-License-Identifier: MPL-2.0
"""Build a test-only name index from installed game files. Never stage it on the site."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory


def definitions(stock, viewer, kind):
    with TemporaryDirectory() as folder:
        binary = Path(folder) / (kind + ".vdata_c")
        subprocess.run([viewer, "-i", stock, "-f", "scripts/" + binary.name,
                        "-o", binary, "--quiet"], check=True, stdout=subprocess.DEVNULL)
        data = subprocess.run([viewer, "-i", binary, "--block", "DATA"],
                              stdout=subprocess.PIPE, text=True, encoding="utf-8", check=True).stdout
    # Source2Viewer's indented DATA dump. Only collect immediate fields.
    entries = dict(re.findall(r"^\t([A-Za-z0-9_]+) = *\n\t\{\n(.*?)^\t\}", data, re.M | re.S))
    if not entries:
        raise ValueError("Unknown DATA dump format for " + kind)
    return entries


def tokens(root, stem, language):
    path = root / stem / (stem + "_" + language + ".txt")
    pairs = re.findall(r'^[ \t]*"([a-zA-Z0-9_]+)"[ \t]+"([^"\\\r\n]+)"[ \t]*(?://.*)?$',
                       path.read_text(encoding="utf-8-sig"), re.M)
    labels = defaultdict(set)
    for token, label in pairs:
        labels[token.lower()].add(label)
    return {key: next(iter(values)) for key, values in labels.items() if len(values) == 1}


def candidates(abilities, heroes):
    def fields(body):
        return {key: value.strip('"') for key, value in re.findall(r"^\t\t(\w+) = ([^\n]+)", body, re.M)}

    items = set()
    for key, body in abilities.items():
        row = fields(body)
        if (row.get("m_eAbilityType") == "EAbilityType_Item"
                and re.fullmatch(r"EModTier_[1-5]", row.get("m_iItemTier", ""))
                and row.get("m_eItemSlotType") in {"EItemSlotType_Armor", "EItemSlotType_WeaponMod", "EItemSlotType_Tech"}
                and all(row.get(flag, "false") in ("0", "false") for flag in ("m_bDisabled", "m_bInDevelopment"))):
            items.add(key)

    spells = set()
    for key, body in heroes.items():
        row = fields(body)
        if key in {"hero_base", "hero_targetdummy"} or any(row.get(flag) != "false" for flag in
                ("m_bDisabled", "m_bInDevelopment", "m_bNeedsTesting", "m_bLimitedTesting")):
            continue
        spells.update(re.findall(r'^\t\t\tESlot_Signature_[1-4] = "(\w+)"$', body, re.M))
    return [("item", "citadel_gc_mod_names", items), ("ability", "citadel_heroes", spells & abilities.keys())]


def catalog(stock, viewer, language=None):
    root = stock.parent / "resource" / "localization"
    groups = candidates(definitions(stock, viewer, "abilities"), definitions(stock, viewer, "heroes"))
    by_name = defaultdict(list)
    for kind, stem, keys in groups:
        english = tokens(root, stem, "english")
        local = tokens(root, stem, language) if language else {}
        for key in sorted(keys):
            source = english.get(key.lower(), "")
            if " " not in source or not re.fullmatch(r"[A-Z][a-zA-Z0-9 '’-]{2,63}", source):
                continue
            row = {"source": source, "token": key, "kind": kind}
            if language:
                row["target"] = local.get(key.lower())
            by_name[source.casefold()].append(row)
    # Reserve the same longest spans in both environments even if a longer
    # name has no translation in the selected UI language.
    rows = [v[0] for v in by_name.values() if len(v) == 1]
    if {r["kind"] for r in rows if not language or r["target"]} != {"item", "ability"}:
        raise ValueError("Missing item or ability names. Check the game and viewer formats.")
    return sorted(rows, key=lambda r: (-len(r["source"]), r["source"]))


def tooltip_code(stock, viewer):
    rows = catalog(stock, viewer)
    index = {r["token"]: r["source"] for r in rows}
    js = Path(__file__).with_name("names.js").read_text(encoding="utf-8")
    if js.count("export function nameFragment(") != 1:
        raise ValueError("Unknown matcher format")
    return js.replace("export function", "function") + "\nvar officialIndex = " + json.dumps(index) + ";"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("stock", "viewer", "out"):
        parser.add_argument("--" + arg, type=Path, required=True)
    args = parser.parse_args()
    if ".local" not in args.out.resolve().parts:
        parser.error("Write the desktop comparison index under .local only")
    data = catalog(args.stock, args.viewer, "japanese")
    with args.out.open("x", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print({kind: sum(row["kind"] == kind and bool(row["target"]) for row in data) for kind in ("item", "ability")})
