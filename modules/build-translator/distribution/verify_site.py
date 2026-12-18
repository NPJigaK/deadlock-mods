# SPDX-License-Identifier: MPL-2.0
"""Verify an immutable Build Translator runtime against its staged HTTPS files."""

import argparse
from contextlib import closing
import gzip
import hashlib
import http.client
import json
from pathlib import Path
import re
import sys
import zlib


# Keep the insertion order used by runtime/stage.mjs to reconstruct its lock.
HASHED_ASSETS = (
    "index.html", "sha256.js", "wllama.js", "wllama.wasm", "compat.wasm", "licenses.txt",
    "app.js", "preflight.js", "ui-engine.js", "model-storage.js", "overview.mjs", "targets.mjs",
    "demand-page.js", "demand-session.js", "result-service.mjs", "result-store.mjs", "result-policy.mjs",
    "dictionary-data.mjs", "dictionary.mjs",
)
ASSETS = (*HASHED_ASSETS, "settings.js", "sw.js")
MIME_TYPES = {
    ".html": {"text/html"},
    ".js": {"text/javascript", "application/javascript"},
    ".mjs": {"text/javascript", "application/javascript"},
    ".wasm": {"application/wasm"},
    ".txt": {"text/plain"},
}
LOCK_PATTERN = r"[a-f0-9]{64}"
CHUNK_SIZE = 64 * 1024


def validate_origin(value):
    # Use the same public-host restrictions as distribution/build.py.
    match = re.fullmatch(r"https://([a-z0-9.-]{3,253})/?", value)
    if not match:
        raise ValueError("Use a dedicated HTTPS origin without a path, port or query")
    host = match[1]
    if (not re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", host)
            or host.endswith((".local", ".localhost", ".invalid", ".test", ".example", ".internal",
                              ".trycloudflare.com", ".ngrok.io", ".ngrok-free.app"))
            or re.search(r"(^|\.)example\.(org|com|net)$", host)):
        raise ValueError("A player build requires your own stable public HTTPS origin")
    return host


def compact_json(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def file_info(path):
    with path.open("rb") as stream:
        return path.stat().st_size, hashlib.file_digest(stream, "sha256").hexdigest()


def check_stage(site):
    lock = site.name
    if not re.fullmatch(LOCK_PATTERN, lock):
        raise ValueError("The stage directory name must be its 64-digit runtime lock")
    entries = {path.name: path for path in site.iterdir()}
    missing = set(ASSETS) - entries.keys()
    extra = entries.keys() - set(ASSETS)
    if missing or extra:
        raise ValueError(f"Unexpected staged inventory (missing {sorted(missing)}, extra {sorted(extra)})")
    for name, path in entries.items():
        if path.is_symlink() or not path.is_file():
            raise ValueError(f"Stage entry must be a regular file: {name}")
    files = {name: file_info(entries[name]) for name in ASSETS}
    hashes = {"./" if name == "index.html" else name: files[name][1] for name in HASHED_ASSETS}

    # stage.mjs appends lock to the already-serialized settings object.
    # Preserve the upstream JSON bytes when removing that final field.
    settings = entries["settings.js"].read_bytes().decode("utf-8")
    prefix = "export const settings = "
    suffix = ',"lock":"' + lock + '"};\n'
    if not settings.startswith(prefix + "{") or not settings.endswith(suffix):
        raise ValueError("settings.js does not declare the stage lock in the generated format")
    settings_json = settings[len(prefix):-len(suffix)] + "}"
    parsed = json.loads(settings_json)
    if list(parsed) != ["model", "file", "inference"] or compact_json(parsed) != settings_json:
        raise ValueError("settings.js does not contain the generated settings object")

    # Reverse stage.mjs's two substitutions in the service worker. Requiring
    # the exact generated asset map also checks the worker's per-file digests.
    worker = entries["sw.js"].read_bytes().decode("utf-8")
    worker_hashes = compact_json({**hashes, "settings.js": files["settings.js"][1]})
    worker_lock = compact_json(lock)
    if worker.count(worker_hashes) != 1 or worker.count(worker_lock) != 1:
        raise ValueError("sw.js does not declare the generated asset digests and stage lock")
    template = worker.replace(worker_hashes, "__ASSETS__", 1).replace(worker_lock, "__LOCK__", 1)
    lock_input = f"[{compact_json(hashes)},{settings_json},{compact_json(template)}]"
    actual_lock = hashlib.sha256(lock_input.encode("utf-8")).hexdigest()
    if actual_lock != lock:
        raise ValueError("Computed runtime lock does not match the stage directory name")
    return lock, files


def check_body(stream, expected):
    expected_size, expected_digest = expected
    digest = hashlib.sha256()
    size = 0
    while chunk := stream.read(min(CHUNK_SIZE, expected_size - size + 1)):
        size += len(chunk)
        if size > expected_size:
            raise ValueError("Response body exceeds the staged size")
        digest.update(chunk)
    if size != expected_size or digest.hexdigest() != expected_digest:
        raise ValueError("Response size or SHA-256 differs from the staged file")


def check_asset(host, scope, name, expected):
    path = scope if name == "index.html" else scope + name
    try:
        # Connect directly over verified TLS. http.client never follows
        # redirects, consults proxy settings or fetches secondary resources.
        with closing(http.client.HTTPSConnection(host, timeout=30)) as connection:
            connection.request("GET", path, headers={
                "Accept-Encoding": "gzip, identity",
                "Connection": "close",
                "User-Agent": "BuildTranslatorSiteVerifier/1.0",
            })
            with closing(connection.getresponse()) as response:
                if response.status != 200:
                    raise ValueError(f"Expected HTTP 200, received {response.status}")
                mime = response.getheader("Content-Type", "").split(";", 1)[0].strip().lower()
                if mime not in MIME_TYPES[Path(name).suffix]:
                    raise ValueError(f"Incorrect Content-Type: {mime or '(missing)'}")
                encoding = response.getheader("Content-Encoding", "identity").strip().lower()
                if encoding == "identity":
                    check_body(response, expected)
                elif encoding == "gzip":
                    with gzip.GzipFile(fileobj=response) as decoded:
                        check_body(decoded, expected)
                else:
                    raise ValueError(f"Unsupported Content-Encoding: {encoding}")
    except (ValueError, OSError, EOFError, http.client.HTTPException, zlib.error) as error:
        raise ValueError(f"{name}: {error}") from error


def verify_site(site, origin):
    host = validate_origin(origin)
    lock, files = check_stage(site)
    scope = f"/build-translator/{lock}/"
    for name, expected in files.items():
        check_asset(host, scope, name, expected)
    return f"https://{host}{scope}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", type=Path, required=True, help="Directory containing the 19 staged files")
    parser.add_argument("--origin", required=True, help="Stable HTTPS origin, with no path")
    args = parser.parse_args()
    try:
        url = verify_site(args.site, args.origin)
    except (ValueError, OSError) as error:
        print(f"Site verification failed: {error}", file=sys.stderr)
        return 1
    print(f"Verified {len(ASSETS)} runtime files at {url}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
