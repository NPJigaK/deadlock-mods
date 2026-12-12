# WebGPU browser and Hideout checks

Use this experiment to distinguish three things. A page can reach the shop,
a model can run on a GPU, and a new note can appear in the stock tooltip
after a restart with the application host down. Each requires separate
evidence. A desktop Chrome result covers the browser experiment only.

## Build and verify the browser application

Follow the [parent setup](../README.md#run) first. Run these PowerShell
commands from `modules/build-translator/evaluation/webgpu/`. Allow space
for the temporary Chrome profile, the 1,908,528,448-byte model, and runtime
buffers. The default check downloads the pinned GGUF once into that fresh
profile from the model author's repository. Use the local variant below
to reuse an existing copy for development.

```powershell
$d = '.local/q8'
New-Item -ItemType Directory -Force $d
npm install --prefix $d --ignore-scripts --no-save --no-audit --no-fund --package-lock=false hash-wasm@4.12.0 @wllama/wllama-compat@4.0.0
curl.exe --fail --location --output "$d/llama-license.txt" https://raw.githubusercontent.com/ggml-org/llama.cpp/87fc32a540247fdf74e0f34ed534b6790ed2501b/LICENSE
node hideout/stage.mjs "$d/official" "$d/node_modules" "$d/llama-license.txt" official
node hideout/verify.mjs "$d/official"
```

To test a local file instead, keep the same dependencies and use the
`hy-q8` file from [models.json](../models.json).

```powershell
node hideout/stage.mjs "$d/local" "$d/node_modules" "$d/llama-license.txt" loopback
node hideout/verify.mjs "$d/local" .local/models/Hy-MT3-1.8B-Q8_0.gguf
```

The model stays binary. A worker checks a small synchronous OPFS write
and read, storage estimates, adapter information and a compute readback
of 42 before starting a transfer. The loader streams into wllama's cache,
checks the byte count and SHA-256, then records the file modification
time for reuse. On a controlled restart the prototype refuses to fetch
a missing or partial model. A changed timestamp triggers a digest check.
The reuse marker is a performance shortcut for this experiment. Storage
can be evicted. Interrupted setup and automatic repair are separate work.

### PLaMo menu preparation

To test the two-panel experiment, use the same pinned dependencies and
the `plamo-8` file from [models.json](../models.json). Allow additional
space for a temporary 5,280,445,728-byte copy of the model. The following
commands run locally. No public endpoint or game installation is needed.

```powershell
node hideout/stage.mjs "$d/menu" "$d/node_modules" "$d/llama-license.txt" loopback plamo-8
node hideout/verify-menu.mjs "$d/menu" .local/models/plamo-3-translate-8b-Q4_K_M.gguf
```

The first page holds a Web Lock and prepares the model before the second
page receives a note. The second requests translation via BroadcastChannel.
The driver uses the compatibility runtime, checks GPU work, releases the
model, translates again and repeats with Chrome restarted and the server
down. After restart it also runs the same authored note at three points
in separate reloads. It checks routing when two panels reuse a request
ID and verifies that a disappearing owner leaves the original intact.
It then retires the temporary installation. The prompt uses the
short game context and only matching [trial terms](../trial-terms.json).
There is no translation cache.

In the `preparation` rows, `offset` is the requested delay after observing
the load stage, in milliseconds, or `ready` for a completed load.
`fromObservationMs` is the actual delay. Use `stage` to see whether loading
was still in progress. `elapsedMs` includes the browser request, pending
setup, inference and response polling. This fixed-order check gives one
observation per load and does not measure an in-game hover.

The local game adapter also patches the dashboard. It adds a non-interactive
HTML panel named `BTPrepareBrowser` and loads [menu.js](menu.js) with
`URL_HERE` replaced by a quoted dedicated directory URL followed by
`#prepare-<lock>`. For removal use `#retire-<lock>` on a fresh game start.
Use the lock from a separate `official plamo-8` stage for both VPKs.
Only the static application and runtime go on the host. The model comes
directly from the pinned PFN repository. The dashboard starts setup without
a hover. The ordinary tooltip-only adapter below does not add this panel.

After a translation, 45 seconds without another request triggers a test
release. Preparation alone does not start the timer. This simulates an
unload without joining a match. It is not the intended scheduling policy.
Compare `loadMs`, `readyMs`, completion `ms` and the label's `elapsed_ms`.
The first two overlap. Do not add them together. The dashboard's timer
gaps measure script scheduling, not frame presentation.

### Embedded WebGPU compatibility

Client 6913 reported Chromium 126, no JSPI and the older
`requestAdapterInfo()` method. The compute probe worked, but the first
model load raised `RuntimeError`. The WebGPU bindings in the wllama 4.0.0
compatibility binary read `adapter.info`. The evaluation worker now
populates that property from the adapter's own method when needed.
The change applies only inside the model worker. Check `adapterAPI`,
`engine`, `workerVendor`, `layers`, `dispatch` and `submit` on a real
completion. A successful preflight alone missed the original failure.

### Storage and restart

The service worker caches a fixed list of hashed application files,
including the primary and compatibility WebAssembly binaries. It has
no network fallback for these files. Use a new, dedicated origin for
each test. The page and service worker must come from a trusted host.
The asset identifier prevents accidental mismatches with the VPK. It
does not authenticate a remote bootstrap page.

The driver starts Chrome three times on the same temporary profile.

1. Install, verify and translate an authored probe.
2. Close the server, disable connectivity for the new browser context
   and translate a different probe. Expect a controlling service worker,
   a retained or reverified model and zero model bytes downloaded.
3. Reopen offline and retire this test installation. Check for `retired`.

Inspect the reported adapter, layer placement and CPU messages. The
evaluation build counts WebGPU dispatches and queue submissions inside
wllama's own model worker around a single completion. A positive count
shows work was submitted. It cannot establish GPU utilization or exclude
CPU work. `ms` measures the chat completion. `elapsed` starts inside the
loaded page and includes setup and result polling. It excludes browser
launch, navigation and rendering. The probes are for engineering only.

## Hideout integration

The browser test above is self-contained with the documented dependencies.
VPK integration is a separate local draft. It requires the module's
`tools/build_ui.py`, `download/provider.js`, `ui/shop-tooltip.js` and the
local `hideout/pack.py` adapter. Check for all four before attempting
the following steps. See the [module setup](../../../README.md#development)
for the stock game layout and command-line tools.

These steps describe the original Hy-MT3 Q8 tooltip-only check.

1. Serve only the generated `official` files. The command below binds a
   loopback port for up to 45 minutes and records a new private URL.
   Stop with Ctrl+C. It never serves the model or a directory listing.

   ```powershell
   node hideout/server.mjs "$d/official" "$d/loopback-url.txt"
   ```

2. For a game test use an approved, dedicated HTTPS endpoint accepted
   by the embedded browser. Preserve the URL path, response bytes, MIME
   types and isolation headers. Save its exact directory URL with a
   trailing slash in a local file. Keep the endpoint, VPK, logs and any
   captured game content out of Git. Never disable certificate checks.
3. Build into a new directory. The local draft can emit a version 2
   archive with MD5 entries that passes the tool's checks but fails to
   load on client 6913. For the menu experiment we packaged the generated
   overlay as a single version 1 archive and checked entry CRCs. Keep
   test packages separate from release artifacts.

   ```powershell
   python -B hideout/pack.py --site "$d/official" --url-file "$d/boot-url.txt" --stock $stock --viewer $viewer --packer $packer --out "$d/trial"
   & $packer --no-progress --single-file --version 1 --output "$d/probe_dir.vpk" "$d/trial/overlay"
   & $packer --no-progress --verify-checksums all "$d/probe_dir.vpk"
   ```

4. Follow the [Hideout check](../../../README.md#hideout-check) with
   `probe_dir.vpk`. Use the active build in the shop. Record the
   current selection so it can be restored. The first note starts setup.
   The page receives the local input through a URL fragment and returns
   the result through the panel title. No translation API is used. There
   is no translation cache. A failed request leaves the original visible.
5. Require a complete Japanese note in the original slot, the matching
   `applied` event, and inference-time GPU activity. Close the game,
   stop the application host and any relay, confirm the boot URL cannot
   serve the app, and start a fresh process with the identical VPK.
   Use another unseen note and verify both the display and zero model
   bytes. `elapsed_ms` spans the first observation of the annotation to
   the label update. Initial polling and the next rendered frame are
   outside this interval. Measure the complete user wait separately.
6. To retire a temporary origin after the test, rebuild with the same
   site and URL, adding `--retire` and using a fresh output directory.
   With the game closed, replace only the test package. After restart
   hover an annotated item once and confirm the `retired` status.
   This removes the test model, verification marker, application cache
   and worker registration for this scope. Restore the prior build,
   close the game and remove only the matching test VPK.

If a test requires a corrected page after a successful model verification,
use a separate directory outside the first service worker's scope on the
same dedicated origin. A matching model URL and verification marker allow
the new page to reuse the file. Record the change of VPK and page. Keep the
corrected VPK identical across the outage test. Retire each test scope
afterward. They share the model, so finish measuring before retiring any.
