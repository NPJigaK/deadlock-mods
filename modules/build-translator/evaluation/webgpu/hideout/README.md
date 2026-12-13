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
time for reuse. A changed timestamp triggers a digest check.
The reuse marker is a performance shortcut for this experiment. Storage
can be evicted. A missing or partial file can restart a transfer from the
menu in either two-panel experiment. A tooltip cannot start a transfer.
The original tooltip-only Q8 control still refuses a replacement download
after a controlled restart.

### PLaMo menu preparation

To test the two-panel experiment, use the same pinned dependencies and
the `plamo-8` file from [models.json](../models.json). Allow additional
space for a temporary 5,280,445,728-byte copy of the model. The following
commands run locally. No public endpoint or game installation is needed.

```powershell
node --test hideout/translations.test.mjs hideout/tooltip.test.mjs
node hideout/stage.mjs "$d/menu" "$d/node_modules" "$d/llama-license.txt" loopback plamo-8
node hideout/verify-menu.mjs "$d/menu" .local/models/plamo-3-translate-8b-Q4_K_M.gguf
node hideout/stage.mjs "$d/hy-menu" "$d/node_modules" "$d/llama-license.txt" loopback hy-q8-menu
node hideout/verify-menu.mjs "$d/hy-menu" .local/models/Hy-MT3-1.8B-Q8_0.gguf
```

The menu owns the model. It keeps the browser lock even when the model is
unloaded. A disposable frame contains the loader and inference workers.
On a simulated match start the menu stops accepting new inference jobs,
answers outstanding requests with a pause, aborts the transfer and removes
the frame. Returning to the menu starts a fresh load from the verified
file. The prompt uses the short game context and only matching
[trial terms](../trial-terms.json).

Each tooltip checks [the local translation cache](translations.js) before
contacting the menu. Only complete generations ending in `stop` are stored.
Cache Storage holds the translation under the SHA-256 of the edition,
model digest, inference settings and exact model request including target,
input, instructions and matched terms. The synthetic URL is only a storage
key. The app never sends it over HTTP. Build, author, order and the shell
lock are irrelevant. An edit to a single note misses just that key.
A new origin cannot see this cache. Use a dedicated origin for each test
and keep it identical for the entire restart check.

The browser driver interrupts a local model transfer, requests the whole
unverified file again and checks the complete download and model setup.
It then closes the server and starts the same profile offline with
the model unloaded. It checks a repeat, an edited note, an unchanged
neighbor, a hit while a miss is waiting, cancellation during generation
and loading, and independent replies when two tooltips use the same ID.
It also checks the source fallback when the engine owner disappears
and the notification when a replacement starts preparing. A note still
open at that point can retry. The tooltip tests exercise this condition
without sending any player text to the browser driver.
The timing controls clear only the disposable profile's translation
store before each reload to prevent hits on the repeated note.

In the `preparation` rows, `offset` is the requested delay after observing
the load stage, in milliseconds, or `ready` for a completed load.
`fromObservationMs` is the actual delay. Use `stage` to see whether loading
was still in progress. `elapsedMs` includes the browser request, pending
setup, inference and response polling. This fixed-order check gives one
observation per load and does not measure an in-game hover.

### Check the first note after launch

