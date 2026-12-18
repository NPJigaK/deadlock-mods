# Build Translator first-release specification

These are the player-facing decisions. Read them with the [runtime rules](RUNTIME.md).
The [module status](README.md#current-status) distinguishes working experiments
from targets. The [evaluation plan](evaluation/README.md) covers unproven behavior.

## What the player installs

Install Build Translator as [one VPK](../../adrs/0007-distribute-build-translator-as-one-mod.md)
through DMM or manually. The game retrieves its pinned engine and the
1,908,528,448-byte Hy-MT3 1.8B Q8_0 model during initial online setup.
The embedded browser performs translation locally with WebGPU. Keep build
text on the player's PC and reuse verified files on subsequent starts.
Disclose the initial transfer, storage and hardware requirements before
installation. The [player guide](distribution/PLAYER.md) covers this beta.

The time target is 2–4 seconds or faster for a complete item note, including
any remaining startup work after hovering with assets already installed.
Measure initial acquisition separately. Favor gameplay when resources are
limited. Keep cached translations readable during a match.

The browser receives a [30-day model expiry request](RUNTIME.md#distribution-and-removal)
when the mod opens or renews its model storage. Removing or disabling the
VPK stops use. The browser determines when it reclaims storage.

### Beta scope

[ADR 0008](../../adrs/0008-bound-build-translator-beta-work-and-storage.md)
defines the beta when a longer-term design goal below goes further.
Use whole fields, a limited set of name and meaning checks and a manual
fallback for an uncertain preview. The picker offers 102 targets. Do not
assume every language pair has been tested, that same-language detection
is reliable or that every official name is protected. The targets for
offline recovery, other practice environments and more granular progress
remain subject to verification on each supported client.

## Language and meaning

- Support public builds from any author in both the build browser preview and
  the active shop. Keep the build title in its original language everywhere.
  Translate the author's overview, category headings, category descriptions
  and item notes. A heading and the text beside its native Optional badge
  are separate fields. Leave game labels, badges, stats and item controls intact.
- Detect the source language per field. Offer every target the pinned model
  officially supports. Require direct translation from multiple languages
  into Japanese. [English pivoting](https://github.com/NPJigaK/deadlock-mods/issues/1)
  is deferred.
- Keep text already in the target language and indeterminate short forms
  unchanged and unmarked. For a known unsupported pair, retain the source
  with a small upper-right “Translation unavailable” (翻訳未対応) indicator.
  Neither counts as work waiting for translation.
- Publish quality checks **only on distribution pages and in the README**.
  Keep the in-game list free of badges, model details and quality claims.
  Record evidence for each [source and target pair](evaluation/README.md#quality-decisions)
  and model revision. Recheck after model or quantization changes.
- Preserve what the author advises, including conditions, exceptions, negation,
  quantities, timing and priority. Preserve voice and humor where natural.
  Do not invent instructions or expand an ambiguous reference.
- Match the complete English names of items, heroes and abilities. Ignore
  case and whitespace, preserve punctuation and require outer word boundaries.
  Reserve longer matches before shorter names. Also accept exact entries
  in the [reviewed alias list](distribution/dictionary-v1.json). Each must
  closely resemble one full name and resolve to the same game token.
  Skip other shorthand, search aliases, guesses and conflicting identities.
  For ambiguous common words, look for local evidence of a purchase,
  opponent or ability use. Treat standalone names as labels.
- Resolve recognized names in the game's display language. Use the selected
  translation language for prose and stat terms. For example, an English UI
  with Japanese translation keeps English hero and item names and uses
  発射速度 for fire rate. Keep unresolved shorthand.
- Maintain a small, editable glossary in version control. A human reviews each
  recurring error, example, applicable context and approved term. Use authored
  examples in this repository. Avoid automatic glossary generation and global
  substitution of ambiguous abbreviations.
- Update aliases, game terms and contextual slang together from the public
  main branch during a safe closed-shop interval. Keep the model and engine
  pinned. Preserve the packaged dictionary and last accepted snapshot for
  offline use. Follow [ADR 0009](../../adrs/0009-update-build-translator-dictionaries-independently.md).
- Test the note alone against the note with its actual item name and category
  heading when available. Use context only if it improves disambiguation at an
  acceptable cost. Display just the translated field.

## Reading a build

Use a single switch with a thumb and the current view's label. Left means
Original and right means Translated. Clicking either the track or label
switches views. Keep the settings arrow separate. Use the game's language
for controls, settings and tooltips, with English as the fallback.
Changing the translation target affects build text only.

| Surface | Position and behavior |
| --- | --- |
| Build browser | In the selected preview, immediately left of Build Options. Leave the list and its titles alone. Start with the visible overview. |
| Active shop build | Immediately left of the information icon next to Quick Buy. Translate visible fields from the top, left to right within a row. |

- Default to Translated. One explicit click changes the whole build's view.
  Retain Original across shop closes and between preview and use of the same
  build. A different build or game restart restores Translated when a target
  exists. Once the switch is available, a player can always reveal the source.
- In Original, show the source without per-field translation indicators
  or a pause mark on the switch.
  Idle prefetch may continue where permitted. Switching back uses ready
  results immediately and prioritizes missing visible fields.
- Target and view are independent. Change the target immediately, including
  in a match. Retire old-target requests, remove the previous language in
  one display change, then show valid hits and original text for misses.
  Preserve the previous target's cache. Stay in Original if explicitly
  selected. Only [eligible game states](RUNTIME.md#game-states) can start work.

### Which control to show

**A cache hit does not make setup complete.** Display valid saved text in
Translated mode even while the switch is hidden. No early switch during
mandatory preparation. Use the same space for every state.

Distinguish installation on disk from the model being in memory. If a
match interrupts a reload of an **installed** model, cancel the reload and
use the intentional cache-only control. If the first installation itself
is incomplete, show the pause explanation. On menu return show preparation
again while mandatory work remains. An unsupported target takes precedence
over the normal switch once the control is available.

| Situation | Control and feedback |
| --- | --- |
| Mandatory setup, including a local reload, GPU initialization or a model change with no usable model yet | Show “Preparing translation” (翻訳ツールを準備中) over a thin bar as wide as the text. Leave misses readable. Skip the bar if already ready on opening. |
| Setup interrupted by a match before installation finished | In the build area when opened, explain that play takes priority, new text stays original and preparation resumes in the main menu. No match-start notification. |
| Setup ready but no supported target selected | Keep originals and show **Select translation language ⌄**. Give one unobtrusive hint. Open the picker directly on click, without forcing a dialog. Keep the button until a choice is made. |
| Ready, or intentionally cache-only with setup complete | Show the switch, including in matches. Serving cached text does not require a resident model. |
| A compatible old model works during an update | Keep the switch usable. Put update text and progress in its hover tooltip. A failed or deferred update gets a discreet warning and the reason there. |
| Setup cannot continue and no usable model is available | Keep valid cached text and originals. Explain the reason on hover. Missing files while the host is offline mean incomplete setup, even for supported languages. Offer Retry in the same slot after bounded automatic recovery, only when retry is possible. |

Use measured byte progress where available. Use quiet indeterminate motion
for work of unknown duration. Stop motion on pause or failure. No fake
percentages, download wording, sizes or numeric progress in the setup UI.
Do not report completion while loading or verification is pending.

### Progress and errors

- Keep counts in the **switch tooltip**. Group by overview, categories and
  item notes. Show completed over total only when the game supplies the
  total. Otherwise show just the completed count. Distinguish a partly
  translated field from a completed one. Count a field only once, regardless
  of its number of internal units.
  Show failures only when present.
- In a match, show one small, non-clickable pause mark on the switch only
  in Translated mode with eligible misses. Explain the pause and automatic
  menu resumption on hover. Avoid repeating the mark on every heading.
  An uncached hovered note retains its own upper-right “New translations
  paused during matches” (試合中は新規翻訳を停止中).
- Show a small, non-interactive spinner after a brief delay only for a
  visible unit actually being translated. Never show it for queued, hidden,
  cached or intentionally paused text. Use the existing left margin of
  overview and category text. Use the upper right for a single item note.
  The spinner must never intercept item input or shift the text.
- On a retryable failure keep the original in place. Reuse the indicator
  slot for a discreet retry affordance. Retry a disappearing item tooltip
  on deliberate re-hover, with a cooldown and bounded attempts. No purchase
  clicks, bulk retries or retries during a match. A cancellation is not a failure.

### Long text

**Future work.** The beta shows a complete field or its original.

Start with whole-field measurements, then try progressive display in the
overview. The target extends to long category descriptions and long item
notes once [meaning and layout checks](evaluation/README.md#first-checks)
pass. Keep short fields and headings atomic.

1. Split only at safe boundaries for the source language. Preserve lists,
   URLs, decimals and abbreviations. Keep dependent conditions, exceptions,
   negation and their actions together. Use one field if alignment is doubtful.
2. Replace each complete unit in place as soon as it is ready. Never expose
   raw tokens or infer the consumed source from generated length. Leave the
   rest readable in the original. Move the spinner to the left of the active
   unit as work advances. Four seconds is a target, never a cutoff.
3. If a unit fails, leave its source and continue independent units. Retry
   just the failed unit or dependent group. On match entry keep completed
   units, discard unfinished output and show the remaining originals.
   Reopening the shop restores the same mix from cache. Resume only eligible
   misses on menu return.

### Settings and input

The arrow opens a compact menu that shows the current translation
language. Selecting it opens a language picker in the same panel.
Only the initial no-target case bypasses the menu.

- Pin **Use game language** as the default and follow game language changes.
  If unsupported, offer the picker as above. Persist explicit targets across
  restarts. List endonyms without flags. Search locally by
  endonym, English name, localized name or language code. Require a click
  before taking keyboard focus for search.
- New translations start automatically in the Hideout. Keep the original
  and translated view switch independent. Show five notes below the target.
  Only an earlier manual stop or a recoverable failure needs Retry setup.
  Explain automatic heading and description translation, the possible
  performance cost and how to translate an author's note by hovering over
  the item in the equipped build. Text that would move item buttons ends
  with an ellipsis. Hover over that text to read it in full. Wait for the
  translations you need before queuing. Street Brawl, Standard, Ranked,
  bot matches and the Sandbox use saved translations only.
- [Manage saved translations automatically](RUNTIME.md#translation-storage).
  No manual cleanup or confirmation is required.
- Prefer stock dropdown behavior when safe. Consume the first outside
  left or right click to dismiss. No purchase, Quick Buy or favorite action
  underneath. Keep wheel input inside the menu and suppress covered item
  tooltips. Escape goes back a level or closes the root. The arrow toggles
  the menu. Close on shop exit, match acceptance or scene change. Release
  input focus and hit regions. Preserve native gameplay and shop bindings.

### Layout and scrolling

Use Deadlock's fonts, palette, controls and motion. Preserve the existing
title, information icon, item positions and hit targets. No extra hotkey,
branding or game settings page. Adapt to available width on each surface,
including localized labels and UI scale.

| Space | Ready | Preparing |
| --- | --- | --- |
| Normal | Switch, current view and settings arrow | Full preparation label over a bar |
| Compact | Small switch, short label and arrow | Short label over a bar |
| Minimum | Switch thumb and settings arrow | Circular progress with hover details |

Keep one-click toggling, settings and status available at each ready size.
Reserve stable widths for both modes and status icons. Avoid oscillating at
breakpoints or measuring the entire layout every frame.

Measure translated headings and descriptions at their final width. Use
spare width, wrapping and modest font adjustments before truncating. A
heading and its description may stack when the full pair fits. A section
without items may use the empty area below its header. Keep native item
positions, controls and badges intact. If the text still overflows,
ellipsize the last visible line and show the full text on hover. Wrap
overviews and note tooltips naturally.
Keep the reading position stable as text or indicators change.

While scrolling within the same confirmed build, keep translated headings,
descriptions and overview text attached to their native rows. Reuse visible
in-memory hits. Leave unknown text in the original until scrolling settles.
Dismiss hover-only text and progress indicators as the pointer passes items.
The first stationary sample must not flash the original. Keep the overview
at its established local position if the scroll offset and native text
position update on separate ticks. Recheck the layout once motion stops.
See [hover and scheduling](RUNTIME.md#scheduling) for passing items.
