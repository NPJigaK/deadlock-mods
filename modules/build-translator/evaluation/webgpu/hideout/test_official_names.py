# SPDX-License-Identifier: MPL-2.0
import json
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

import official_names as names


class NameTests(unittest.TestCase):
    def test_four_name_package_requires_a_matching_stage(self):
        with patch.object(sys, "path", sys.path.copy()):
            endpoint = runpy.run_path(str(Path(__file__).with_name("pack-menu.py")))["endpoint"]
        parser = Mock()
        parser.error.side_effect = ValueError
        config = dict(prompt="hy", nameHints=True, request={"test": True}, lock="a" * 64)
        with TemporaryDirectory() as folder:
            site = Path(folder)
            address = site / "url.txt"
            address.write_text("https://example.invalid/", encoding="utf-8")
            for limit in (None, 3, 4):
                if limit is not None:
                    config["maxNameHints"] = limit
                (site / "settings.js").write_text("export const settings = " + json.dumps(config) + ";",
                                                  encoding="utf-8")
                expected = (address.read_text(encoding="utf-8"), config["lock"])
                self.assertEqual(endpoint(parser, site, address), expected)
                if limit == 4:
                    self.assertEqual(endpoint(parser, site, address, names=True), expected)
                else:
                    with self.assertRaises(ValueError):
                        endpoint(parser, site, address, names=True)

    def test_scoped_ids_and_missing_flags(self):
        item = ('\t\tm_eAbilityType = "EAbilityType_Item"\n\t\tm_iItemTier = "EModTier_1"\n'
                '\t\tm_eItemSlotType = "EItemSlotType_Tech"\n')
        hero = ''.join('\t\tm_b' + k + ' = false\n' for k in
                       ('Disabled', 'InDevelopment', 'NeedsTesting', 'LimitedTesting'))
        slot = '\t\t\tESlot_Signature_1 = "cast"\n'
        abilities = {'item': item, 'disabled': item + '\t\tm_bDisabled = "1"\n',
                     'incomplete': item.replace('EModTier_1', 'unknown'), 'cast': '', 'skip': ''}
        heroes = {'hero': hero + slot, 'hidden': slot.replace('cast', 'skip'),
                  'hero_targetdummy': hero + slot.replace('cast', 'skip')}
        items, spells = names.candidates(abilities, heroes)
        self.assertEqual(items[2], {'item'})
        self.assertEqual(spells[2], {'cast'})

    def test_read_only_active_unambiguous_labels(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'mock').mkdir()
            (root / 'mock/mock_english.txt').write_text(
                '// "old" "Other Name"\n"Valid" "Quiet Bell" // Note\n'
                '"[english]key" "Something Else"\n"key" "Red One"\n"KEY" "Red Two"\n',
                encoding="utf-8-sig")
            self.assertEqual(names.tokens(root, 'mock', 'english'), {'valid': 'Quiet Bell'})

    def test_conflicts_are_excluded_even_with_only_one_translation(self):
        def labels(root, stem, language):
            if language == 'english':
                return {'a': 'Blue Berry', 'b': 'Quiet Bell', 'c': 'Plain', 'd': 'Blue Berry', 'e': 'Amber Cord',
                        'f': 'Blue Amber Cord'}
            return {'a': '青', 'b': '鐘', 'c': '平', 'e': '紐'}

        groups = [('item', 'items', {'a', 'b', 'c', 'f'}), ('ability', 'spells', {'d', 'e'})]
        with patch.object(names, 'candidates', return_value=groups), patch.object(names, 'definitions'), \
                patch.object(names, 'tokens', side_effect=labels):
            stock = Path('stock')
            rows = names.catalog(stock, None, 'japanese')
            self.assertEqual({row['token'] for row in rows}, {'b', 'e', 'f'})
            self.assertEqual(rows[0]['token'], 'f')
            self.assertIsNone(rows[0]['target'])
            script = names.tooltip_code(stock, None)
            self.assertNotIn('export function', script)
            self.assertNotIn('鐘', script)
            self.assertEqual(json.loads(script.split('var officialIndex = ')[1].rstrip(';')),
                             {'b': 'Quiet Bell', 'e': 'Amber Cord', 'f': 'Blue Amber Cord'})


if __name__ == '__main__':
    unittest.main()
