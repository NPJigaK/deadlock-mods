# Standalone WebGPU translation screen

Run a local development comparison before preparing a game test. This harness
installs a candidate in a fresh temporary Chrome profile, closes Chrome and
the loopback server, then opens the same profile with the origin down. It
translates all notes after restart. No player input or precomputed translation
is bundled. The harness does not launch or modify Deadlock.

Use the [browser and Hideout checks](hideout/README.md) for the Q8
on-demand control and the PLaMo menu preparation experiment. Both count
GPU submissions inside the inference worker. Keep the standalone restart
checks separate from [in-game observations](../../README.md#webgpu-check-on-deadlock-client-6913).

## Run

Use Node.js 24, npm and desktop Google Chrome with hardware WebGPU. From
`modules/build-translator/evaluation/webgpu/`, install the pinned browser
libraries and prepare a local directory. The example uses PowerShell.

```powershell
npm install --ignore-scripts --no-audit --no-fund --package-lock=false
New-Item -ItemType Directory -Force .local/models, .local/results
```

Choose an ID in [models.json](models.json) and review that author's access
and license terms. Supply the exact assets from the named repository at the
pinned revision. The GGUF file includes its tokenizer and lives directly
under the model directory. For `hy-onnx` place all six listed files under
`models/hy-onnx/`, preserving the `onnx/` subdirectory. SHA-256 and size
are checked before serving. This manifest describes experiments and confers
no redistribution rights.

For example, the following downloads the [Tencent GGUF](https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF)
once, then runs two independent screens. The example needs about 1.35 GB
for the model and additional temporary space for Chrome.

```powershell
$model = (Get-Content -Raw ./models.json | ConvertFrom-Json).'hy-q4'
$file = $model.files[0].path
$url = "https://huggingface.co/$($model.repo)/resolve/$($model.revision)/$file"
curl.exe --fail --location --output ".local/models/$file" $url
node screen.mjs .local/models hy-q4 .local/results/first.json plain notes.json
node screen.mjs .local/models hy-q4 .local/results/second.json context notes.json
```

Each run requires a new output file in an existing directory. Use ignored
`.local/` storage for all results, which contain output text and diagnostic
messages. Give the input path explicitly for other approved datasets.
Except in `stages` mode, input is an array of nonempty strings. Its SHA-256 is over the UTF-8
encoding of `JSON.stringify(notes)`. The one-based row number refers to this
array. Repeat with the same array, order and mode for every candidate.

## Review short purchase notes

Use [matchups.json](matchups.json) and [decisions.json](decisions.json) as
authored regression examples. Each belongs to development once seen. The
first file ends in German, Korean and Spanish. All other entries are English.
Follow the [decision rules](../README.md#quality-decisions). Check against
the source without adding a preferred interpretation to an uncertain note.

| Rows | Meaning to check |
| --- | --- |
| Matchups 1–3 | Keep the ally's ownership condition. Preserve both groups of opposing heroes and the distinction between durable and fragile opponents. |
| Matchups 4–7 | Preserve the negative recommendation, the conditional skip and the sustained exchange versus burst distinction. Keep an unresolved number open. Distinguish an explicit upgrade from a count of copies. |
| Matchups 8–12 | Check the remaining balance, whether enemies *can* silence the player, purchase order, the losing side and mutual exclusion. |
| Matchups 13–15 | Check a healing condition, a teammate veto and delayed purchase in three additional languages. |
| Decisions 1–4 | Check both opponents, the ally exception, the rush exception, the currency amount and the first upgrade. |
| Decisions 5–10 | Preserve both opponent groups, possible versus actual stun, sustained combat, an ambiguous numeral, the ban on replacing boots and the first sale. |
| Decisions 11–14 | Distinguish a six-second duration from a six-second interval. Keep the three-second duration and twelve-second interval separate. Preserve the five-second proximity requirement and the fact that a second hit does not refresh the mark. |

The optional `advice` mode supplies the same short description of the game
and asks for faithful names, numbers, uncertainty and decision rules. It
uses each family's input format. PLaMo receives a context field, Hy-MT3
uses its background template, Index uses its constrained translation prompt
and general models receive a direct instruction. The Ministral test uses a
short translator role to avoid its long default assistant prompt. Thinking
is disabled for Index, Qwen and Gemma. This compares complete configurations,
including the prompt and engine. It cannot isolate the effect of model size.

```powershell
node screen.mjs .local/models hy-q8 .local/results/matchups.json advice matchups.json
node screen.mjs .local/models hy-q8 .local/results/decisions.json advice decisions.json
node blind.test.mjs
```

## Compare shop context

Use `stages` with the PLaMo, Index or Hy-MT3 GGUF configurations. Supply
the same JSON array of reviewed notes to every model. Each object needs
nonempty strings for the original `text`, the verified `item` label in the
game UI language, and the author's exact `category` heading. For example,
one invented test case is

```json
[{"text":"Keep this until you need the slot.","item":"旅の指輪","category":"Start"}]
```

Freeze the notes, expected meaning, proposed terms and review subset before
viewing the results. Keep player data in ignored local storage. Run from
this directory with a new result path and a new review directory.

```powershell
node screen.mjs .local/models hy-q8 .local/results/study.json stages .local/shop.json
node context-review.mjs .local/shop.json .local/results/study.json .local/reading 1
node stages.test.mjs
node context-review.test.mjs
```

For each source row, `study.cases[i].calls` contains five **one-based**
IDs into `rows`, in the following order.

1. The existing `advice` request with the note alone.
2. The exact same output with the item visible to the reader.
3. The note with its item name as background for the model.
4. The preceding request with the original heading added.
5. The preceding request with only the [trial terms](trial-terms.json)
   found in the note. PLaMo receives a glossary field. The other two
   families receive the mappings as instructions.

The first model call is an unscored warmup. The planner rotates the order
of variants and reuses identical requests within one configuration. Count
each distinct call once. Compare the glossary against stage 4 only on
rows with matches. Matching ignores case and checks phrase boundaries,
without expanding abbreviations or rewriting the output. Review every
term manually. Check both the intended term and any changes to the rest
of the sentence, especially instructions concerning a different item.
This experiment does not change the mod's translation or cache behavior.

Pass the one-based English source rows to review as separate arguments
after the directory. Give the reader only the resulting `review.html`.
It randomizes rows and keeps the translation fixed when the item appears.
Each answer locks immediately. The English source and optional comment
appear after both answers on that card. Copy or download the responses
before closing the page if the browser cannot save progress.
Keep `key.json` private. Match the response ID and use `order` to map
responses back to the source. Reading the same text twice can itself help
comprehension. Interpret this as feedback from one reader. Keep this
review separate from the two-model blind comparison below.

## Compare translation instructions and terms

Use `prompts` with a reviewed array of note strings. This mode accepts
the same three GGUF families as `stages`. It never supplies item labels
or headings. Freeze reference meanings separately from the model input.
Keep previously reviewed text apart from new cases and authored checks.

```powershell
node screen.mjs .local/models hy-q8 .local/results/prompts.json prompts decisions.json
node stages.test.mjs
```

Optionally pass a reviewed JSON glossary as the final argument in
`prompts` mode. It replaces the three default trial terms for that run.
For example, use [trial-sides.json](trial-sides.json) to check the
reader's team against the opposing side on individually reviewed
examples. A third party's team can have another meaning. These phrases
are experimental and should not be applied indiscriminately.

```powershell
node screen.mjs .local/models hy-q8 .local/results/sides.json prompts .local/sides.json trial-sides.json
```

For each source row, `study.cases[i].calls` maps the following columns to
one-based IDs in `rows`. Read the result with `rows[id - 1]`. The first
call is a warmup. The order of distinct variants rotates across notes.

| Background | No terms | Matched trial terms only |
| --- | --- | --- |
| Minimum translation instruction (`plain`) | A | D |
| Short game context (`context`) | B | E |
| Detailed purchase guidance (`advice`) | C | F |

The modes use each model's own translation format. When no term matches,
D–F point to A–C respectively. Include only matched rows in the estimate
of the effect of terminology. Inspect each translation for changes to
side, ownership, quantity, exception and order, even when the expected
term occurs. Compare complete warm call times for the same notes. Keep
setup, repeats, truncation and missing results separate.

## Check meaning against the menu request

Use `meaning` for the two paired menu models. This English-to-Japanese
diagnostic runs on desktop WebGPU. It does not install a VPK or change
the shop. Use the same ordered array of note strings for both runs.

```powershell
node screen.mjs .local/models hy-q8 .local/results/hy-meaning.json meaning decisions.json
node screen.mjs .local/models plamo-8 .local/results/plamo-meaning.json meaning decisions.json
node --test stages.test.mjs hideout/translations.test.mjs
```

Optionally append a JSON path with manually checked item names for the
game UI language. Each entry has a source name and a target label, for
example `[{"source":"Quiet Bell","target":"静かな鐘"}]`. Use the identical
list for both runs. Keep extracted labels local. This list supplements
the original trial terms. No visible item or category is added.

| Column | Context | Additional information |
| --- | --- | --- |
| A | Original short description | Menu baseline, including the original matched terms |
| B | Longer description of counters, upgrades, sides and time | Same terms as A |
| C | Same as B | Matching names and English duration or interval phrases |
| D | Same as A | Same hints as C |
| E | Same as A | Same hints as D, with selected English fragments expanded for inference |

The two hand-written time rules in [stages.mjs](stages.mjs) retain the
number for phrases such as `for 4s` and `every 4s`. E tests whether
`Against` clarifies a short leading `Vs` and whether `Upgrades to`
helps with a sentence starting with `Becomes` and a listed item.
Scope is intentionally narrow. Neither heuristic establishes the
author's intent. The source and model output stay intact in the report.
Read both clauses and check for side effects on other names, pronouns,
shorthand, effects and exceptions. A correct name alone cannot pass a note.

Read `study.cases[i].calls` from A through E as one-based row IDs.
For example, compare `rows[calls[0] - 1]` with `rows[calls[4] - 1]`.
`matched` lists extra hints only. `expanded` flags input changes in E.
Exclude the first warmup call. Identical requests share one call and
one timing. Report changed requests separately. Freeze source groups
and expected readings first. Keep known errors and invented contrasts
separate from new material and from the owner's blind review.

## Check roles and names

Use `roles` with the same two menu models and whole English notes. Start
with the [authored contrasts](role-checks.json). Compare who performs the
action, who receives it and which side has to meet a condition. The last
six notes also check shorthand, possession, exceptions, time and a number.

```powershell
node screen.mjs .local/models hy-q8 .local/results/hy-roles.json roles role-checks.json
node screen.mjs .local/models plamo-8 .local/results/plamo-roles.json roles role-checks.json
node --test roles.test.mjs stages.test.mjs hideout/translations.test.mjs
```

The optional final argument replaces the whole [trial configuration](trial-roles.json).
Supply all three arrays. Use hand-checked `source` and `target` pairs for
`items` and `roles`, and exact-case strings for `keep`. The example item
is fictional. Match the game UI when supplying item labels. Keep an
unresolved name in its original spelling. Leave ambiguous pronouns such
as `their` out of the list. Check capitalization and word boundaries
by reading the complete sentence.

| Column | Model input and displayed reading |
| --- | --- |
| A, E | Same two requests as A and E in the [meaning comparison](#check-meaning-against-the-menu-request) |
| P | Use E's expanded text, replace matched item names and retained strings with distinct markers, then restore the requested spellings |
| R | As P, with markers for matched roles too |
| J | As P, with the Japanese role phrases inserted directly into the input |

P, R and J omit item hints. They retain matching stat, currency and time
hints in the modified input. Compare E with R for the overall effect.
Check P against R to isolate what changes when roles are hidden.
J can lose a role even when all name markers survive.

Read `readings[i][j]` for the displayed result and status. Use
`study.cases[i].calls[j]` for the corresponding one-based raw row ID,
in `study.columns` order. A null ID means no inference for that cell.
A source containing marker brackets or a request needing more than ten
markers falls back to the original note. Missing, repeated or unexpected
markers and incomplete outputs also fall back. Count these separately.
Identical requests share inference and timing, even across notes. Restore
each case with its own `replacements[j]`. Never share a restored reading
based on the raw request alone.

Check meaning even after every marker is restored. Both desktop models
recovered a name previously read as a number, yet hiding roles could
change who acted on whom. Keep these experiments out of the game and
apply the [quality decisions](../README.md#quality-decisions) to the
entire note.

## Check purchase decisions

Use `trade` to compare whole English notes with the two paired menu
models. Use the same ordered strings and optional item list as in the
[meaning comparison](#check-meaning-against-the-menu-request). Start
with the [eight pairs](trade-checks.json). Check ownership, whose item
matters, which item leaves, the order of operations and exceptions.
Evaluate a boundary at equality. A strict lower bound excludes equality.

```powershell
node screen.mjs .local/models hy-q8 .local/results/hy-trade.json trade trade-checks.json
node screen.mjs .local/models plamo-8 .local/results/plamo-trade.json trade trade-checks.json
node --test trade.test.mjs stages.test.mjs roles.test.mjs hideout/translations.test.mjs
```

| Column | Input |
| --- | --- |
| A, E | Original menu request and the earlier meaning experiment |
| N | E with selected negative contractions expanded and short English commands made more explicit |
| H | E with matching verb hints from [trade.mjs](trade.mjs) |
| T | Both N and H |

Compare E with N first. Use H and T to inspect the effect of verb hints
on the surrounding sentence. A correct verb can still be attached to the
wrong item. Keep new groups separate from known failures and authored
examples. An expansion can fix a known sale and change the timing of a
different sale. These treatments stay in the desktop tool.

Use `trade-bounds` separately for [sale destinations and discrete counts](trade-boundaries.json).
It compares E with B, which expands a sale for a recognized replacement
and converts strict integer comparisons into equivalent inclusive ones.
For example, more than four items means at least five items. Only a short
list of count nouns is eligible. Inspect scope and units, especially
where timing or negation also matters.

```powershell
node screen.mjs .local/models hy-q8 .local/results/hy-bounds.json trade-bounds trade-boundaries.json
node screen.mjs .local/models plamo-8 .local/results/plamo-bounds.json trade-bounds trade-boundaries.json
```

The default B check recognizes two fictional item names. To change them,
append a JSON file with both arrays, for example
`{"items":[],"targets":["Quiet Bell","Amber Cord"]}`. The `items` list
holds the same UI label pairs as in `meaning`. The hand-reviewed English
`targets` list is only for recognizing item names in a sale. A tier
description can also match. Check prices and unknown names as controls.

For both modes read the raw output at `rows[study.cases[i].calls[j] - 1]`
using `study.columns[j]`. The case keeps the original text and modified
English. Repeated requests share one time. Exclude the warmup and
report changed requests separately. `warnings[i][j]` lists missing
Japanese cues for an explicit purchase, sale, exchange, negative or
exception. Count how many useful readings a warning would hide and how
many errors it misses. These warnings never rewrite the result. They
cannot determine who does what, count boundaries or the scope of a
condition. Apply the [quality criteria](../README.md#quality-decisions)
even when no warning fires.

## Check official UI names

Use a local installation and the [module tools](../../README.md#development)
to compare the default Hy Q8 menu request with one that includes matched
names. Supply a JSON array of authored English notes, including unchanged
controls, under `.local`. Run from this directory.

```powershell
python -B -m unittest discover -s hideout -p 'test_official_names.py'
node --test names.test.mjs hideout/tooltip.test.mjs hideout/translations.test.mjs
python -B hideout/official_names.py --stock $stock --viewer $viewer --out .local/names.json
node screen.mjs .local/models hy-q8 .local/results/names.json names .local/notes.json .local/names.json
```

The index joins declared item tiers and slots and playable signature
slots to installed English and Japanese labels by identifier. Rebuild
after a game update. Keep generated names and results local. The
[in-game variant](hideout/README.md#try-installed-ui-names) looks up
the current UI language at hover time. The desktop comparison substitutes
Japanese file lookups for that call and exercises the same fragment
encoder, decoder and request builder.

The first row warms the model. Pair the other rows with
`study.schedule` in order. Each note runs with both requests
twice, reversing the order on the second pass. Each row is a fresh
generation. Report warm inference separately from matching, setup and
in-game latency. Check exact names and read the entire decision for
changes in subject, ordering, conditions or negation. A repeated note
counts once for quality. Never use these notes in a later blind review.

### Check a single English condition

Run the desktop-only `clauses` screen with the same catalog and inputs.
Include both matching notes and controls, for example a purchase
condition ending in "if behind" and a position described as "if behind
cover". The experiment requires at least one matching condition.

```powershell
node screen.mjs .local/models hy-q8 .local/results/clauses.json clauses .local/notes.json .local/names.json
```

The `official` arm retains any UI names, manual terms and the complete
source. The `clause` arm adds one literal phrase from the manually
maintained [experimental list](trial-clauses.json) to the same native
hint block. It runs even when no UI label matches. Require a following
delimiter or end of text. Keep the original request when a phrase is
marked `incomplete`, immediately follows "only", or occurs alongside
another match, including a repetition. This avoids splitting a verb
from its object. These rules are absent from the staged application.

Follow the actual `study.schedule`. A control has one shared call per
pass. Compare separate calls for changed notes only, with the order
reversed on pass two. Use the request digest to verify the planned set.
Check who acts, when an action becomes permissible, which side is
ahead, and whether a useful label or negation was lost. Keep a case
with inconsistent readings across passes separate from a stable fix.

## Blind review

After screening, freeze a new English array for two candidates. Set
`$notes` to that input path and `$first` and `$second` to their complete
screen result paths. Use the same mode, source order and runtime settings.
Check for cutoffs and unwanted explanations before generating the review.
Choose a new directory under existing ignored storage.

```powershell
node blind.mjs $notes $first $second .local/review-01
```

Open only `review.html` in that directory for the reviewer. It contains the
source and both translations, with shuffled questions and balanced random
positions. It works offline. The reviewer can copy the choices
or save a JSON file. Keep all generated files local. Treat the browser's
saved progress as a convenience since file storage depends on the browser.
Keep `key.json` out of sight until all responses are recorded. Match the
review ID, then use each assignment's one-based `sourceRow` and zero-based
`a` candidate index. The other candidate supplied B. The automated test
uses invented data and covers pairing, input mismatch, safe display,
answer export and reload.

## Interpret

- [notes.json](notes.json) and [conditions.json](conditions.json) are authored
  development probes. Each starts with eight English notes and ends with
  one German, Korean and Spanish note in that order. Keep both out of blind
  comparisons. The target is Japanese. The harness supplies no source language
  code, dictionary, player identity or hero.
- `plain` supplies the translation task and note. `context` adds one fixed
  sentence identifying a competitive team game's item purchase tips using
  the corresponding model template. Each note is an independent request.
  Inspect meaning against the original, including exception scope, numbers,
  thresholds and order. A complete response can still be a wrong instruction.
- Confirm `offlineBoot`, `inferenceComplete`, the expected row count and
  absence of `error`. Inspect output for truncation or non-translations.
  GGUF uses wllama's model cache. ONNX uses the Cache API and a service
  worker, including external data. The worker has no network fallback.
  The input files are verified before installation. This screen does not
  implement a production cache integrity check or interrupted-download repair.
- `setupMs` and `rows[0].elapsedMs` start at offline page navigation.
  The former measures time until the model is ready for a request, the latter
  ends when the first complete response returns. `ms` measures a single call.
  These exclude browser process launch, initial installation and tooltip
  rendering. Other calls run sequentially with the engine resident.
- Inspect the WebGPU adapter, wllama layer-placement logs and CPU warnings.
  ONNX counts page-side compute dispatch calls during each translation.
  The count excludes workers and does not measure GPU time. Check actual
  kernels, CPU work and frame times in the embedded client before release.
  The driver uses a 150-second limit per screen (360 seconds for `stages`
  and 600 seconds for `prompts`, `meaning`, `roles`, `trade` and
  `trade-bounds`), independent of the
  [player-facing timing goals](../README.md#timing-and-game-impact).
