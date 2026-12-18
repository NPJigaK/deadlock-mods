# SPDX-License-Identifier: MPL-2.0
"""Build a hashed English name index from the locally installed game."""

from collections import defaultdict
import json
from pathlib import Path
import re

from evaluation.webgpu.hideout.official_names import candidates, definitions


# Match JavaScript's whitespace and ASCII case conversion in the HUD.
WHITESPACE = re.compile(r"[\t-\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]")
ASCII_LOWER = str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz")
TOKEN = re.compile(r"[a-z0-9_]+")
TIER_PLACEHOLDER = re.compile(r"(?:armor|tech|weapon)_upgrade_t[0-9]+")
LABEL_LINE = re.compile(r'^[ \t]*"([a-zA-Z0-9_]+(?::[a-zA-Z0-9_]+)?)"[ \t]+'
                        r'"([^"\\\r\n]+)"[ \t]*(?://.*)?$', re.M)
HERO_FLAGS = ("m_bDisabled", "m_bInDevelopment", "m_bNeedsTesting", "m_bLimitedTesting")


def fingerprint(name: str) -> str:
    """Hash the exact normalized BMP name using two unsigned 32-bit hashes."""
    normalized = WHITESPACE.sub("", name).translate(ASCII_LOWER)
    if not normalized or any(ord(c) > 0xFFFF or 0xD800 <= ord(c) <= 0xDFFF for c in normalized):
        raise ValueError("Expected a nonempty BMP name")
    fnv, djb = 2166136261, 5381
    for char in normalized:
        code = ord(char)
        fnv = ((fnv ^ code) * 16777619) & 0xFFFFFFFF
        djb = (djb * 33 + code) & 0xFFFFFFFF
    return f"{len(normalized)}:{fnv}:{djb}"


def active_heroes(heroes):
    for key, body in heroes.items():
        fields = {field: value.strip('"') for field, value in
                  re.findall(r"^\t\t(\w+) = ([^\n]+)", body, re.M)}
        if key in {"hero_base", "hero_targetdummy"} or any(fields.get(flag) != "false" for flag in HERO_FLAGS):
            continue
        if re.search(r'^\t\t\tESlot_Signature_[1-4] = "(\w+)"$', body, re.M):
            yield key


def label_fingerprints(root, kind, stem, keys):
    selected = set()
    for key in keys:
        token = key.lower()
        if not TOKEN.fullmatch(token):
            raise ValueError("Unexpected stable token syntax in " + kind)
        if token.endswith(("_search", "_sort")) or TIER_PLACEHOLDER.fullmatch(token):
            continue
        selected.add(token)

    path = root / stem / (stem + "_english.txt")
    labels = defaultdict(set)
    for raw_token, name in LABEL_LINE.findall(path.read_text(encoding="utf-8-sig")):
        token = raw_token.lower()
        if kind == "hero":
            if not token.endswith(":n"):
                continue
            token = token.removesuffix(":n")
        if token not in selected:
            continue
        try:
            key = fingerprint(name)
        except ValueError:
            continue
        labels[token].add(key)
    if not labels:
        raise ValueError("Missing English labels for " + kind)
    return labels


def build_index(stock: Path, viewer: Path) -> dict[str, list[str] | None]:
    """Return only fingerprints and stable tokens, reserving ambiguous keys."""
    abilities = definitions(stock, viewer, "abilities")
    heroes = definitions(stock, viewer, "heroes")
    groups = [*candidates(abilities, heroes), ("hero", "citadel_gc_hero_names", active_heroes(heroes))]
    root = stock.parent / "resource" / "localization"
    index = {}
    for kind, stem, keys in groups:
        for token, fingerprints in label_fingerprints(root, kind, stem, keys).items():
            entry = [kind, token]
            for key in fingerprints:
                if len(fingerprints) > 1 or (key in index and index[key] != entry):
                    index[key] = None
                else:
                    index[key] = entry
    return dict(sorted(index.items()))


def compile_aliases(index, rows):
    """Resolve reviewed spellings against the unmodified stock index only."""
    if not isinstance(rows, list):
        raise ValueError("Expected a list of name aliases")
    aliases = {}
    for n, row in enumerate(rows, 1):
        if (not isinstance(row, dict) or set(row) != {"kind", "alias", "official"} or
                not all(isinstance(v, str) and v.strip() and v.isprintable() for v in row.values())):
            raise ValueError(f"Malformed name alias at row {n}")
        alias, official = row["alias"], row["official"]
        entry = index.get(fingerprint(official))
        if not entry or entry[0] != row["kind"]:
            raise ValueError(f"Unknown, ambiguous or wrong-kind official name at row {n}: {official}")
        key = fingerprint(alias)
        if key in index or key in aliases:
            raise ValueError(f"Name alias collides with another spelling at row {n}: {alias}")
        # Do not promote initials or a lone word from a longer name. Review
        # the remaining spellings by hand, never infer additional variants.
        if (len(re.findall("[A-Za-z]", alias)) < 3 or
                key in {fingerprint(word) for word in re.findall("[A-Za-z]+", official)}):
            raise ValueError(f"Name alias is too short or generic at row {n}: {alias}")
        aliases[key] = entry
    return dict(sorted(aliases.items()))


def load_aliases(index):
    path = Path(__file__).with_name("dictionary-v1.json")
    return compile_aliases(index, json.loads(path.read_text(encoding="utf-8"))["aliases"])
