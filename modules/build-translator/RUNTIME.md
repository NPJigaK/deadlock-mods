# Build Translator runtime rules

This is the runtime part of the [first-release specification](SPECIFICATION.md).
See the [five responsibilities](../../adrs/0003-separate-translation-work-from-game-state-and-display.md)
for ownership. These rules describe required behavior. Signal availability,
cancellation, storage and UI integration still need [verification](evaluation/README.md#first-checks).

## Beta 10 behavior

Apply [ADR 0008](../../adrs/0008-bound-build-translator-beta-work-and-storage.md)
and the [player guide](distribution/PLAYER.md) to this package. The
remaining sections also describe design goals for subsequent versions.
A verified Hideout allows automatic translation. A match veto stops setup
and inference and releases the model. Keep saved results accessible
independently. Unknown states never grant permission.
Preserve a manual stop from an earlier release until the player
chooses Retry setup in a safe Hideout. Wait for a new browser ticket and
a separate resume grant before starting work.

[Whole-field inference](distribution/runtime/overview.mjs) takes at most
1,200 UTF-16 code units of input and limits output to 256 tokens, or
512 above 320 input code units. The actual tokenizer count and a 32-token
reserve reduce that limit inside a 1,024-token context. Keep the original
for incomplete or rejected output. Publish a translation only on a valid
current selection. No partial generations are presented as advice.

[Disk storage](distribution/runtime/result-store.mjs) holds at most 4,096
translations across languages. Reuse requires a matching input, model,
language and output policy. At capacity the mod can still show new results
in memory. It can retry the latest 64 validated writes during the next
safe interval in the same session. Quitting before that interval can leave
those results unavailable on restart.

## Game states

The Game State Monitor grants permission for expensive work only when it
can confirm a safe state. Read valid translations independently of model
residency. Match acceptance overrides every other decision.

| Confirmed context | Translation and residency | Model files and maintenance |
| --- | --- | --- |
| Main menu | Prepare the model early. Allow eligible foreground work and bounded prefetch. | Start or resume setup. Switch models and prune storage when the shop is closed and play is idle. |
| Verified Hideout | Normal reading and prefetch. | Preparation and file transfers may continue. Defer starting a model switch while the shop is open. Allow automatic translation cleanup once the shop has closed and inference has drained. |
| Other verified solo practice (future) | Only settled notes and visible text in the open shop. Keep the loaded model when the shop closes. | Defer model updates. |
| Legacy manual stop | Release the model. Serve cached text only. | Wait for an explicit retry in the Hideout. |
| Accepted match, loading, play or reconnect | Stop inference and release the model. Serve cached text only. | Interrupt transfers, verification, switching and maintenance. |
| Bot or custom game, spectator or replay | Cache only. Release the model. | Defer heavy work. |
| Unknown at startup or after signal loss | Cache only. No new load. Pause work immediately. Only a brief loss after a safe state may keep the model resident. Release it if uncertainty persists. | Wait for positive identification. Never infer safety from a timeout or a visible shop. |

Apply these rules when states overlap.

1. **Match accepted.** Cancel pending and active inference, prefetch,
   transfers and model operations even during first setup or replacement.
   Release model memory and GPU resources. Retain verified files and valid
   translations. Reject late callbacks that could restart work. Stay paused
   through loading, UI recreation and lost signals until confirmed menu return.
2. **Menu return.** Resume missing files and read the verified model locally.
   Rebuild demand from current state. If a player is still reading a note,
   resume it without requiring another hover. Count the remaining preparation
   in the first-note latency.
3. **Match search** narrows what the underlying state permits. It does not
   mean acceptance. Continue normal reading, eligible prefetch, first setup
   and low-impact transfers and verification. Do not start model replacement
   or storage cleanup. If transfers or verification harm play, suspend model
   updates during search. Reassess after cancellation or return to menu.
4. **Shop open** also blocks starting a replacement or storage cleanup.
   On solo practice shop close, stop admitting work and safely cancel the
   active generation, keeping completed units and the model. If necessary,
   finish just the current safe unit. Re-evaluate on reopen.
5. **Practice safeguards.** Enable solo translation only after both reliable
   identification and acceptable performance. Otherwise use cache only.
   If the Hideout cannot be identified reliably, keep new work paused.

## Scheduling

The Translation Queue admits work lazily. Join in-flight requests by
[effective input](#translation-storage) and serve hits before scheduling.
Start with one active generation. Visible loading indicators track actual
work. A second lane is an experiment.

| Order | Work |
| --- | --- |
| 1 | A settled, visible item note in Translated mode. Preempt lower work safely without unloading the model. If cancellation is unsafe, finish the current unit and run the note next. |
| 2 | Visible fields of the selected build. Start at the top, including a visible preview overview, then read left to right on each row. |
| 3 | Nearby fields in the direction of scrolling. Reorder as the viewport changes. |
| 4 | The current hero's **one active build** in progression order. Start on the main menu if exposed, otherwise on opening the shop. |
| 5 | At most **one recent favorite** explicitly opened or starred by the player. Prepare accessible unseen notes as well. |

For background work follow the author's category order. Translate the
heading, then the description, then that category's item notes before
moving on. Leave an unseen overview until last. Solo practice permits only
the first two priorities. In Original mode eligible prefetch stays low
priority and never displaces a reader waiting for a translation.

- Keep at most one viewed build, one active build and one recent favorite.
  Merge overlapping work. Replace stale interest instead of appending every
  field. Never enumerate historical favorites on startup or list open.
  Never schedule a build merely because its hero is a matchmaking candidate.
- Read cache and detect language immediately on preview selection. Wait
  for a stable selection before new inference. Skip this delay for explicit
  Use Build, shop opening, starring or switching back to Translated.
- Going from preview to use preserves the same build's work and reorders
  it for the new surface. On another selection drop unstarted work for
  abandoned previews, unless still eligible above. Stop work with no
  remaining consumer when safe. Keep valid completions.
- For a previously accepted view, reuse completed in-memory translations
  during scrolling and the first stationary observation. Retain previously
  painted rows up to one viewport beyond the edges. Keep the one bound
  overview in its parent's local coordinates even outside that range.
  Let the game clip it. Wait for stable geometry before placing it again,
  since window position and scroll offset can change on separate ticks.
  Exclude clipped text from the visible queue and counts.
  Invalidate on a selection, revision, source, language or binding change.
  Keep transient tooltips and busy indicators separate. Do not issue a
  new lookup or commit a late reply while the view is moving.
- Ignore targets passing under the pointer during scrolling. Track the item
  **and note** together. Run scroll-settle and hover timers concurrently.
  When both pass, prioritize the still-hovered note without new pointer
  movement. A passing hover can fall back to normal build priority without
  creating its own backlog.
- Recheck the current view, target, source, item, segment and panel binding
  before painting. A new subscriber can reuse the same translation. A late
  result for an old binding cannot draw there, even after a scroll delay.
  Discard incomplete generations. Separate cancellation from a failed
  translation. On engine failure, pause dispatch and recover centrally.

## Official names

The build selects active item definitions, heroes and their signature
abilities and joins their resource tokens to English labels. Resolve
[reviewed spellings](distribution/dictionary-v1.json) directly against
this stock index at build time and again on update. Reject ambiguous, missing or wrong-kind
targets and any key that shadows a stock spelling or another alias.
The HUD index contains the type, token and normalized name fingerprints.
The source bundle also includes the editable alias file. An ambiguous match
reserves its span and supplies no label. Keep reviewed common-word cues
and the manual stat glossary separate from generated identifiers.

[HUD name handling](distribution/hud/official-terms.js) reads localized
labels from the game. A field containing only names and separators needs
no inference. In mixed prose, substitute a numbered reference per occurrence
before lookup and inference. This keeps the English command checks active
even when a localized label contains Japanese text. Restore the current
game label or retain the original spelling if the resource is missing.
Reject missing, duplicated or unknown references. Apply the same checks
on cache reads before displaying any translation.

## Community dictionary

The [feed](distribution/runtime/dictionary.mjs) reads the public main-branch
JSON with no credentials, redirects, referrer, identifiers or query string.
The service worker only pins engine assets. The HUD ships a default snapshot.
Restore saved data before the first lookup. Retry a missed startup transfer
locally on an idle grant. A successful check runs at most once per browser
session. A saved revision with a recent check suppresses another check for
six hours across restarts. After a failed request, allow another check on
a later grant after a minute. Cancelling a grant never counts as success.

Use the closed-shop maintenance window after 1.5 seconds in a safe Hideout.
The owner must have drained inference. The grant lasts at most 2.5 seconds.
Revoke on other commands, cover or loss of permission. Only the current
grant may acknowledge a complete new snapshot. Preserve the existing copy
if any part is missing or incompatible. The browser and HUD share the
[validator](distribution/runtime/dictionary-data.mjs). The HUD must also
resolve aliases against its bundled stock names before the browser saves.

Build a new matcher off to the side. Swap it only at a confirmed idle
tick or when restoring before startup. Clear the old in-memory display
bindings. The disk cache still uses the actual prepared input. Localized
names can rebind to a compatible saved template. Recheck vocabulary and
shopping contradictions before display. An approved replacement can repair
a rejected hit only if the saved row has not changed since lookup.

## Translation storage

Persist translations across game restarts. Reuse a result across authors,
copies and build revisions when the model, target and **exact input
supplied to the model** match. This includes any supplied context and relevant
glossary or instruction changes. Include any other output-affecting setting,
such as the UI language used for item names, when it changes the result.
Build and version identifiers can locate fields and track changes. They are
insufficient to establish a cache hit.

The HUD scopes restored text by the UI locale. The embedded browser hashes
the prepared request and stores model output before restoration. A reference
in saved text always resolves through the current field's own bindings.
Never use restored names from another field or an earlier locale.

A purchase-order edit alone can reuse all identical inputs. A changed note
invalidates its own result. A changed heading also affects the notes that
received it as context. Reuse unaffected entries and translate only misses.

For progressive display include the exact unit, boundary context and any
output restoration rules that affect reuse. Never join translations from
incompatible models, targets or segmentation. Save only validated complete
units. A canceled, truncated, malformed or failed result is never a hit.

| Tier | Contents and lifetime |
| --- | --- |
| L1 in memory | Bounded set for the viewed and active builds plus recent entries. Warm from saved text as fields become available. Release at game exit. Target the first drawing frame without flashing the original. |
| L2 on disk | Reusable translations across launches. Populate L1 on hit. Target a visible hit within 100 ms. Measure the full path, including any browser round trip. |

Saved translations require no player action. After 1.5 seconds with the
shop confirmed closed in the Hideout, the HUD can grant one maintenance
window of up to 2.5 seconds. Require a ready engine, a drained inference
queue and permission for new work. Check the current view and session.
Reopening the shop, a new command, a safety veto or expiration revokes
the window. Roll back any transaction still in progress. Never start
maintenance in a match or in an unknown state.

Batch recent reads in memory. At 3,840 rows, trim to 3,584 before retrying
deferred writes. Prefer obsolete models, then older access times. Protect
up to 384 recently accessed results and 384 equipped-build results seen by
this page. There is no age-only expiry for translations. The engine,
model and settings are separate. Respect the existing database barrier if
an earlier version clears saved translations. Never clear shared game data.

## Model lifecycle

Allow at most one GPU-resident translation model. Coalesce duplicate
downloads and loads. Do not dispatch inference during release. Validate
the current state and operation before publishing any asynchronous result.

### Installation and recovery

- Start automatically at the first main menu. Check device
  support before a large transfer. Use pinned, verified assets and keep the
  UI playable. Once complete, start the page, engine, tokenizer and model
  locally without waiting for a network check, including after restart
  when the host is down and the note is new.
- Keep complete verified files across interruptions and VPK updates.
  Verify expected size and SHA-256. Fetch only changed, missing or corrupt
  files. Restart an unfinished file from its beginning. Prefer officially
  supported shards. Avoid duplicate persistent model copies.
- Limit automatic retries for transient errors with increasing delays.
  Stop on non-recoverable failures. After exhaustion, offer manual recovery
  when possible. Distinguish missing assets, lack of space, device failure
  and an unsupported language pair. Never retry during a match.
- Before acquiring a replacement check available disk space and browser
  quota where observable. Handle failed writes even after a successful
  estimate. On insufficient space, defer automatically, keep a compatible
  old model usable and explain the hold. Never delete it to make room.
  Recheck on menu return or next launch and resume when possible.

### Replacing a model

1. Reuse an unchanged verified model. During a genuine update keep the old
   installation on disk while acquiring and verifying its replacement.
   A compatible old model may still translate. Preserve language settings.
   No extra in-game confirmation or “Later” action in the first release.
2. Start the switch at an idle menu with the shop closed, outside search.
   A shop opening or search start **before old model release** defers the
   switch. **After release**, continue loading the new one through those
   events to avoid restart loops. Match acceptance always interrupts.
3. Close the saved file, reopen it from storage, load it and run actual
   uncached inference. A successful ordinary request may replace a small
   smoke test. Require normal completion and nonempty, usable output with
   no runaway repetition. Run this operational check on update only.
   Translation quality is a separate release decision.
4. On success commit the new model and promptly delete the old model and
   temporary files in the same session, subject to game-state restrictions.
   Invalidate incompatible translations and prune them at the next permitted
   opportunity. On failure preserve the old installation, restore it where
   compatible and apply bounded recovery. If interrupted, retain verified
   files and recheck eligibility before resuming.

Keep the active model's capabilities and cache identity together until
replacement succeeds. Recheck the selected target at cutover. Never silently
switch languages or reuse the previous model's results for a new one.
If a future update drops a manually selected target, keep originals visible.
The exact prompt for that migration remains open.

### Distribution and removal

For model changes, lead the GameBanana update title and first change with
the one-time setup requirement. Suggest updating after play if time is
short. Include verified download size, temporary space, measured setup
time where available, settings and cache impact, match pause and automatic
cleanup behavior. Flag engine-only preparation when required. Avoid a
reset warning for routine UI changes. Verify the notice in Deadlock Mod
Manager (DMM). Its [v2.3.0 update view](https://github.com/deadlock-mod-manager/deadlock-mod-manager/blob/v2.3.0/apps/desktop/src/components/my-mods/update-changelog.tsx#L19-L54)
may omit entries on fetch failure.

In the beta, removing the VPK in DMM or manually stops the mod. DMM has
no verified way to clear the running browser's storage after the VPK is
gone. Do not install a watcher or delete the shared browser profile.
[Model storage](distribution/runtime/model-storage.js) keeps the model and
its verification marker in a dedicated bucket. On open or renewal request
expiry 30 days from now and verify that the browser accepted it. The
browser chooses when to reclaim the data. Neither a disabled mod nor a
long break renews the deadline. If data is gone, repeat setup online.

The runtime cache, service worker, saved translations and preferences can
outlive the model. Translation maintenance runs only while the mod is active.
A future integration would need supported ownership and removal
events that distinguish uninstall from disable, update and cancellation.
