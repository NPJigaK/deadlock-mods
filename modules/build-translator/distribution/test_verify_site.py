# SPDX-License-Identifier: MPL-2.0
"""Synthetic HTTPS verification checks. Never connect to the network."""

import gzip
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import verify_site


ORIGIN = "https://engine.examplestudio.dev"
HASH_ORDER = (
    "index.html", "sha256.js", "wllama.js", "wllama.wasm", "compat.wasm", "licenses.txt",
    "app.js", "preflight.js", "ui-engine.js", "model-storage.js", "overview.mjs", "targets.mjs",
    "demand-page.js", "demand-session.js", "result-service.mjs", "result-store.mjs", "result-policy.mjs",
    "dictionary-data.mjs", "dictionary.mjs",
)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def stringify(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def staged_fixture(directory):
    # Match the stage.mjs sequence independently of the verifier, using only
    # authored bytes and a small stand-in for the generated service worker.
    assets = {name: ("sample " + name + "\n").encode() for name in HASH_ORDER}
    assets["compat.wasm"] = bytes(range(256)) * 300
    assets["licenses.txt"] = "合成データ\n".encode()
    hashes = {"./" if name == "index.html" else name: digest(data) for name, data in assets.items()}
    settings = {"model": "https://example.invalid/model", "file": {"bytes": 42}, "inference": {"seed": 1}}
    template = '// Fixture worker\nconst cacheName = "cache-" + __LOCK__;\nconst assets = __ASSETS__;\n'
    lock = digest(stringify([hashes, settings, template]).encode())
    assets["settings.js"] = ("export const settings = " + stringify({**settings, "lock": lock}) + ";\n").encode()
    hashes["settings.js"] = digest(assets["settings.js"])
    assets["sw.js"] = template.replace("__ASSETS__", stringify(hashes)).replace("__LOCK__", stringify(lock)).encode()
    stage = directory / lock
    stage.mkdir()
    for name, data in assets.items():
        (stage / name).write_bytes(data)
    return assets, stage


class Response(io.BytesIO):
    def __init__(self, body, headers, status=200):
        super().__init__(body)
        self.headers = headers
        self.status = status

    def getheader(self, name, default=None):
        return self.headers.get(name, default)


class VerificationTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.assets, self.stage = staged_fixture(Path(temporary.name))
        self.scope = f"/build-translator/{self.stage.name}/"
        self.requests = []
        self.responses = {}
        for name, body in self.assets.items():
            mime = {".html": "text/html; charset=UTF-8", ".js": "text/javascript",
                    ".mjs": "application/javascript", ".wasm": "application/wasm",
                    ".txt": "text/plain; charset=utf-8"}[Path(name).suffix]
            self.responses[self.path(name)] = (body, {"Content-Type": mime}, 200)
        connection = patch.object(verify_site.http.client, "HTTPSConnection", side_effect=self.connect)
        self.addCleanup(connection.stop)
        connection.start()

    def path(self, name):
        return self.scope if name == "index.html" else self.scope + name

    def connect(self, host, timeout):
        test = self

        class Connection:
            def request(self, method, path, headers):
                test.requests.append((host, method, path, headers))
                self.path = path

            def getresponse(self):
                return Response(*test.responses[self.path])

            def close(self):
                pass

        self.assertEqual(timeout, 30)
        return Connection()

    def verify(self):
        return verify_site.verify_site(self.stage, ORIGIN)

    def replace_response(self, name, *, body=None, content_type=None, encoding=None, status=200, location=None):
        original_body, headers, _ = self.responses[self.path(name)]
        headers = headers.copy()
        if content_type is not None:
            headers["Content-Type"] = content_type
        if encoding is not None:
            headers["Content-Encoding"] = encoding
        if location is not None:
            headers["Location"] = location
        self.responses[self.path(name)] = (original_body if body is None else body, headers, status)

    def test_fetches_exact_paths_on_one_https_host_and_accepts_compression(self):
        self.replace_response("app.js", body=gzip.compress(self.assets["app.js"]), encoding="gzip")
        self.replace_response("compat.wasm", body=gzip.compress(self.assets["compat.wasm"]), encoding="gzip")
        self.assertEqual(self.verify(), ORIGIN + self.scope)
        self.assertEqual(len(self.requests), 21)
        self.assertEqual({path for _, _, path, _ in self.requests}, set(self.responses))
        for host, method, path, headers in self.requests:
            self.assertEqual(host, "engine.examplestudio.dev")
            self.assertEqual(method, "GET")
            self.assertTrue(path.startswith(self.scope))
            self.assertEqual(headers["Accept-Encoding"], "gzip, identity")
            self.assertNotIn("Cookie", headers)

    def test_rejects_bad_origin_before_any_requests(self):
        for origin in ("http://engine.examplestudio.dev", "https://127.0.0.1", "https://localhost",
                       "https://host.dev:443", "https://user@host.dev", "https://host.dev/path",
                       "https://host.dev/?query", "https://a.trycloudflare.com", "https://example.org",
                       "https://host.dev/#fragment", "https://host.dev\n"):
            with self.subTest(origin=origin), self.assertRaises(ValueError):
                verify_site.verify_site(self.stage, origin)
        self.assertEqual(self.requests, [])
        self.assertEqual(verify_site.validate_origin(ORIGIN + "/"), "engine.examplestudio.dev")

    def test_inventory_rejects_extras_and_missing_and_subdirectories(self):
        extra = self.stage / "model.gguf"
        extra.write_bytes(b"fixture")
        with self.assertRaisesRegex(ValueError, "extra.*model.gguf"):
            self.verify()
        extra.unlink()
        (self.stage / "licenses.txt").unlink()
        with self.assertRaisesRegex(ValueError, "missing.*licenses.txt"):
            self.verify()
        (self.stage / "licenses.txt").mkdir()
        with self.assertRaisesRegex(ValueError, "regular file.*licenses.txt"):
            self.verify()
        self.assertEqual(self.requests, [])

    def test_stage_lock_must_match_actual_template_and_contents(self):
        # A worker modification can preserve all of its declared digests, so
        # the lock must be reconstructed rather than trusting the metadata.
        worker = self.stage / "sw.js"
        worker.write_bytes(self.assets["sw.js"] + b"// modified\n")
        with self.assertRaisesRegex(ValueError, "Computed runtime lock"):
            self.verify()
        worker.write_bytes(self.assets["sw.js"])
        path = self.stage / "app.js"
        path.write_bytes(b"different bytes")
        with self.assertRaisesRegex(ValueError, "sw.js.*digests"):
            self.verify()
        path.write_bytes(self.assets["app.js"])
        self.stage = self.stage.rename(self.stage.with_name("0" * 64))
        with self.assertRaisesRegex(ValueError, "settings.js.*stage lock"):
            self.verify()
        self.assertEqual(self.requests, [])

    def test_does_not_follow_redirect(self):
        self.replace_response("index.html", status=302, location="https://different.dev/secret")
        with self.assertRaisesRegex(ValueError, "index.html.*HTTP 200.*302"):
            self.verify()
        self.assertEqual(len(self.requests), 1)

    def test_rejects_challenge_and_body_rewriting(self):
        self.replace_response("index.html", status=403, body=b"challenge")
        with self.assertRaisesRegex(ValueError, "index.html.*403"):
            self.verify()
        data = self.assets["index.html"]
        self.replace_response("index.html", body=b"X" + data[1:])
        with self.assertRaisesRegex(ValueError, "index.html.*SHA-256"):
            self.verify()
        self.replace_response("index.html", body=data + b"rewrite")
        with self.assertRaisesRegex(ValueError, "index.html.*exceeds"):
            self.verify()

    def test_rejects_incorrect_mime(self):
        for name, mime in (("overview.mjs", "text/plain"), ("wllama.wasm", "application/octet-stream"),
                           ("app.js", "text/html"), ("index.html", ""), ("licenses.txt", "application/json")):
            with self.subTest(name=name):
                original = self.responses[self.path(name)]
                self.replace_response(name, content_type=mime)
                with self.assertRaisesRegex(ValueError, name + ".*Incorrect Content-Type"):
                    self.verify()
                self.responses[self.path(name)] = original

    def test_rejects_bad_compression_and_short_body(self):
        name = "index.html"
        data = self.assets[name]
        self.replace_response(name, body=gzip.compress(data)[:-1], encoding="gzip")
        with self.assertRaisesRegex(ValueError, "index.html"):
            self.verify()
        self.replace_response(name, body=gzip.compress(data + b"extra"), encoding="gzip")
        with self.assertRaisesRegex(ValueError, "index.html.*exceeds"):
            self.verify()
        self.replace_response(name, body=data, encoding="br")
        with self.assertRaisesRegex(ValueError, "index.html.*Unsupported Content-Encoding"):
            self.verify()
        self.replace_response(name, body=data[:-1], encoding="identity")
        with self.assertRaisesRegex(ValueError, "index.html.*size or SHA-256"):
            self.verify()


if __name__ == "__main__":
    unittest.main()
