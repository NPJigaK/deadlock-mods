# Build Translator first-release specification

These are product decisions. See the [module status](README.md#current-status)
for the subset demonstrated in the game. Use the [evaluation plan](evaluation/README.md)
to judge model and runtime choices.

## What the player installs

Install exactly one edition. Both editions work through the stock game UI,
run inference locally and keep build text on the player's PC. No translation
service, companion program, browser extension, extra account or manual model
setup is required. Each VPK pins its tested model. Settings, translation caches and
model storage are independent across editions, including after switching.

| Edition | Model delivery and runtime | Time to a complete item note |
| --- | --- | --- |
| Lite | Bundle the runtime and binary weights in the VPK. A viable loading path in the game is still open. | Target at most 1.5 seconds. |
| Download | Fetch verified assets at initial setup. Target the embedded browser and WebGPU. A WebGPU requirement is acceptable. | Aim for 2–4 seconds or faster, including the first note with assets installed. |

Keep weights in a model format supported by the runtime. The experimental
JavaScript conversion of weights has been retired. See [the edition decision](../../adrs/0001-package-build-translator-editions-separately.md).

## Language and meaning

- Support builds from any author. Translate the description, category headings
  and item notes. Keep the title in its original language in every view.
- Detect the source language of each field independently. Offer all target
  languages the model officially supports. Mark quality verification per
  **source and target pair** using the [review criteria](evaluation/README.md#quality-decisions).
- Default to the game UI language. When it is unavailable, open in the original
  language, offer a target picker once, and remember an explicit choice across
  restarts within this edition.
- Keep text already in the target language unchanged. Leave indeterminate short
  abbreviations unmarked. For a known unsupported direct pair, keep the original
  and add a small unsupported-translation indicator at the top right.
  [English pivoting](https://github.com/NPJigaK/deadlock-mods/issues/1) is deferred.
- Preserve what the author advises, including conditions, exceptions, negation,
  quantities, timing and priority. Preserve voice and humor where natural.
  Do not invent instructions or expand an ambiguous reference.
- Use game UI names for identified items and abilities, and target-language
  terms for stats. For example, an English UI with Japanese translation keeps
  the English item name and uses 発射速度 for fire rate. Keep unresolved shorthand.
- Maintain a small, editable glossary in version control. A human reviews each
  recurring error, example, applicable context and approved term. Use authored
  examples in this repository. Avoid automatic glossary generation and global
  substitution of ambiguous abbreviations.
- Test the note alone against the note with its actual item name and category
  heading when available. Use context only if it improves disambiguation at an
  acceptable cost. Display just the translated field.

## Reading a build

Place a clickable **Translated | Original** control at the top right of the
build view. It applies to all translatable fields together. Original mode
survives closing and reopening the shop on the same build. Switching builds
or restarting the game resets the view to Translated. An unsupported game
language without a selected target still opens on the original. The status
indicators below apply only in Translated mode to fields requiring translation.

| State | What the player sees |
| --- | --- |
| Original selected | Original text without spinners. Background work may continue outside matches. |
| A valid translation exists | Show it immediately, including after switching back to Translated or restarting. |
| Translating a visible note | Leave the original readable, with a small spinner at the top right. Replace it once with the complete translation, even after four seconds. |
| The player moved on | Bind replies to the current field and source. Cache a completed result for later. Never apply an old reply to a different item. |
| A known pair is unsupported | Keep the original with a small “Translation unavailable” indicator (翻訳未対応). |
| A match is active and a supported note has no cached result | Keep the original with “New translations paused during matches” (試合中は新規翻訳を停止中). |

In the Hideout, show a small count next to the switch, for example **8/12
notes translated**. If the game exposes only part of the build, show **8 notes
translated** with no inferred denominator. Long-text segmentation at sentence
boundaries remains an experiment. Preserve the single complete replacement.

## Reuse across builds

Persist translations across game restarts. Reuse a result across authors,
copies and build revisions when the edition, model, target and **exact input
supplied to the model** match. This includes any supplied context and relevant
glossary or instruction changes. Include any other output-affecting setting,
such as the UI language used for item names, when it changes the result.
Build and version identifiers can locate fields and track changes. They are
insufficient to establish a cache hit.

A purchase-order edit alone can reuse all identical inputs. A changed note
invalidates its own result. A changed heading also affects the notes that
received it as context. Reuse unaffected entries and translate only misses.

## Setup and recovery for Download

1. On the first main menu, start setup automatically. Show download size and
   progress while normal play remains available. Verify expected sizes and
   hashes before using assets.
2. With a complete local installation, start without waiting for an origin
   check. The page, engine, tokenizer and model must boot after a game restart
   with the distribution host down, including for previously unseen input.
3. Reuse verified files after a VPK update with unchanged model assets. Fetch
   changed, missing or corrupt files automatically in the main menu. After
   interruption, retry the unfinished file from the beginning. Prefer supported
   upstream shards. Custom splitting and byte-range resume are deferred.
4. Preserve readable originals and available cached translations during setup
   or recovery. If the origin is down and assets are missing, explain that
   setup is incomplete. The language can still be supported.

## Scheduling and match transitions

Outside a match, a note the pointer has settled on in Translated mode has
highest priority. Then serve visible fields on the open build. Put notes
briefly crossed by the pointer back in the background queue. Pretranslate
unseen notes when the game exposes them. Original mode may fill the cache
during idle time without changing the selected view.

In the main menu, gradually prepare accessible favorites, including previously
saved ones. During matchmaking, if candidate heroes and their active builds
are available, alternate one early note per hero before returning to the
same hero. Continue through the builds in category order. Give the player's
current reading priority over both queues. This is a scheduling policy for
one inference job at a time. Access to the lists still needs a game test.

**At match acceptance**, immediately stop model downloads, cancel inference
and prefetch, and release the model and GPU resources. Serve only cached
translations for the entire match. Preserve verified files on disk. If setup
was interrupted, explain in the shop's build area that gameplay takes priority,
new notes will remain in the original language, and setup resumes in the main
menu. Show this message when the shop opens, without a match-start notification.

**Back in the main menu**, resume missing downloads and reload the model from
disk. The first note still has the four-second Download target, including
unfinished preparation. Reconsider in-match inference only after measuring
frame-time impact on the player's PC.
