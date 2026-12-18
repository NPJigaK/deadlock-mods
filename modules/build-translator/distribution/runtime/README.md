# Build Translator browser engine

Build a versioned site with Node.js 24 and Python 3.11+.
Run the commands from the directory containing this document.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
python -B -m unittest discover -s .. -p test_verify_site.py
node build-site.mjs ../../out/engine-site
```

The last line prints the runtime lock. The new directory under
`../../out/engine-site/build-translator/<lock>/` contains the complete
21-file site for that version. Use a fresh output directory on each build.
Only deploy these files. Keep every active lock at its original URL.
The player VPK uses the directory URL with a trailing slash. Serve the
index there without redirecting. Serve JS and MJS as JavaScript and WASM
as `application/wasm`. Disable HTML rewriting and fallback pages.

The two dictionary modules are immutable engine code. The editable
[JSON file](../dictionary-v1.json) is bundled with the HUD and read from
the public main branch for updates. Do not stage the JSON or add it to
the service worker inventory. See the [guide](../DICTIONARY.md).

```sh
python -B ../verify_site.py --site "../../out/engine-site/build-translator/$LOCK" --origin "$ENGINE_ORIGIN"
```

Set `LOCK` to the printed digest and `ENGINE_ORIGIN` to the dedicated
public HTTPS origin. The verifier checks scope, MIME, byte count and
SHA-256 for each asset. The static site operator remains trusted on first use.
Route changes and production credentials are managed separately from source.
A successful site check does not establish game compatibility.

The browser retrieves the pinned
[Hy-MT3 model](https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF/tree/02969629feae5b30a9c084179517a5de188f8862)
directly. Staging never downloads or serves weights, player text, game files
or evaluation inputs. The [model manifest](../../evaluation/webgpu/models.json)
and the approved hash in [stage.mjs](stage.mjs) must agree.
The distribution includes the wllama and hash-wasm license notices and the
[llama.cpp license](https://github.com/ggml-org/llama.cpp/blob/87fc32a540247fdf74e0f34ed534b6790ed2501b/LICENSE).
The worker bootstrap includes a GPU queue completion check. Run browser
checks separately with the [WebGPU development dependencies](../../evaluation/webgpu/package.json)
and a local Chrome installation.

```sh
node verify-static.mjs "../../out/engine-site/build-translator/$LOCK"
```