Use the menu variant below with the tools and variables from the
[module setup](../../../README.md#development). Use a fresh dedicated
origin and a new output directory for each package. Keep the generated
files local. Expose only the staged application under its generated
path on an approved temporary HTTPS endpoint.

```powershell
node hideout/stage.mjs "$d/early" "$d/node_modules" "$d/llama-license.txt" official hy-q8-menu
node hideout/server.mjs "$d/early" "$d/early-loopback.txt"
```

Verify the eleven public files and headers against the stage. Confirm
requests for models and VPKs fail. Save the full HTTPS directory URL
with its trailing slash in `$d/early-url.txt`. In a second shell run

```powershell
$tools = @('--stock', $stock, '--viewer', $viewer, '--packer', $packer)
$site = @('--site', "$d/early", '--url-file', "$d/early-url.txt")
foreach ($action in 'seed', 'prepare', 'retire') {
    python -B hideout/pack-menu.py @tools @site --action $action --out "$d/early-$action"
    if ($LASTEXITCODE) { throw "Failed to build $action" }
}
```

1. Record the original build and add-ons. Capture control launches
   without the test VPK using the same settings. Stay in the Hideout.
   Select an annotated build. Change the test slot only with the game
   closed and verify package hashes before replacing any test file.
2. Use `seed` once. Require `seeded` and the expected byte count after
   verification of the official Tencent download. Stop both host and
   relay and confirm the URL no longer serves the application.
3. Restart with `prepare` for each first-use observation. Open the shop
   without waiting for a ready signal. Hold a different uncached note
   on each restart. Record dashboard start, `prepared`, shop entry,
   pointer movement, label update and the first observation of the
   complete translation. Include any remaining setup. Require retained
   weights, zero model bytes, `route=menu`, GPU work and a visible result.
   Revisit a previous note, then check for `route=cache` and zero work.
4. Report the clock boundaries. A screen check bounds the wait if
   the full translation is visible. Neither `applied` nor `displayed`
   timestamps the first rendered frame. Compare frame intervals across
   the same startup window with and without the VPK. Include stalls that
   cross a load boundary and report post-update stalls separately.
5. Restore the active build. Run `retire` once, require `retired`, quit
   and remove only the verified trial VPK. Check the other add-ons and
   configuration against the pre-test inventory.

The [tooltip](tooltip.js) keeps the original visible until the full
translation arrives. A request still pending after about 180 ms shows
a rotating ring in the upper right. The source reserves room so the
ring adds no row. There is no known final token count for a percentage.
Fast cache hits finish before the delay. The `BT-Note-Progress` events
record indicator changes without note text. Check timers, pauses, stale
answers and teardown with `node --test hideout/tooltip.test.mjs`.

### Try installed UI names

This opt-in test requires a newly staged `hy-q8-menu` application.
The packer rejects older stages that accept only three labels.
Use the variables from the launch check above and substitute this
package for its prepare package. The seed and retire steps are unchanged.

```powershell
python -B hideout/pack-menu.py @tools @site --action prepare --official-names --out "$d/early-names"
```

The local test VPK embeds English labels and identifiers from the
installed game. Keep it out of Git and distribution. No table goes
into the staged application. The tooltip calls `$.Localize` on
matching identifiers when it issues a request. It sends the original
text and up to four label pairs in the URL fragment. The browser
removes the fragment and uses the same final request for cache lookup
and generation. A different matched target label changes the cache key.

Only exact, case-sensitive multiword English labels with supported
punctuation and word boundaries qualify. Prefer longer matches and
skip ambiguous names, missing labels and abbreviations. If a fourth
label exceeds the 1,000-character encoded fragment limit, try the
previous three. If those also exceed the limit, use the plain note.
Never shorten the source to fit. The manual
[term list](../trial-terms.json) still handles recurring, reviewed
stat and currency translations in the target language. Do not copy
game tables into that list or infer an expansion for a short name.

For each completed request, compare the visible tooltip with the
native labels. When the tooltip includes names, its `BT-Note` result
reports `hints` (pairs accepted by the browser after filtering unsafe
characters) and `found` (non-overlapping target
strings in the result, longest first). These counters do not log text.
They cannot detect omitted hints, wrong references or glossary echoes.
List the names in the source separately before scoring a note.

The [first Japanese UI run](../../../README.md#installed-ui-names)
used three labels. The [four-label follow-up](../../../README.md#hideout-frame-and-exit-checks)
covered a mixed item and ability note on a miss and on a cache hit
after restart. Repeat with the English UI and independent examples
before general use. Check for omissions and compare frame intervals
around the label update with the default package.

### Compare frame intervals and shutdown

Use the same four-label menu stage for the whole comparison. Build
the two extra packages locally before installing the trial. Keep the
same game settings, selected build, note order and exit path.

```powershell
foreach ($control in 'ui', 'idle') {
    python -B hideout/pack-menu.py @tools @site --action prepare --official-names --control $control --out "$d/early-$control"
    if ($LASTEXITCODE) { throw "Failed to build $control" }
}
```

| Run | Package | Required evidence |
| --- | --- | --- |
| A | No trial VPK | Original annotations |
| B | `--control ui` | Browser released, original annotations |
| C | `--control idle` | Retained model prepared, original annotations |
| E | `prepare --official-names` | Fresh menu replies with GPU work |
| D | Same VPK after restarting | Cache replies with zero dispatches |

Run A after choosing the build. Time the one-time seed separately.
Stop the host and relay before B through D. B and C record only the
time and length of each observed annotation in `BT-Control`. They do
not forward text or request translations. Use `start` for the first
observation, including visits shorter than browser startup.
Run E before D to populate
the cache. Confirm both notes and the indicator state on screen.

Capture displayed intervals for the game process and align the trace
clock with the millisecond timestamps. Separate intervals already in
progress at `loadAt` from those starting before `loadedAt` during the
load. Compare identical windows after opening the shop and moving the
pointer. Check generation (`inferenceAt` to `finishedAt`) separately
from the 100 ms on either side of the label update. Use the menu's
`served` times if the user has moved on. A processed request may
never reach the label. Count each generation once. Cross-check unusual
display intervals against `BT-Gap`, which records the end time, span,
tick count, longest tick and count above 33 ms in each UI window.
Keep disagreements visible. An overlap alone
cannot establish the cause of a stall. Report interrupted runs separately.
Measure from quit confirmation through engine shutdown to process exit.
Record the exit code and any timeout. Restore and retire as above.

### Simulate match entry in the Hideout

These steps use the menu probe only. Follow the [module setup](../../../README.md#development)
to set `$stock`, `$viewer` and `$packer`. Use new output directories.
Stage with the same dependencies as the browser check. Serve the generated
files on an approved, dedicated HTTPS origin. The [server](server.mjs)
serves only the eleven allowed files when invoked directly. Never forward
a local model server. Keep all URLs, game files and generated packages local.

```powershell
node hideout/stage.mjs "$d/pfn" "$d/node_modules" "$d/llama-license.txt" official plamo-8
node hideout/server.mjs "$d/pfn" "$d/loopback-url.txt"
```

Save the approved HTTPS directory URL including its trailing slash in a
local file named `boot-url.txt` under `$d`. Verify every response against
the stage before installing. In a second shell with the same variables run

```powershell
python -B hideout/pack-menu.py --action simulate --site "$d/pfn" --url-file "$d/boot-url.txt" --stock $stock --viewer $viewer --packer $packer --out "$d/trial-menu"
python -B hideout/pack-menu.py --action retire --site "$d/pfn" --url-file "$d/boot-url.txt" --stock $stock --viewer $viewer --packer $packer --out "$d/retire-menu"
```

1. Record the active build, add-on slot and trial VPK hash. With the game
   closed install only `trial-menu/test_dir.vpk`. Do not enter matchmaking.
   Use an English build with several annotated shop items. The first
   `simulate` boot prepares the model from PFN. Leave two different notes
   visible in turn until each finishes. Confirm `route=menu`, GPU work,
   successful storage and a `displayed` acknowledgment for each. A result
   saved after the cursor has left the item does not count.
2. Eight seconds after the second acknowledgment the dashboard simulates
   match entry. Confirm `released`. Reopen one of the notes. Expect
   `route=cache` and no inference. An unseen note keeps the original
   visible with the pause explanation. The first paused miss schedules
   a simulated return after 18 seconds. Keep hovering to check automatic
   retry. This scenario runs once per launch. The `prepare` action omits
   these scheduled transitions.
3. Stop the host and relay, verify the URL is unavailable, quit and
   relaunch with the same VPK. A controlled `simulate` boot starts
   cache-only. Repeat the hit and try a different, unseen note. After
   return require retained model data, zero model bytes and a complete
   translation in the original slot. Record cache hits and misses separately.
4. Restore the prior build. With the game closed switch only the test
   package to `retire-menu/test_dir.vpk`. Confirm `retired` at the next
   dashboard start. Retirement removes this model, marker, note store,
   shell and service worker. Quit and remove the matching test VPK.

The [dashboard](menu.js) logs phase changes. The [tooltip](tooltip.js)
logs counts and elapsed milliseconds without the note. A retry measures
from the resume notification. Also record the whole pause separately.
The `released` event measures synchronous cancellation and frame removal
in `detachMs`. Measure RAM and GPU memory independently because workers
and driver allocations can outlive the frame.
The initial polling interval and final frame presentation fall outside
label time. The probe accepts whole notes up to 1,000 URI-encoded
characters. Longer fields remain in the original. The status text is
Japanese for this experiment. No real match detection is implemented.

### Compare two models in the Hideout

Use the dependencies, tools and HTTPS precautions above. Start with a
fresh directory and origin. Reserve space for both models. The two sites
use the same engine, menu, note cache policy, game context, term selection
and decoding settings. Each uses its native prompt format. Model digests
separate the note stores. Use `hy-q8-menu` for this test. The default
`hy-q8` still runs the earlier tooltip-only control.

```powershell
node hideout/stage.mjs "$d/a" "$d/node_modules" "$d/llama-license.txt" official plamo-8
node hideout/stage.mjs "$d/b" "$d/node_modules" "$d/llama-license.txt" official hy-q8-menu
node hideout/server.mjs "$d/a" "$d/pair-url.txt" "$d/b"
```

Keep the generated URL prefix. Serve the two sibling directories at
`a/` and `b/` under that prefix on the same dedicated HTTPS origin. Save
their full HTTPS directory URLs with trailing slashes in `a.txt` and
`b.txt` under `$d`. Verify each site's eleven files and headers and
confirm the server cannot serve a GGUF or VPK. In a second shell run

```powershell
$common = @('--stock', $stock, '--viewer', $viewer, '--packer', $packer)
$a = @('--site', "$d/a", '--url-file', "$d/a.txt")
$b = @('--site', "$d/b", '--url-file', "$d/b.txt")
python -B hideout/pack-menu.py @common @a --companion "$d/b" "$d/b.txt" --action seed --out "$d/seed"
python -B hideout/pack-menu.py @common @a --action simulate --out "$d/test-a"
python -B hideout/pack-menu.py @common @b --action simulate --out "$d/test-b"
python -B hideout/pack-menu.py @common @a --companion "$d/b" "$d/b.txt" --action retire --out "$d/retire"
```

1. Follow the same install and restore rules as the single-site check.
   Start with the seed VPK. It verifies each model in series without
   loading it for inference. Require `seeded` in slots 1 and 2. Stop the
   host and relay and verify both endpoints are down before measuring.
2. Choose two disjoint groups of unused notes before translating. Use
   four fresh game processes in order A1, B1, B2, A2. Hold the same
   shop view and item order within each group. Start each run in
   `released`, hover the first note before the simulated pause ends,
   and let it retry in place. Record both the full wait and the wait
   since resumption. Check `prepared` for retained weights and zero
   downloaded bytes. Then measure new notes with the model ready.
3. Confirm `applied`, `route=menu` and GPU work. Pair exact sources
   using `sample`, the first 80 bits of SHA-256 over the origin, a NUL
   and the UTF-8 source. Keep these temporary labels local. They cannot
   identify notes across origins. Revisit an item within a run and one
   from the previous run of the same model. Require `route=cache` and
   zero dispatches and submissions. Keep known regressions separate.
4. For loading stalls compare game frame intervals from `load` to
   `prepared` against the seconds before resumption and the same view
   without inference. Match clocks to the game process before joining
   traces. Check the longest frames and counts above 100 ms as well as
   percentiles. Compare the first inference and warm hovers separately.
5. Restore the original selection. Run the paired retirement VPK and
   require `retired` in **both** slots. Close the game and remove only
   the matching trial package. Keep traces and text outside Git.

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

The earlier tooltip-only Q8 adapter remains a local draft. It requires the module's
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
