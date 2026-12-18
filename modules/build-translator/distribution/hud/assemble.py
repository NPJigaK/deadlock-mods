# SPDX-License-Identifier: MPL-2.0
"""Assemble the release HUD and dashboard Panorama script."""

import json
from pathlib import Path
import re
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
# Game interface locales and model targets have independent release cycles.
# This allowlist also controls which editable catalogs enter the player ZIP.
UI_LOCALES = (
    "cs", "de", "en", "es", "es-419", "fr", "id", "it", "ja",
    "ko", "pl", "pt", "ru", "th", "tr", "uk", "zh", "zh-TR",
)
SCRIPTS = (
    "view-guard.js", "ui-fields.js", "controls.js", "demand-queue.js",
    "demand-state.js", "demand-reader.js", "lifecycle.js", "strip-metrics.js",
    "shared-width.js", "paired-position.js", "paired-layer.js", "official-terms.js", "dictionary-hud.js", "demand-browser.js",
    "hud.js", "dashboard.js",
)


def ui_catalog():
    labels = {
        code: json.loads((HERE.parent / "ui" / f"{code}.json").read_text(encoding="utf-8"))
        for code in UI_LOCALES
    }
    for code, row in labels.items():
        if row.keys() != labels["en"].keys():
            raise ValueError(f"Incomplete UI catalog for {code}")
        for key, value in row.items():
            if (not isinstance(value, str) or not value.strip() or
                    re.search(r"[<>\r\t]", value) or
                    value.count("{count}") != int(key == "translatedCount") or
                    re.search(r"[{}]", value.replace("{count}", ""))):
                raise ValueError(f"Invalid UI label for {code}.{key}")
    return labels


def source(url, names):
    """Provide one script for each patched HUD and dashboard layout."""
    parsed = urlsplit(url)
    if not (parsed.scheme == "https" and parsed.hostname and
            parsed.username is None and parsed.password is None and
            not parsed.query and not parsed.fragment and
            not re.search(r"[\s\\?#]", url) and parsed.path.endswith("/")):
        raise ValueError("Use the dedicated release HTTPS directory ending in a slash")
    languages = (HERE.parent / "languages.js").read_text(encoding="utf-8-sig")
    catalog = json.loads((HERE.parent / "targets.json").read_text(encoding="utf-8-sig"))
    for slot, data in (("/*LANGUAGE_CATALOG*/", catalog), ("/*UI_CATALOG*/", ui_catalog())):
        if languages.count(slot) != 1:
            raise ValueError(f"Expected one {slot} slot")
        languages = languages.replace(slot, json.dumps(data, ensure_ascii=True, separators=(",", ":")))
    if {entry[0] for entry in names.values() if entry} != {"item", "ability", "hero"}:
        raise ValueError("Missing a required official name group")
    index = "var BUILD_TRANSLATOR_NAMES = " + json.dumps(names, separators=(",", ":"), sort_keys=True) + ";"
    dictionary = json.loads((HERE.parent / "dictionary-v1.json").read_text(encoding="utf-8"))
    defaults = "var BUILD_TRANSLATOR_DICTIONARY = " + json.dumps(dictionary, separators=(",", ":")) + ";"
    validator = (HERE.parent / "runtime/dictionary-data.mjs").read_text(encoding="utf-8").rstrip()
    export = "export {validateDictionary};"
    if not validator.endswith(export):
        raise ValueError("Unexpected dictionary module format")
    body = "\n".join([languages, index, defaults, validator.removesuffix(export)] +
                     [(HERE / name).read_text(encoding="utf-8-sig") for name in SCRIPTS])
    options = json.dumps({"url": url})
    return ('(function () {\n"use strict";\n' + body + '\n'
            'var p = $.GetContextPanel();\n'
            'if (p.id === "Hud" || p.paneltype === "CitadelHud") startBuildTranslatorHud($, ' + options + ');\n'
            'else startBuildTranslatorDashboard($, ' + options + ');\n})();\n')
