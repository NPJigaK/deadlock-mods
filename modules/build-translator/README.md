# Build Translator

## Purpose

Read a public build in a chosen language, directly in the shop. Players install
one VPK. Translation runs on their PC. The author keeps control of the build
title, and the game's own item descriptions stay intact.

## Current status

The repository records the design and the results of a local English-to-Japanese
prototype. There is no release package. The local prototype source is pending
review. Its behavior and the first-release requirements differ.

| To resume work | Start here |
| --- | --- |
| Understand the player experience and scheduling | [First-release specification](SPECIFICATION.md) |
| Compare models, measure first use, or simulate matchmaking | [Evaluation plan](evaluation/README.md) |
| Check what ran in the game | [Current GPU experiment](#webgpu-check-on-deadlock-client-6913) and [earlier CPU result](#verified-on-deadlock-client-6911) |
| Review the constraints on packaging and data | [Editions](../../adrs/0001-package-build-translator-editions-separately.md) and [evaluation data](../../adrs/0002-separate-private-evaluation-data.md) |

The Download prototype has translated new notes in the Hideout after
two restarts with its application host down. Preparing a large model in
the menu worked, but loading it on the next hover after release took
over 30 seconds. Next, measure a hover that overlaps preparation, test
menu return and review purchase advice on fresh examples. Follow the
[evaluation plan](evaluation/README.md#candidate-screen). Production model,
runtime and hosting choices remain open.

## Entry points

The Download VPK opens a static page in the game's HTML panel. The Q8
and PLaMo experiments run binary GGUF models with wllama and WebGPU in a browser
worker. The earlier CPU baseline used Bergamot WebAssembly. Panorama reads the
author's note from the game's label and displays the worker's reply in a
separate label in the same tooltip slot. Keeping the native label bound lets
the game update the source when the player hovers another item.
The earlier pure JavaScript experiment is retired. A future bundled
edition needs a way to load binary weights and an
inference runtime from a VPK. See the [packaging decision](../../adrs/0001-package-build-translator-editions-separately.md).

## Development

The following commands describe the original local experiment. They require
the draft scripts (`build.py`, `download/build.py`, and `ui/shop-tooltip.test.cjs`).
If they are absent, use the specification and evaluation plan for design work.
Run from `modules/build-translator/` with `DEADLOCK_INSTALL` pointing to the
installed Deadlock directory.

Use Python 3.11+, Node.js 24, Source 2 Viewer CLI 21.2 and VPKEdit CLI. The
tooling extracts the original shop tooltip layout from the installed client.
Supply the paths to the two executables if they are outside `PATH`.
[Source 2 Viewer releases](https://github.com/ValveResourceFormat/ValveResourceFormat/releases/tag/21.2)
and [VPKEdit releases](https://github.com/craftablescience/VPKEdit/releases/tag/v5.0.0.4).

```powershell
$stock = Join-Path $env:DEADLOCK_INSTALL 'game/citadel/pak01_dir.vpk'
$viewer = (Get-Command Source2Viewer-CLI).Source
$packer = (Get-Command vpkeditcli).Source
```

To build the download edition, set `$bootUrl` to a dedicated, versioned directory
on your static site. Host the contents of `out/download/site/` at that exact URL.
For Deadlock, use HTTPS with a certificate that the embedded browser accepts.
The `--allow-loopback-http` option is for standalone browser development.

```powershell
python -B download/build.py --boot-url $bootUrl --out out/download
python -B build.py download --stock-vpk $stock --source2viewer $viewer --vpkedit $packer
node ui/shop-tooltip.test.cjs
```

The download archive is created at `out/download/build_translator_download_dir.vpk`.
The build checks its entry and archive checksums. The local draft's
`download/README.md` describes the upstream assets and the browser restart test.

## Hideout check

1. With Deadlock closed, place a single test VPK in a free add-on slot. Record
   its name and SHA-256 so the same test file can be removed afterward.
2. In the Hideout, open the shop, select a public build with an English
   author-written note, and choose **Use Build**. Hover its item in the active shop.
   Compare the note in the stock tooltip before and after inference.
   The game's localized item names and purchase-rate
   statistics are separate fields.
3. After the first in-place translation, fully quit the game, make the
   distribution origin unavailable, and relaunch with the same VPK installed.
   Hover a different English note this edition has never translated. Check its
   visible Japanese output with the distribution origin still unavailable.

## WebGPU check on Deadlock client 6913

### PLaMo 3 Translate 8B with menu preparation

On December 13, 2026, the [two-panel experiment](evaluation/webgpu/hideout/README.md#plamo-menu-preparation)
prepared PFN's 5,280,445,728-byte Q4_K_M model in the menu. The first
setup took about 189 seconds including download, SHA-256 verification
and loading. Two fresh game processes then reused the application and
model with the application host and relay stopped. Each downloaded zero
model bytes. Steam stayed online and access to PFN was not blocked.

Five previously unseen English notes appeared in Japanese in the original
shop tooltip across those restarts. Four with the model ready took
1.739–2.685 seconds. One after an experimental unload took 33.456 seconds,
including 32.085 seconds of preparation. Repeating it with the model
loaded took 0.835 seconds. All were computed locally without a translation
cache. These times start at script observation and end at label update.
They exclude the initial hover detection interval and screen presentation.

Menu preparation took 12.093 and 13.116 seconds on restart. In both cases
the first observed note arrived after preparation. The four-second target
with preparation still in progress remains unverified. The experiment
released the model on a timer in the Hideout. It did not test a match,
post-match return, or a production scheduler. Some priority and late-game
instructions were ambiguous in Japanese. No model or language pair has
passed the quality checks.

### Hy-MT3 1.8B Q8 with setup on demand

On December 12, 2026, the [Q8 experiment](evaluation/webgpu/hideout/README.md)
translated public-build notes from English to Japanese in the original
shop tooltip. A temporary HTTPS host served only the page and runtime.
The embedded browser fetched the 1,908,528,448-byte Hy-MT3 1.8B Q8_0 GGUF
directly from Tencent's pinned repository and verified its SHA-256.
The first load failed. After adding support for the older adapter API
in the inference worker, the revised app reused the same verified file.
The worker reported 33 of 33 layers on WebGPU and submitted compute work
on an NVIDIA RTX 3080 Ti. The runtime also reported CPU assignments.

With the app host and relay stopped, a fresh game process using the
identical revised VPK translated three previously unseen notes in place.
The service worker served the app locally. The model loader downloaded
zero bytes and the prototype had no translation cache. Steam stayed
online. The test did not block the model repository. Browser storage was
best-effort and can be evicted.

After restart the first note, a repeat used as a control, took 4.477 s
from script observation to label update. This exceeds the four-second
goal even before initial polling and rendering. The three fresh notes
then took 0.512, 1.215 and 0.759 s with the model loaded. These are
individual observations on one PC. One output omitted examples of
opponents and another interpreted an ambiguous number as a quantity.
The two experiments used different models and notes. Their timings cannot
isolate the effect of preparing in the menu.

## Verified on Deadlock client 6911

On December 12, 2026, the download edition translated English item notes in
the Japanese Hideout shop using a public build. The embedded
browser fetched 54,662,259 bytes of pinned model and runtime assets from a
temporary public HTTPS endpoint. Moving from Healbane to Rapid Rounds showed
each item's own translation.

After the distribution server and its public endpoint went offline, Deadlock
was fully restarted with the same VPK. Swift Striker and Sprint Boots each
had an English note the prototype had never translated. Both appeared in
Japanese in the original note slot. The engine verified its cached assets
and reported zero downloaded bytes for each translation. Steam remained
online. Browser storage was best-effort, so a future cache eviction would
require the origin again.

Bergamot ran inference in a WebAssembly SIMD worker using binary model
weights. The same embedded browser also created a WebGL2 context and ran a
WebGPU compute shader that returned 42. The fully bundled VPK still
needs a game test. The baseline confused
fire rate with general speed and widened advice against one category of items
into advice against buying any items.

## Constraints

Develop this module independently. Use the current game UI and upstream
inference projects as references. Exclude legacy translator projects and
other mods from implementation research.

An archive checksum verifies packaging. A browser-only test exercises the engine
and persistent browser storage. The in-game acceptance check requires a visible
translation in the game's tooltip. Translation quality comparisons, favorite-build
prefetch and match performance measurements follow the Hideout milestone.
