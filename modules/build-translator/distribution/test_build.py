# SPDX-License-Identifier: MPL-2.0
"""Local packaging checks. No network, installed game or external tools required."""

from pathlib import Path
import tempfile
import unittest
from zipfile import ZipFile

import build


class PackagingTests(unittest.TestCase):
    def test_preview_and_origin_are_distinct(self):
        self.assertEqual(build.origin(None), "https://build-translator.invalid")
        self.assertEqual(build.origin("https://engine.examplestudio.dev/"), "https://engine.examplestudio.dev")
        for value in ("https://build-translator.invalid", "http://static.examplestudio.dev",
                      "https://name:pw@host.dev", "https://localhost", "https://127.0.0.1",
                      "https://a.trycloudflare.com", "https://assets.example.org",
                      "https://static.examplestudio.dev/?secret", "https://static.examplestudio.dev/path/",
                      "https://static.examplestudio.dev/#x", "https://host.dev\\bad"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                build.origin(value)

    def test_release_surface(self):
        build.validate_targets()
        url = build.PREVIEW + "/build-translator/" + "a" * 64 + "/"
        names = {"4:1:2": ["item", "upgrade_test"], "5:2:3": ["hero", "hero_test"],
                 "6:3:4": ["ability", "ability_test"]}
        script = build.source(url, names)
        self.assertIn('var BUILD_TRANSLATOR_NAMES = {"4:1:2":["item","upgrade_test"]', script)
        with self.assertRaises(ValueError):
            build.source(url, {"4:1:2": names["4:1:2"]})
        self.assertEqual(script.count(build.PREVIEW), 2)
        for flag in ("BTMock", "BTProbe", "$.Msg(", "900000", "/*LANGUAGE_CATALOG*/", "/*UI_CATALOG*/"):
            self.assertNotIn(flag, script)
        self.assertEqual(set(build.UI_LOCALES), {p.stem for p in (build.HERE / "ui").glob("*.json")})
        self.assertIn("BTThumb", script)
        self.assertEqual(len(build.ASSETS), 19)
        self.assertFalse(any(name.endswith((".gguf", ".test.mjs", ".vpk")) for name in build.ASSETS))

    def test_player_guide_requires_verified_engine_to_drop_internal_banner(self):
        url = "https://static.examplestudio.dev/build-translator/" + "a" * 64 + "/"
        self.assertTrue(build.player_guide(url, preview=True, verified=False).startswith("UNCONFIGURED"))
        self.assertTrue(build.player_guide(url, preview=False, verified=False).startswith("LOCAL CANDIDATE"))
        guide = build.player_guide(url, preview=False, verified=True)
        self.assertTrue(guide.startswith("# Build Translator " + build.VERSION))
        self.assertTrue(guide.endswith(url + "\n"))

    def test_inventory_round_trip(self):
        with tempfile.TemporaryDirectory() as directory:
            first = Path(directory) / "first.zip"
            second = Path(directory) / "second.zip"
            files = {build.VPK: b"test fixture", "build_translator/README.txt": b"guide"}
            build.archive(first, files)
            build.archive(second, dict(reversed(list(files.items()))))
            self.assertEqual(build.info(first), build.info(second))
            with ZipFile(first) as packed:
                self.assertEqual(packed.namelist(), sorted(files))
            with self.assertRaises(FileExistsError):
                build.archive(first, files)


if __name__ == "__main__":
    unittest.main()
