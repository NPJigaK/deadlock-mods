# Build a player candidate

This package targets one VPK with automatic first-use setup. The browser
[engine build](runtime/README.md) runs without the game. A player ZIP requires
a local Deadlock installation. Keep stock game files and generated packages
off the deployment runner.

From the Build Translator module root, use Python 3.11+, Node.js 24 and
[Source 2 Viewer CLI 21.2](https://github.com/ValveResourceFormat/ValveResourceFormat/releases/tag/21.2).
Set `DEADLOCK_INSTALL` to the game installation and `BT_ENGINE_ORIGIN` to
the approved HTTPS origin. Do not include the version path. With the
corresponding engine already live, run

```powershell
npm ci --prefix distribution/runtime --no-fund --no-audit --ignore-scripts
python -B -m unittest discover -s distribution -p 'test_*.py'
$tests = (Get-ChildItem distribution -Recurse -Filter '*.test.mjs' | Where-Object FullName -NotMatch 'node_modules').FullName
node --test @tests
if (-not $env:BT_ENGINE_ORIGIN) { throw 'Set the production engine origin first' }
$stock = Join-Path $env:DEADLOCK_INSTALL 'game/citadel/pak01_dir.vpk'
$viewer = (Get-Command Source2Viewer-CLI).Source
python -B distribution/build.py --stock $stock --viewer $viewer --packages distribution/runtime/node_modules --llama-license distribution/runtime/llama-license.txt --origin $env:BT_ENGINE_ORIGIN --verify-live --out out/candidate
```

Use a new output directory. The builder rejects mismatched site contents,
unexpected redirects and incorrect MIME types. It verifies VPK checksums,
re-extracts its three entries and compares each size and SHA-256.
The player ZIP contains one VPK, the [guide](PLAYER.md), text sources and
notices. Only the static site belongs on the engine origin. Keep the local
manifest to compare independently built copies. The `published` field
refers to the player package. `httpsVerified` reports the site check.

Build against the installed game and its English localization files from
the same client. The [index builder](official_index.py) reads item and
hero definitions and signature ability slots. The HUD receives normalized
name fingerprints, resource tokens and kinds. It looks up display labels
through the running game. No extracted language tables enter the source
tree or engine site. Review the `officialNames` counts in the manifest
when updating the client. Rebuild after additions or English name changes.

## Contribute a name alias

Edit `aliases` in [dictionary-v1.json](dictionary-v1.json) and increase the
revision. Follow the [dictionary guide](DICTIONARY.md) to open a
[pull request](../../../CONTRIBUTING.md). Keep one object per line, sorted
by alias.

```json
{"kind": "item", "alias": "T Pulse", "official": "Torment Pulse"}
```

Use `item`, `hero` or `ability` and the complete English name from the
game. Pick only close spellings with a clear identity. In the PR, include
an example you wrote and a similar phrase that should stay unchanged.
Leave out player text, build IDs, logs, localized labels and game files.

Case and whitespace already match automatically. Punctuation matters.
Avoid initials, isolated fragments, ordinary phrases and guesses. A
reviewer checks the meaning. The builder rejects duplicate normalized
keys, collisions with reserved or official names, missing or ambiguous
targets, alias chains and kind mismatches. Check `nameAliases` in the
manifest after rebuilding. The HUD resolves each accepted spelling
through the same resource token as the full name. From beta 10 onward,
compatible data changes on main can reach an existing VPK automatically.
New stock identities and matcher changes still require a VPK update.

From the module root, check the file and matcher without installing the
game. A maintainer still needs to verify each target against the actual
client before packaging.

```powershell
python -B -m unittest discover -s distribution -p 'test_official_index.py'
node --test distribution/hud/hud.test.mjs
```

## Candidate checks

For an offline inventory preview omit both `--origin` and `--verify-live`.
The resulting UNCONFIGURED archive cannot run translations. Never distribute it.
A verified candidate is still subject to live compatibility, removal and
[component checks](../../../LICENSES/README.md#build-translator-release-checks).
This build does not install into the game or publish to a mod listing.

## Hideout checks

**First candidate.** On December 17, 2026, the local
`0.1.0-beta.1` ZIP installed through DMM with three other mods enabled.
In Deadlock 6913 the Japanese Hideout showed setup progress, translated
an item note, headings and an overview, and allowed switching to the
original and back. After a normal restart the same model and previous
translations were available. New notes and another public preview also
translated. The site stayed online. This check covered one setup and
two sessions. It did not verify match behavior or language quality.

The first Public Builds visit in both sessions marked a different build
active and hid the translation controls. Selecting a different entry
recovered once. In the other session, closing and reopening the build
browser was necessary. The actual sequence of panel updates is unknown.

The local `0.1.0-beta.2` changes the HUD only. The
[synthetic preview tests](hud/integration.test.mjs) cover a new row
title appearing over the equipped detail for one observation before the
game replaces the row and adds the active badge. Neither automatic
panel can show a translation. Check that the next distinct selection
can use its own saved results and that a late response, conflicting
identity or disappearing description cannot authorize another row.
An item note still needs independent ownership evidence.

**Manual recovery passed on this setup.** With the first candidate
disabled, DMM loaded `0.1.0-beta.2` in three Hideout sessions on the
same day. Each time, My Builds showed the equipped build. The first
visit to Public Builds still marked another build active and hid the
controls. After the list settled, selecting a different row once restored
the controls and that row's saved overview in all three sessions. No
reopen or change of equipped build was needed. In the third session,
selecting the initial row again also allowed its overview to translate.

For a cache check, translate a new overview, turn off new translations
in practice and restart. With the switch still off, the saved overview
and an older item note appeared. A different, uncached overview stayed
in English until practice translation was turned back on. It translated
in place and was available after the next restart. The model retained
its size, hash and write time. The site stayed online.

Repeat this sequence after UI changes. Check the automatic preview
separately from the first manual selection. Stop release if the manual
selection requires reopening the browser or displays another row's text.
These observations cover one configuration and do not establish offline
startup, match behavior, translation quality or release readiness.

## Beta 3 checks

On December 18, 2026 the player ZIP for `0.1.0-beta.3` contained one
224,390-byte VPK and 35 text files. Only rename the outer ZIP for upload.
Do not upload the engine archive, deployment manifest or a local preview.

| Artifact | SHA-256 |
| --- | --- |
| Build-Translator-0.1.0-beta.3.zip | `aa3d7c1aada8301b390af9cf6929a0e13b3f42ac78cd2c38bb36697ae703aeca` |
| Installed VPK | `00ad5f126840c63be210142584342df17bf83daef31c49cf773600f71990e484` |

The DMM test ZIP had an internal verification reminder at the start of
its guide. The final ZIP omits that reminder after HTTPS verification.
All 35 other entries matched by size and SHA-256, including the installed
VPK. Both the
current and previous engine directories passed size, content type and
SHA-256 checks over HTTPS for all 19 files each. The running package used
the newer directory. No VPK or model is hosted on the engine origin.

On one Windows PC with Deadlock 6913, a Japanese UI, a 144 FPS cap and
three other enabled mods, check the following when reproducing the test.

1. Open Public Builds in the Hideout. The controls appeared on the first
   visit on both launches. Select a different row without equipping it.
   Check the overview against Original, then switch back. One negative
   purchase instruction retained its negation and the game's item label.
2. In a private CPU match, the saved Japanese overview remained available.
   A different, uncached overview stayed in English. Returning to the
   Hideout and opening that preview produced a full translation. Some
   terms stayed in English. One hero name elsewhere became a common noun.
3. Turn off new translations during practice and restart. The setting
   stayed off. The newly saved overview and headings appeared again.
   Re-enable new translations and select another build. Its overview
   translated and the setting showed ON. The model retained its byte
   count, digest and write time. Both sessions exited normally.

These are observations with a previously installed model and the site
online. They do not establish an initial download on a clean machine,
a full offline game restart, an exact expiry time, a frame-time improvement
or translation quality across languages. The [timing screen](../evaluation/webgpu/PRIORITY-LATENCY.md)
uses authored examples with the game closed. Keep uncertain previews,
translation errors and timing limitations visible in the [listing](GAMEBANANA.md).

## Beta 4 checks

On December 18, 2026 the `0.1.0-beta.4` ZIP contained one 235,186-byte
VPK and 35 text files. The engine, model and translation cache format
are unchanged from beta 3.

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| Build-Translator-0.1.0-beta.4.zip | 184,811 | `cb612bd121f151b02dbdb3db37dafeba3f8e35e0ab7f238f40f687915e528f28` |
| build_translator_dir.vpk | 235,186 | `ea032ba0262c234823f1d3000d1ed3885ee78fdacd14f63f8e9f1974489c1ac9` |

The VPK extracted from this ZIP ran in a temporary slot in Deadlock 6913
on Windows at 1920 × 1080 with a Japanese UI, a 144 FPS cap and three
other mods. The following checks covered four builds in the Hideout,
both in the build browser and the equipped shop view.

- Scroll to long, text-only sections. Two builds showed all three
  paragraphs without hover. The shop used 7, 6 and 4 lines in one build
  and 7, 7 and 4 in the other. The surrounding item rows stayed in place.
- Switch to a build with optional categories. A heading used the free
  space beside the badge. A narrow heading and description above items
  still required hover to read both in full. Switching to Original and
  back preserved the item positions.
- Switch to a build with empty headings, then return to the first build.
  The empty rows stayed empty and the original paragraphs reappeared.

The game exited normally. The previous VPK was restored and verified by
size and SHA-256. Beta 4 was not installed through DMM. The private CPU
match and restart results above apply to beta 3. This layout check does
not establish fit for every resolution, build or language.

## Beta 5 checks

On December 18, 2026 the `0.1.0-beta.5` ZIP contained one VPK and 53 text
files, including the 18 editable [interface catalogs](ui). This update
uses the same engine, model and translation cache format as betas 3 and 4.

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| Build-Translator-0.1.0-beta.5.zip | 225,116 | `46d434b08ba98ee3a92cde50f8700e3bd310023b335393e38cf51e22e4811a68` |
| build_translator_dir.vpk | 284,279 | `ef233652eead28fab9c31e8dd079bd1f354ffed11c045bd4f3fcbf76507a210a` |

The VPK from the ZIP ran in a temporary slot in the Japanese Hideout on
Deadlock 6913 for Windows at 1920 × 1080 with a 144 FPS cap and three
other mods.

- In the equipped shop and the narrower build preview, clicking the track
  showed the original and clicking the label restored translated text.
  The information icon, Quick Buy and Build Options stayed accessible.
- The arrow opened settings in both views. Four marked notes fit without
  truncation. The language picker opened and closed in the preview
  without changing the selected target.
- Hovering over a shortened translated description in the equipped shop
  revealed the full text. The game exited normally. The previous VPK
  was restored and verified by size and SHA-256.

Automated tests cover the 17 interface locales with populated strings in
the installed client, plus Traditional Chinese. They check selection,
fallback to English and independence from the 102 translation targets.
Only Japanese received an in-game visual check. The DMM installation and
private CPU match checks above apply to beta 3.

## Beta 6 checks

On December 18, 2026 the [HUD tests](hud/integration.test.mjs) and
[engine tests](runtime/maintenance.test.mjs) covered the new five-note
settings menu, the closed-shop delay, stale grants, pending inference,
reopening, dashboard cover and a safety veto. All 12 Python and 41 Node
distribution tests passed. An offline settings preview checked all 18
interface locales. A later DMM installation matched the VPK below by
size and SHA-256. A player reported that scrolling briefly revealed the
original text. See the [beta 7 checks](#beta-7-checks).

The [isolated Chrome check](runtime/verify-maintenance.mjs) used synthetic
records in a temporary profile. At 3,839 entries the count stayed unchanged.
At 3,840 it fell to 3,584, retaining recently accessed and equipped results
and removing an obsolete model entry first. Revoking permission during
the scan or before commit preserved all 3,840 entries. At 4,096 the next
write was deferred, saved after cleanup, then read after reopening. The
offline check also read a saved translation with the model unloaded.
These checks do not measure frame times or confirm in-game storage timing.

The beta 6 engine has a new immutable path. The HTTPS checks verified the
size, SHA-256, response type and scope for all 19 assets on each of the
three retained paths. The local player archive contains one VPK and 53
text files. Re-extracting the three VPK resources reproduced their sizes
and digests. This candidate has not been published as a player release.

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| Build-Translator-0.1.0-beta.6.zip | 228,123 | `6dd6854014a3aafd9bf46ce418d110225cd96271bc7f82713eabd6f8483dfa42` |
| build_translator_dir.vpk | 283,578 | `103866d88c045a8b9d140c13502c53dec9a2b5c91d7c9fe16f14bfc2cfe2743f` |

## Beta 7 checks

On December 18, 2026 the [HUD tests](hud/integration.test.mjs) reproduced
the switch back to original text in both the preview and equipped build
using simulated panels and timers. The same labels now survive scrolling,
a quick reversal just outside the viewport and the first stationary sample.
The tests cover recycled rows, selection and language changes, stale replies,
tooltip and spinner removal, and an explicit retry for a legacy manual stop.
No new lookup or inference was issued during the simulated wheel motion.

All 12 Python and 47 Node distribution tests passed. An offline settings
preview covered 18 interface locales. The Hideout toggle was removed.
The language picker, view switch and five help notes remain available.
Beta 7 has not been installed in DMM or tested in Deadlock.

The HTTPS check verified the same 19 engine files as beta 6. The candidate
contains one VPK and 53 text files. All three VPK resources were extracted
and matched by size and SHA-256.

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| Build-Translator-0.1.0-beta.7.zip | 230,753 | `e02fc295fa7a8c7d6b32e8bb963d92299d74f2c238dde985068a58cc5c7bac20` |
| build_translator_dir.vpk | 286,274 | `220d0f15651af88e07205d4ad533e3122d1941952983cc4e3e3a49e36a47a6b8` |

## Beta 8 checks

On December 18, 2026 the index built from Deadlock 6913 contained 173
items, 42 heroes and 168 signature abilities. The three groups had no
conflicting normalized names. The [index tests](test_official_index.py)
cover aliases, inactive definitions, collisions and deterministic output.
The [HUD tests](hud/hud.test.mjs) cover ordinary English, full names,
unresolved tokens, cache batches, damaged references and trade checks.
All 16 Python and 55 Node distribution tests passed, as did four Python
tests for the shared game definition reader.

An offline check used the script from the player ZIP, verified it was in
the VPK and supplied a simulated localization callback backed by the
installed tables. For Japanese, all 383 names matched in the original
spelling, uppercase, lowercase, lowercase without spaces and with extra
spacing (1,915 checks). Each name also round-tripped in an authored
sentence using an item, hero or ability cue. All 383 direct labels matched
in 17 UI locales (6,511 checks). The installed Traditional Chinese files
had no entries in these three tables. In-game fallbacks remain unverified.

The offline mixed-field checks used simulated replies. For the live check,
DMM 2.3.0 installed the player ZIP below alongside three other mods. The
installed VPK matched the archive by size and SHA-256, including after a
normal exit and relaunch. We tested one equipped build and its browser
preview on client 6913 at 1920 × 1080 with Japanese UI and English input.

- Full item names matched the shop in headings, prose and a hovered note,
  including a lowercase occurrence. Two shortened headings still used
  literal translations. The author had dropped part of a word in one
  name and the possessive ending in the other. An abbreviated item stayed
  abbreviated. One hero name that can also be an ordinary noun had
  inconsistent renderings without a nearby cue. No complete ability name
  was verified live.
- The view switch worked in the equipped shop. The settings showed five
  help notes and the target picker, with no Hideout toggle. The same
  translations were visible on first opening the shop and hovering the
  same item after restart. These observations do not measure cache hits.
- The equipped headings and paragraphs stayed translated in the wheel
  samples. In the browser preview, scroll the translated overview above
  the viewport, then reverse by two wheel steps. The overview briefly
  overlapped the first item row before settling. A sliver of original text
  also appeared at the upper edge on one reversal. Check this transition
  during motion, since stationary screenshots miss both symptoms.

A simulated preview reproduced both symptoms when the native label and
its parent scroll offset updated on different ticks. The update order
in the live client is still unknown. The [scroll regression tests](hud/integration.test.mjs)
now include both update orders.

The HTTPS check verified the same 19 engine files as beta 7. The player
archive contains one VPK and 55 text files. All three VPK resources were
re-extracted and matched by size and SHA-256.

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| Build-Translator-0.1.0-beta.8.zip | 261,267 | `d9429f14dd48e3fcb61e03aaa9898daa5d8c3293bbf755c296ad9358792dc526` |
| build_translator_dir.vpk | 318,138 | `b87a882f4324a6cbc572107005b4c8cdc6f5252bacaf030321628c4a4f22dde2` |

## Beta 9 checks

On December 18, 2026, the [simulated preview](hud/integration.test.mjs)
reproduced the beta 8 overlap and flash. The new HUD keeps the translated
overview attached to its scroll parent and confirms a changed inset on
two settled measurements. Tests covered either coordinate arriving first,
a reversal from more than three viewports away and a 140 ms offset delay
followed by 1.2 seconds of continuous scrolling. The label stayed at its
original local position. A genuine inset change still moved it. Switching
the build, source, version or language invalidated the old translation.

The packaged script used all 383 stock identities from Deadlock 6913 and
four reviewed spellings. With a simulated localization
callback backed by the installed tables, all 387 inputs matched in 17 UI
locales. Four additional case and spacing variants per input in Japanese
brought the total to 8,127 direct checks. Another 387 authored sentences
round-tripped the expected Japanese labels with a different prose target.
The installed Traditional Chinese tables were empty. English contraction
and shield-damage examples stayed outside the alias matcher.

All 19 Python and 60 Node distribution tests passed. An additional four
Python and 30 Node checks passed for the shared reader, names, tooltips
and translations. The HTTPS check verified the same 19 engine files as
beta 8. The ZIP contains one VPK and 56 text files. All three VPK resources
matched their sources by size and SHA-256 after extraction.

The player ZIP below was also installed through DMM on Windows with
Deadlock 6913, three other mods, a 1920 × 1080 display and a 144 FPS cap.
The installed VPK matched the ZIP entry by size and SHA-256. In the
Hideout, we checked English, Japanese, Russian and Simplified Chinese
with the game UI and translation target set to the same language for
each check. A manually selected target survived a restart with a
different UI language.

In Japanese, we switched a public preview and an equipped item's note
between the original and the translation. One negative purchase instruction
and one conditional alternative retained their meaning. Hovering over a
shortened heading revealed the full localized item name. The overview
stayed above the first item row in the frames we checked after reversing
the scroll direction. We did not record every frame.

The first public preview sometimes needed another selection. We also
saw mistranslated advice, including a missed instruction to sell.
These Hideout checks used an existing model and do not establish overall
translation quality, clean-install behavior or match performance.

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| Build-Translator-0.1.0-beta.9.zip | 263,767 | `bd38b139ff5a1aee91655864a6d14d980b9246dd040cec3f2c021099c2b93321` |
| build_translator_dir.vpk | 319,829 | `88e7dfb01de91c640974705cc2819399c419a21b903d0e2b31a901131560fd3d` |

## Beta 10 checks

The [community dictionary](DICTIONARY.md) is separate from the pinned
21-file engine. The public main-branch JSON must be available for live
updates. Until then the VPK has a complete initial copy. Never substitute
a pull request URL for a production check.

Node tests simulate interrupted transfers, a match veto before receipt,
missing startup parts, alias removal, changed input and unchanged cache
keys. The isolated Chrome test intercepts the fixed URL with an authored
response, checks offline reload and exercises replacement of a stale
translation. No real player text or model download is needed. Run
`node distribution/runtime/verify-static.mjs <staged-engine-directory>`
after installing the [browser test dependencies](../evaluation/webgpu/README.md).
The beta 11 Hideout run below used this engine.

## Beta 11 checks

The HUD retries after repeated panel failures, including failures while
restoring native text. It waits for a stable redraw or a closed shop
before resuming the model. A replacement translation needs readable text
and a nonzero layout area before it can cover the original.

On Deadlock 6913 in the Japanese Hideout, beta 9 lost its controls on
the equipped build and an unrelated preview. In a separate check the
equipped build had six section labels, all empty before translation.
These are separate observations. The trigger for the original persistent
loss of controls is unknown.

A diagnostic VPK based on the beta 11 HUD deliberately failed six
consecutive preview updates. Native text remained readable. Saved
translations, the switch and the ready engine returned without a
restart or a new selection. The diagnostic code stays out of the ZIP.

To check a second failure, preview a different favorited public build,
wait for saved translations, then switch to My Builds. The game can
replace the selected row and mark it active while the equipped build
stays unchanged. An earlier candidate lost the switch on this transition
and the next manual selection. This reproduced without opening HIGH ELO.

The VPK extracted from the beta 11 candidate ZIP kept the switch,
translated overview and headings on the same transition. Selecting a
different favorite showed its own translations. A different preview in
HIGH ELO translated in place. Returning to My Builds, closing the list
and reopening the shop kept the controls usable, including the language
settings. The equipped build stayed unchanged throughout. This check
covered the tab changes and shop reopening in one session. It did not
establish the trigger for the original loss on the equipped build.

The [shop tests](hud/integration.test.mjs) cover the rebuilt row, a
subsequent selection, missing metadata, late replies, hidden popups,
replaced controls and a match transition during recovery. A relisted
preview without an independent row ID can only reuse exact in-memory
matches for visible text. It cannot start new work or claim item notes.
Changing the target or dictionary invalidates those cached results.

After dictionary revision 2 reached main, the same beta 11 VPK picked up
the new Japanese translation in the Hideout. The verified model was reused.
Version 0.2.0-beta bundles revision 2 as its fallback dictionary.
