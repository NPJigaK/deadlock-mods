# SPDX-License-Identifier: MPL-2.0
"""Assemble the release HUD and dashboard Panorama script."""

import json
from pathlib import Path
import re
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
SCRIPTS = (
    "view-guard.js", "ui-fields.js", "controls.js", "demand-queue.js",
    "demand-state.js", "demand-reader.js", "lifecycle.js", "strip-metrics.js",
    "shared-width.js", "paired-position.js", "paired-layer.js", "demand-browser.js",
    "hud.js", "dashboard.js",
)


def source(url):
    """Provide one script for each patched HUD and dashboard layout."""
    parsed = urlsplit(url)
    if not (parsed.scheme == "https" and parsed.hostname and
            parsed.username is None and parsed.password is None and
            not parsed.query and not parsed.fragment and
            not re.search(r"[\s\\?#]", url) and parsed.path.endswith("/")):
        raise ValueError("Use the dedicated release HTTPS directory ending in a slash")
    languages = (HERE.parent / "languages.js").read_text(encoding="utf-8-sig")
    catalog = json.loads((HERE.parent / "targets.json").read_text(encoding="utf-8-sig"))
    if languages.count("/*LANGUAGE_CATALOG*/") != 1:
        raise ValueError("Expected one language catalog slot")
    languages = languages.replace("/*LANGUAGE_CATALOG*/", json.dumps(catalog, ensure_ascii=True, separators=(",", ":")))
    body = "\n".join([languages] + [(HERE / name).read_text(encoding="utf-8-sig") for name in SCRIPTS])
    options = json.dumps({"url": url})
    return ('(function () {\n"use strict";\n' + body + '\n'
            'var p = $.GetContextPanel();\n'
            'if (p.id === "Hud" || p.paneltype === "CitadelHud") startBuildTranslatorHud($, ' + options + ');\n'
            'else startBuildTranslatorDashboard($, ' + options + ');\n})();\n')
