# Build Translator

[GameBanana](https://gamebanana.com/mods/758972) · [Player guide](distribution/PLAYER.md)

## Purpose

Read a public build in a chosen language, directly in the shop. Players install
one VPK. Translation runs on their PC. The author keeps control of the build
title, and the game's own item descriptions stay intact.

## Contribute

Small contributions and feedback are welcome, even if you do not write code.

| Area | How to help |
| --- | --- |
| Slang | [Suggest a phrase](distribution/DICTIONARY.md#game-terms-and-slang) and explain how it is used in a build. Include a case where it should stay unchanged. |
| Game terms | Add a clear translation of a recurring English stat or term to the [community dictionary](distribution/dictionary-v1.json). |
| Name aliases | Suggest a spelling of an item, hero or ability using the [alias guide](distribution/DICTIONARY.md#names). |
| Interface translations | Correct or improve the wording in your language in the [UI locale files](distribution/ui). |
| Translation quality | Write a short example of confusing or incorrect advice and include the actual translation and intended meaning. |
| Shop UI and bugs | Describe what is difficult to read or use, or how to reproduce a problem in the shop. |
| Tests and fixes | Improve coverage or correct a problem using the [package checks](distribution/PACKAGE.md). |

Open an [issue](https://github.com/NPJigaK/deadlock-mods/issues) with feedback
or follow the [contribution guide](../../CONTRIBUTING.md) to submit a pull
request. For reports, include the game and mod versions, language pair and
shop view when relevant. Use examples you wrote yourself and keep player
text, real build names, IDs and logs private.

[How to contribute a dictionary change](distribution/DICTIONARY.md).
On beta 10 and later, approved dictionary revisions on main reach players
automatically when the engine is ready and the shop is closed in the Hideout.
Executable changes still need a new release.

## Current status

**[GitHub 0.2.0-beta](https://github.com/NPJigaK/deadlock-mods/releases/tag/build-translator-v0.2.0-beta)** · GitHub prerelease

On GitHub, choose `build-translator-0.2.0-beta.zip` under Assets. This release
includes dictionary revision 2 and uses the same engine as beta 11.

[Install and use the mod](distribution/PLAYER.md) · [Build a ZIP](distribution/PACKAGE.md) ·
[Report a bug](https://github.com/NPJigaK/deadlock-mods/issues) · [Contribute](#contribute)

Install one VPK. The first launch retrieves the engine and a verified
**1.91 GB** Tencent Hy-MT3 1.8B Q8_0 model. Allow extra disk space. A
WebGPU-capable GPU and working browser storage are required. Build text
stays on the PC. The mod checks one public JSON file on GitHub for dictionary
updates. No translation account or external app is required.

Open a build in the Hideout to translate the overview and section text.
Hover over an item to prioritize its note. Click the switch to check the
original before buying, selling or swapping. The game keeps its own
item tooltips. The title stays in the author's language. During a match,
new work stops and saved translations remain available. Read the build
before you play.

- Use the arrow to change the target language. The 102 translation
  targets are independent of the [18 interface locales](distribution/ui).
  Controls follow the game's language and default to English if
  unrecognized. Translation quality and script support vary.
- If the first Public Builds preview has no switch or asks for a new
  selection, choose another row and return. You can keep the equipped build.
- A completed translation can still reverse advice or mistake a name for
  an ordinary word. Long or ambiguous fields may stay in the original.
- DMM removal stops the mod. The browser controls storage cleanup.
  [ADR 0008](../../adrs/0008-bound-build-translator-beta-work-and-storage.md)
  explains the 30-day model expiry request and the beta's limits.

[Beta 11](distribution/PACKAGE.md#beta-11-checks) restores the switch after a
shop redraw and retries interrupted updates. If a tab rebuilds the list
around the same published preview, the mod can redisplay exact matches
from memory while it waits for a distinct selection. An empty section
heading stays empty.

[Beta 10](distribution/PACKAGE.md#beta-10-checks) adds [independent dictionary updates](../../adrs/0009-update-build-translator-dictionaries-independently.md).
It ships with four aliases and English-to-Japanese entries for a weapon
stat and two spellings of a slang phrase. It can restore a saved revision
offline. A [Hideout check](distribution/PACKAGE.md#beta-11-checks) confirmed
that a dictionary change on main reached beta 11 without a VPK update.

[Beta 9](distribution/PACKAGE.md#beta-9-checks) keeps the translated overview
anchored while scrolling a build preview. Full English item, hero and
ability names and [reviewed aliases](distribution/dictionary-v1.json) use
the game UI language even when the prose uses another language. Matching
ignores case and whitespace. Ambiguous words may need a nearby cue.
The [name index](distribution/official_index.py) is built locally. Only the
game needs to supply the localized labels.

[Beta 7 checks](distribution/PACKAGE.md#beta-7-checks) cover scrolling and the
simplified settings menu in a simulated shop. Beta 7 uses the same engine
as beta 6. [Beta 6 checks](distribution/PACKAGE.md#beta-6-checks) cover
automatic storage management in a local browser.
[Beta 5 UI checks](distribution/PACKAGE.md#beta-5-checks) cover the switch
and settings in both Japanese views and full text on hover in the shop.
[Beta 4 layout checks](distribution/PACKAGE.md#beta-4-checks) cover four builds
in the Hideout. [Beta 3 checks](distribution/PACKAGE.md#beta-3-checks) cover
restarting and a private CPU match on the same Windows PC. See the
[listing copy](distribution/GAMEBANANA.md), [engine guide](distribution/runtime/README.md)
and [follow-up tasks](https://github.com/NPJigaK/deadlock-mods/issues/17).

### Short English inputs on a warm model

| Target | Example 1 | Example 2 |
| --- | ---: | ---: |
| Japanese | 398 ms | 438 ms |
| Russian | 372 ms | 475 ms |
| Chinese | 280 ms | 300 ms |
| Portuguese | 375 ms | 369 ms |
| Spanish | 343 ms | 362 ms |
| Thai | 416 ms | 524 ms |
| Korean | 375 ms | 433 ms |

[Method and reproducible examples](evaluation/webgpu/PRIORITY-LATENCY.md).
These are two complete inference calls per target in Chrome on an RTX 3080 Ti
with Deadlock closed. Loading the local model took 4.138 seconds before
warmup. Shop latency also includes game load, queueing and display.
The timings do not measure translation quality.

### Resume work here

Read the player specification and runtime rules together. Treat the dated
results below as evidence about specific experiments. When a decision changes,
update the relevant rule and its evaluation criteria together. Preserve the
original observations, including failed trials.

| Question | Source of truth |
| --- | --- |
| What does the player see, including during setup? | [Player specification](SPECIFICATION.md) and [control states](SPECIFICATION.md#which-control-to-show) |
| When may work run and what survives a transition? | [Runtime rules](RUNTIME.md), starting with [game states](RUNTIME.md#game-states) |
| Why separate these responsibilities? Which earlier ideas changed? | [Architecture and tradeoffs](../../adrs/0003-separate-translation-work-from-game-state-and-display.md) |
| What needs evidence before shipping? | [Evaluation plan](evaluation/README.md), [first checks](evaluation/README.md#first-checks) and [alternatives](evaluation/README.md#alternatives-to-compare) |
| What has actually run? | [Hideout frame and exit checks](#hideout-frame-and-exit-checks), [GPU trials](#webgpu-check-on-deadlock-client-6913) and [CPU baseline](#verified-on-deadlock-client-6911) |
| What may go in a package or this repository? | [Single VPK](../../adrs/0007-distribute-build-translator-as-one-mod.md), [data boundary](../../adrs/0002-separate-private-evaluation-data.md) and [release checks](../../LICENSES/README.md#build-translator-release-checks) |

**Historical evidence below.** The edition split, experimental cleanup
packages and earlier model comparisons describe prototypes. Refer to
the [current package](distribution/PACKAGE.md) for build and verification
steps. Prior experiments do not grant permission for further live tests,
deployment or publication.

### What the prototype demonstrates

The Download prototype can show saved translations with the model
unloaded after a game restart. [Early menu loading](#early-menu-loading)
also let Hy-MT3 finish preparing before the first shop visit on four
restarts. In a [paired Hideout comparison](#paired-menu-comparison),
Hy-MT3 was faster on all eight new notes. Both models still changed
important advice. Neither reached the four-second goal when a full reload
was required. A [desktop meaning comparison](evaluation/webgpu/README.md#check-meaning-against-the-menu-request)
found that targeted hints can clarify duration and improve item names,
but also change the meaning of nearby words. A [follow-up on names and roles](evaluation/webgpu/README.md#check-roles-and-names)
recovered a name that both models had read as a number. Hiding role words
could change who received an effect even when every marker survived.
In a [purchase decision check](evaluation/webgpu/README.md#check-purchase-decisions),
making short English commands explicit helped some known cases but
introduced a timing error on new material. Checks for missing verbs
missed wrong sale targets and flagged valid translations. Both models
remain on hold. The default menu still translates whole notes with the
original request. A local [official name experiment](evaluation/webgpu/README.md#check-official-ui-names)
can supply matching item and ability labels to Hy-MT3. The installed
game supplies these labels separately from the reviewed stat glossary.
In the [Japanese Hideout](#installed-ui-names), raising the limit to
four labels corrected an ability name on a known note. An error about
maintaining an effect remains. Keep the feature opt-in.
Follow the [evaluation plan](evaluation/README.md#candidate-screen).
Production model, runtime and hosting choices remain open.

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

From `modules/build-translator/`, run the request, cache and tooltip tests
with Node.js 24 and Python 3.11 or later. These checks use authored examples
and need no game installation, GPU, npm dependencies or model files.

```sh
node --test evaluation/webgpu/names.test.mjs evaluation/webgpu/hideout/tooltip.test.mjs evaluation/webgpu/hideout/translations.test.mjs
python -B -m unittest discover -s evaluation/webgpu/hideout -p "test_official_names.py"
```

For inference on a development PC, see the [standalone WebGPU setup](evaluation/webgpu/README.md#run).
For a game test, set `DEADLOCK_INSTALL` to your installed Deadlock directory,
set the three variables below and follow the [WebGPU checks](evaluation/webgpu/hideout/README.md).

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

### Earlier local draft

The following commands require the original draft scripts (`build.py`,
`download/build.py`, and `ui/shop-tooltip.test.cjs`). Skip this section
in a fresh checkout. To try that draft, set `$bootUrl` to a dedicated, versioned directory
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

## Desktop check of English shop notes

On December 13, 2026, the standalone harness compared five input variants
on both paired models. The original requests matched the menu for all
41 notes per model. Each model made 134 distinct scored calls. The
20 new English notes were kept separate from nine known examples and
12 authored checks. All results came from local WebGPU after browser
restart with the app server stopped.

On six new notes with a reviewed item name, both models used the expected
Japanese spelling once with the baseline and six times with matching
hints. One model also assigned the name to an unrelated abbreviation.
Both recovered a known duration. A new note preserved the time but
reversed who was hit. Longer instructions sometimes appeared in the
output. An authored contrast between the two teams failed on both
models with the short context. These results do not qualify a language
pair or establish in-game speed. Keep the original note accessible.

## WebGPU check on Deadlock client 6913

### Installed UI names

On December 13, 2026, the [opt-in Hy-MT3 Q8 test](evaluation/webgpu/hideout/README.md#try-installed-ui-names)
used the installed Japanese labels and the ordinary stat glossary.
The test kept the original visible beside a small ring until the full
translation replaced it. With the application host down, two restarts
reused the model and all eight new notes appeared in the shop within
3.542 seconds of pointer movement. Label updates took 0.749–2.505 seconds.
Both repeat visits used the cache, including one across restarts.

Seven notes supplied nine item labels in total. All nine appeared in
the output. The three-label limit excluded a fourth name in one note,
and the ability translation disagreed with its in-game label. Another
note described maintaining an effect as chasing it. Keep this test
separate from the default package. A 113 ms display interval overlapped
one label update. The initial download session also hung on exit.
This single build on one PC cannot establish smoothness or translation
quality. No match was played.

A desktop WebGPU replay used the same note and four new examples
with four names each. Increasing the limit from three to four raised
exact label matches from 17 of 20 to 20 of 20. Median warm generation
took 1.117 and 1.130 seconds respectively across two passes. Three
controls with fewer names kept identical translations, including an
incorrect wait condition. Check meaning separately from label spelling.

### Hideout frame and exit checks

In a [five-condition comparison](evaluation/webgpu/hideout/README.md#compare-frame-intervals-and-shutdown)
on December 13, 2026, the same Japanese shop showed all four official
names in the mixed note, including the previously missed ability.
With the application host down, the two known notes took 2.160 and
3.687 seconds from pointer movement to label update on a cache miss.
Both were visible by 3.755 seconds. On restart the same VPK served
both from cache in 207 and 136 ms. Preparation finished before entry.
The one-name control still mistranslated how to maintain an effect.

All five runs exited normally in 2.607–2.811 seconds. The separate
download also exited normally. The earlier hang remains unexplained.
A roughly 350 ms startup interval also occurred without the trial.
Neither new label update had a display interval over 12 ms within
100 ms on either side. One 83 ms interval during generation also
showed up in UI timing. The earlier 113 ms interval did not have a
matching UI pause. Repeat with independent capture before attributing
stalls to translation. These are single-PC observations in the Hideout.

The comparison exposed a ring that could remain visible without an
active timer. A follow-up with the reset in place showed no lingering
ring on either cache hit. A third, uncached note showed the ring over
the original and cleared it when the full translation appeared.

### Early menu loading

On December 13, 2026, the [Hy-MT3 1.8B Q8_0 check](evaluation/webgpu/hideout/README.md#check-the-first-note-after-launch)
used the original menu request and a verified local model. With the
application host and relay down, the dashboard prepared all 33 layers
on WebGPU before the shop opened on each of four game restarts. No
additional model bytes were fetched. We saw no unfinished setup at
first hover, so a slower start could still miss the four-second goal.

Four different uncached English notes reached the Japanese label in
1.212–2.105 seconds from the start of pointer movement. Three had a
separate screen observation showing the full text within 3.608 seconds.
The first run lacked a timed screen check within four seconds. A small
ring appeared beside the original while waiting. Returning to cached
text needed no new inference. These observations cover a single PC,
one build and the Hideout only.

The longest frame intervals around startup were 358–380 ms with the
translator and 355–379 ms in two control launches. First translations
had no frame over 31 ms between input and label update. Two runs had
longer stalls after the update, up to 312 ms. Their cause is unresolved.
Item names and the meaning of maintaining an effect still need work.
Keep Hy-MT3 as the performance baseline only.

### Paired menu comparison

On December 13, 2026, we [ran both candidates](evaluation/webgpu/hideout/README.md#compare-two-models-in-the-hideout)
with the same WebGPU runtime, model lifecycle and cache policy. The
application host was down. Each model used its own verified file and
translation store. We reversed model order for the second group.

| Hideout observation | PLaMo 3 Translate 8B Q4_K_M | Hy-MT3 1.8B Q8_0 |
| --- | ---: | ---: |
| Load from local storage, two runs | 32.128 / 36.883 s | 3.626 / 4.269 s |
| Resume to first label, including load | 38.454 / 43.760 s | 6.389 / 6.779 s |
| Longest frame during load | 1295 / 1080 ms | 51 / 37 ms |
| Median of six fresh notes with the model ready | 4.696 s | 1.733 s |
| Label updates within four seconds with the model ready | 2 of 6 | 6 of 6 |
| Three cache hits including one across restarts | 11–16 ms | 17–22 ms |

Both PLaMo loads included multiple frames over half a second. Neither
Hy-MT3 load had a frame over 100 ms. A separate 30-second observation with
the setup dashboard idle also had occasional long frames, up to 345 ms.
The timing association does not identify a single cause. No match was
played. These are two observations per model on one PC and one English
build. The first label starts at simulated resumption. Warm times start
at script detection. Both end at label update, before final presentation.

Hy-MT3 turned advice about countering a status effect into inflicting it.
Both models confused an upgrade name with a state. In a separate repeat
of a known failure, PLaMo again changed a duration to an interval. Keep
both models on hold and use different builds for blind testing.

### Saved translations and simulated menu return

On December 13, 2026, the [cache experiment](evaluation/webgpu/hideout/README.md#simulate-match-entry-in-the-hideout)
reused a note in 14 ms after unloading PLaMo. After a full game restart
with the application server and relay down, two saved notes appeared in
132 and 33 ms. The menu had not loaded the model. Neither hit submitted
inference work. The cache depends on the browser retaining the same origin.

An unseen note kept its English text and pause message. After the simulated
18-second pause the message changed to a progress indicator. The Japanese
text replaced the original in place without another hover. The model loader
reused the verified file and fetched zero model bytes. Setup took 28.759 s
and inference took 11.287 s. From the first detected hover to the label
update, including the pause, it took 58.087 s. Detection and final screen
presentation add time outside the measurement.

On this PC the longest measured frame during reload was 1.023 s. For the
same tooltip held open for 30 seconds, the median frame time was 7.12 ms
without the translator and 7.06 ms using the saved translation. There were
one and five frames over 33.33 ms respectively. These single observations
in the Hideout cannot establish match performance. No match was entered.

One translation changed a duration into a repeat interval. The saved
translation repeated that error. Use the [timing examples](evaluation/webgpu/README.md#review-short-purchase-notes)
alongside fresh, longer inputs. Keep both candidates on quality hold.
The desktop test covers one changed note beside an unchanged one. The
game test did not edit any build.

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
the first observed note arrived after preparation. That earlier experiment
did not measure a hover during preparation. A timer triggered the
release in the Hideout. The test did not cover a match,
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
translation in the game's tooltip. For broader checks, follow the
[evaluation plan](evaluation/README.md). Label simulations separately from
observed game behavior.
