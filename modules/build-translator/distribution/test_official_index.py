# SPDX-License-Identifier: MPL-2.0
"""Deterministic name index checks using authored labels and stock-shaped data."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import official_index as names


ITEM = ('\t\tm_eAbilityType = "EAbilityType_Item"\n\t\tm_iItemTier = "EModTier_1"\n'
        '\t\tm_eItemSlotType = "EItemSlotType_Tech"\n')
HERO = "".join("\t\t" + flag + " = false\n" for flag in names.HERO_FLAGS)


def slot(token, number=1):
    return f'\t\t\tESlot_Signature_{number} = "{token}"\n'


class OfficialIndexTests(unittest.TestCase):
    def build(self, abilities, heroes, items, spells, people):
        with TemporaryDirectory() as directory:
            stock = Path(directory) / "pak01_dir.vpk"
            root = stock.parent / "resource" / "localization"
            for stem, rows in (("citadel_gc_mod_names", items), ("citadel_heroes", spells),
                               ("citadel_gc_hero_names", people)):
                folder = root / stem
                folder.mkdir(parents=True)
                (folder / (stem + "_english.txt")).write_text("\n".join(rows), encoding="utf-8-sig")
            with patch.object(names, "definitions", side_effect=[abilities, heroes]):
                return names.build_index(stock, Path("viewer"))

    def test_fingerprint_matches_unsigned_javascript_arithmetic(self):
        self.assertEqual(names.fingerprint(" Q\tZ\ufeff\u00a0"), "2:1431052754:5863760")
        self.assertEqual(names.fingerprint("Q-Z"), "3:4052919771:193501661")
        self.assertEqual(names.fingerprint("'ABC"), "4:784402962:2087984114")
        self.assertEqual(names.fingerprint("\u00c9Z"), "2:1403761594:5866664")
        self.assertNotEqual(names.fingerprint("q\u0085z"), names.fingerprint("qz"))
        for invalid in (" ", "\U0001f600", "\ud800"):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                names.fingerprint(invalid)

    def test_only_scoped_english_tokens_are_emitted(self):
        excluded_items = ("armor_upgrade_t1", "upgrade_search", "upgrade_sort", "upgrade_blank",
                          "upgrade_emoji", "upgrade_malformed", "upgrade_escaped")
        abilities = {"UPGRADE_A": ITEM, "upgrade_disabled": ITEM + "\t\tm_bDisabled = true\n",
                     **dict.fromkeys(excluded_items, ITEM),
                     "cast_a": "", "cast_b": "", "cast_hidden": ""}
        heroes = {"hero_a": HERO + slot("cast_a") + slot("cast_b", 4),
                  "hero_no_slot": HERO, "hero_fifth": HERO + slot("cast_hidden", 5),
                  "hero_targetdummy": HERO + slot("cast_hidden"),
                  "hero_base": HERO + slot("cast_hidden"),
                  "hero_hidden": slot("cast_hidden"),
                  "hero_disabled": HERO.replace("m_bNeedsTesting = false", "m_bNeedsTesting = true") + slot("cast_hidden")}
        items = ['"UPGRADE_A" "Velvet Parcel" // Valid', '"upgrade_disabled" "Hidden Parcel"',
                 '"armor_upgrade_t1" "Tier Example"', '"upgrade_search" "Query Parcel"',
                 '"upgrade_sort" "Sorted Parcel"', '"upgrade_blank" "  "',
                 '"upgrade_emoji" "\U0001f600"', '"upgrade_escaped" "Escaped \\" Parcel"',
                 '"upgrade_malformed" "Unclosed Parcel', '// "upgrade_malformed" "Comment Parcel"']
        people = ['"hero_a:n" "Roving Pigeon"', '"hero_a" "Wrong Person"',
                  '"hero_no_slot:n" "Empty Person"', '"hero_fifth:n" "Fifth Person"',
                  '"hero_targetdummy:n" "Dummy Person"', '"hero_base:n" "Base Person"',
                  '"hero_hidden:n" "Hidden Person"', '"hero_disabled:n" "Disabled Person"']
        spells = ['"cast_a" "Fold-and-Tuck"', '"cast_b" "Pivot\'s Arc"', '"cast_hidden" "Hidden Arc"']
        result = self.build(abilities, heroes, items, spells, people)
        self.assertEqual(result, {
            names.fingerprint("Velvet Parcel"): ["item", "upgrade_a"],
            names.fingerprint("Roving Pigeon"): ["hero", "hero_a"],
            names.fingerprint("Fold-and-Tuck"): ["ability", "cast_a"],
            names.fingerprint("Pivot's Arc"): ["ability", "cast_b"],
        })
        self.assertNotIn("Velvet Parcel", json.dumps(result))
        self.assertEqual(list(result), sorted(result))

    def test_normalized_collisions_are_reserved_and_order_independent(self):
        abilities = {**dict.fromkeys(("upgrade_a", "upgrade_b", "upgrade_c", "upgrade_d"), ITEM),
                     "cast_a": ""}
        heroes = {"hero_a": HERO + slot("cast_a")}
        items = ['"upgrade_a" "Shared Parcel"', '"upgrade_b" "sharedparcel"',
                 '"upgrade_c" "First Parcel"', '"upgrade_c" "Other Parcel"',
                 '"upgrade_d" "Clear Parcel"', '"UPGRADE_D" "clearparcel"']
        spells = ['"cast_a" "Roving Pigeon"']
        people = ['"hero_a:n" "RovingPigeon"']
        result = self.build(abilities, heroes, items, spells, people)
        self.assertEqual(result, {
            names.fingerprint("Shared Parcel"): None,
            names.fingerprint("Roving Pigeon"): None,
            names.fingerprint("First Parcel"): None,
            names.fingerprint("Other Parcel"): None,
            names.fingerprint("Clear Parcel"): ["item", "upgrade_d"],
        })
        reordered = self.build(dict(reversed(list(abilities.items()))), heroes, list(reversed(items)), spells, people)
        self.assertEqual(json.dumps(result), json.dumps(reordered))

    def test_checked_in_aliases_can_be_reviewed_without_a_game_install(self):
        # Simulate only the target identities. The package build checks the
        # real tokens, kinds and collisions against the installed client.
        path = Path(names.__file__).with_name("dictionary-v1.json")
        def unique(pairs):
            self.assertEqual(len(pairs), len(dict(pairs)), "Duplicate dictionary property")
            return dict(pairs)
        self.assertLessEqual(path.stat().st_size, 32768)
        rows = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique)["aliases"]
        index = {}
        for row in rows:
            self.assertIn(row["kind"], ("item", "hero", "ability"))
            key = names.fingerprint(row["official"])
            index[key] = [row["kind"], key]
        self.assertEqual(len(names.load_aliases(index)), len(rows))
        self.assertEqual(rows, sorted(rows, key=lambda row: row["alias"].casefold()))

    def test_aliases_reuse_only_the_requested_stock_identity(self):
        rows = [
            {"kind": "item", "alias": "V Parcel", "official": "Velvet Parcel"},
            {"kind": "hero", "alias": "R Pigeon", "official": "Roving Pigeon"},
            {"kind": "ability", "alias": "Pivots Arc", "official": "Pivot's Arc"},
        ]
        index = {names.fingerprint(r["official"]): [r["kind"], "token_" + str(i)]
                 for i, r in enumerate(rows)}
        aliases = names.compile_aliases(index, rows)
        self.assertEqual(len(index), 3)
        self.assertEqual(len(aliases), 3)
        self.assertEqual(aliases, names.compile_aliases(index, rows[::-1]))
        for row in rows:
            key = names.fingerprint(row["alias"].upper().replace(" ", ""))
            self.assertEqual(aliases[key], index[names.fingerprint(row["official"])])

    def test_aliases_cannot_shadow_a_stock_name_chain_or_disambiguate_a_collision(self):
        index = {names.fingerprint("Velvet Parcel"): ["item", "upgrade_a"],
                 names.fingerprint("Shared Coin"): None}
        row = {"kind": "item", "alias": "V Parcel", "official": "Velvet Parcel"}
        for rows in (None, {}, [None], [{}], [dict(row, label="Custom")], [dict(row, alias=42)],
                     [dict(row, alias="")], [dict(row, alias="VP")], [dict(row, alias="Parcel")],
                     [dict(row, kind="hero")], [dict(row, official="Other Parcel")],
                     [dict(row, official="Shared Coin")], [dict(row, alias="sharedCOIN")],
                     [dict(row, alias="velvetPARCEL")], [row, dict(row, alias="vparcel")],
                     [row, dict(row, alias="Ve Parcel", official="V Parcel")]):
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                names.compile_aliases(index, rows)

    def test_missing_selected_group_and_invalid_token(self):
        with self.assertRaisesRegex(ValueError, "Missing English labels for hero"):
            self.build({"upgrade_a": ITEM, "cast_a": ""}, {"hero_a": HERO + slot("cast_a")},
                       ['"upgrade_a" "Velvet Parcel"'], ['"cast_a" "Fold-and-Tuck"'], ['"hero_a" "Bare Person"'])
        with self.assertRaisesRegex(ValueError, "stable token syntax"):
            names.label_fingerprints(Path("."), "item", "mock", {"a-b"})


if __name__ == "__main__":
    unittest.main()
