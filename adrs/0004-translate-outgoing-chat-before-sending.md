# Translate outgoing chat before sending

**Scope** `modules/chat-translator/`

**Status** Accepted on 2026-12-14. The chat integration, model and match
performance are unverified. The checks below define evidence to collect.

## Context

A player typing a call in their own language wants other players to
receive it in English. Posting a correction would leave both messages
visible. Waiting for confirmation would keep the player out of the
action. Sending translations in completion order could reverse a call.

## Decision

Translate the player's own typed team and all-chat messages during a
match. Leave incoming text, spectator chat, pings and voice alone. The
first release does not support running Kind Chat alongside this mod.
Both would need control of the same submission.

**Submit once and return to play immediately.** Only the normal send action
commits a message. Capture its destination and text, close the composer
and release input focus without waiting for language detection or
translation. Typing, committing a word with an input method editor (IME)
and cancelling a draft must never send anything.

**Keep one first-in, first-out queue for both channels.** Preserve input
order across languages. If the player submits `今は入らないで` followed by
`go now`, the game must receive the following handoffs in order.

| First translation | First handoff | Second handoff |
| --- | --- | --- |
| Succeeds | `Don't go in yet.` | `go now` |
| Fails or times out | `今は入らないで` | `go now` |

**Keep the chat UI in control of sending.** Only the UI can submit to the
game. The translator returns text for one request. It cannot choose a
destination or trigger a send. Preserve the game's own chat permissions,
limits and rejection behavior. The ordering guarantee ends at handoff.

**Protect gameplay first.** Reject a candidate that repeatedly causes
hitches, even if it translates faster and passes the aggregate frame-time
check. With equal meaning and otherwise passing results, prefer a smooth
600 ms translation over a 200 ms translation that repeatedly interrupts
play. These times illustrate the tradeoff. Neither sets a deadline.

**Make pauses visible and let the player resume.** Busy fights can slow
the game without any translation work. Keep translating through ordinary
load changes. If translation must pause, show the player that chat will
send originals and offer a **Resume translation** button in chat.

### What the player installs

Deliver **one mod through Deadlock Mod Manager (DMM)**. No companion app,
local server, API key, manual model placement or developer tools. Bundle a
verified model or obtain it automatically during first setup. Either route
must translate a new message locally after a full restart with the model
host unavailable. Deadlock's normal game connection is separate.

Choose a route after verifying redistribution or download terms, supported
devices, storage requirements and restart behavior. Prefer the smaller
initial transfer when both pass the same checks. Pin the model, tokenizer
and runtime versions. Verify expected sizes and hashes before activation.
Retain a tested rollback path until the replacement passes an uncached
translation. Do not fetch or replace assets during play.

Show setup progress, failure and recovery outside a match. Tell the player
before use that failures can send their original wording. If setup is
incomplete, a device is unsupported or the model cannot load, keep chat
usable and indicate locally that originals will be sent.

### Model residency

Keep **one small multilingual model ready for the whole match**. Retain
the worker and weights across quiet periods. Run inference only for
submitted text during play. No idle expiry, periodic warm-up, speculative
translation or per-frame polling to keep the worker alive.

| Transition | Required behavior |
| --- | --- |
| Main menu or matchmaking | For a new worker, verify local assets, load one model and warm it up with an authored short call through the real translation path. Validate and discard the result without posting it. A loader notification alone does not establish readiness. |
| Match accepted | Give the game priority. Keep a ready worker. If preparation is incomplete, cancel it where safe, invalidate late completions and indicate that originals will be sent for this match. Never delay entry. |
| Loading, play or reconnect | No model loads, downloads, replacements or backend switches. Reuse only a confirmed healthy resident worker. If it is lost, keep chat usable with originals until safe recovery outside play. |
| Match ends | Invalidate the old session and discard queued messages and request state. Reassess resources in the menu. Reuse a healthy worker for the next match when possible. |
| Mod disabled or game exits | Stop work and release the worker and runtime allocations. Keep verified files for offline reuse when disabled. |

Separate worker readiness from permission to translate. A reconnect,
successful preparation or reuse across matches cannot override a pause
that requires **Resume translation**. Never reuse a previous session's
message bindings.

### Data boundaries

Keep the submitted body on the player's PC until the normal game handoff.
Send no text to a translation service, download host or analytics endpoint.
Give the model only this submission's text and fixed translation context.
Do not retain chat history, write bodies to logs or reuse conversation
state. Release message data on handoff or discard. Keep model assets
separate from message data. Use authored fixtures and follow the
[evaluation data policy](0002-separate-private-evaluation-data.md).

## Implementation order

### 1. Prove the chat path before selecting a model

Start with a delayed, fixed translation and a simulated recipient. Trace
the native submit event, text and destination, the point at which the
original can be withheld, focus release and a later handoff independent
of the current composer. Find a reliable session boundary and distinguish
player submissions from the mod's own handoffs. Record the client version,
UI entry points, observed behavior and unsupported assumptions.

For example, submit a team message, return to movement and open a new
all-chat draft before the delayed reply. The team must get one replacement
and the draft must remain intact. If the only available send action consumes
the currently open draft, this test fails. That would be an integration
constraint, separate from a network failure after a valid handoff.

A simulated recipient can prove ordering but cannot prove what the game
accepts. Verify the same path in an authorized controlled session before
declaring it viable. Never send test messages to unsuspecting players.
If a required capability is missing, document the smallest failing case,
what was tried and which player guarantee would change. Explore alternatives
within the installation and interaction constraints. Return for a design
decision if none works. Do not substitute a demo for the missing capability.

### 2. Implement ordered delivery and recovery

#### Message lifecycle

1. **Accept.** Before detection, assign a monotonically increasing ID
   within a session and bind it to the submitted body and channel. A new
   draft cannot change that binding. Two identical submissions get two IDs.
2. **Classify.** Detect the language automatically. Use the pinned model's
   documented source-to-English pairs as the support list. Publish the
   quality-verified subset separately. Attempt all supported non-English
   inputs, including unreviewed pairs. Translate mixed calls as a whole
   if the non-English meaning is clear and all required pairs are supported.
   Otherwise preserve the input. Pass English, ambiguous shorthand and
   unsupported languages through unchanged. Latin letters alone do not
   establish English.
3. **Resolve once.** Complete the entry with either validated English or
   the original. A failure or expired deadline selects the original.
   Ignore every later completion for that entry, even while it waits.
4. **Drain in order.** Only a ready head can be handed off. Recheck its
   session, destination and permission immediately before sending. Discard
   invalid entries. Mark the attempt consumed before invoking the game so
   a synchronous callback cannot duplicate it. Keep the mod's own handoff
   out of the player submit path. Advance without waiting for another key.
5. **Dispose.** Never retry a rejected or uncertain send with either body.
   Preserve native feedback. If it is missing, distinguish a rejected send
   from unknown delivery locally. On disconnect, session loss, disable or
   teardown, invalidate pending entries and their timers. Ignore stale results
   even if a new session reuses an ID.

#### Translation failures and recovery

Use one inference at a time initially. The UI owns three finite deadlines
on a monotonic clock, independent of worker progress. Bind each attempt
to the session, submission and worker generation. A duplicate or stale
event cannot extend a deadline, free a newer worker or change a result.

| Phase | Start | What ends the wait |
| --- | --- | --- |
| Dispatch | Before the UI posts an entry to an idle worker | The UI receives a matching acceptance before the dispatch deadline. The worker acknowledges before detection. |
| Translation | When the UI accepts that acknowledgement | The queue commits a complete, validated result strictly before the length-based deadline. The worker starts detection only once the UI authorizes it. Include detection, return transport and validation. Exclude prior queue wait and subsequent FIFO wait. |
| Recovery | When an attempt ends without confirmed worker availability | The worker confirms prior work has stopped and it can accept new work, or the health deadline expires. |

At each transition compare the UI clock with the deadline even if the
timer callback is delayed. Equality is late. A dispatch error, missing
acknowledgement, invalid result or timeout resolves the entry once with
its original. Ignore late replies. Calibrate dispatch and health limits
from measured handoff, cancellation and cleanup times under load. Record
both limits before testing. Require a direct readiness check before reuse.
A delayed UI timer alone cannot establish worker failure. If the worker
cannot confirm readiness before the health deadline, retire it.

**Track worker occupancy separately from message lifetime.** Start
monitoring before dispatch. Keep monitoring until confirmed idle or
retired, even after successful delivery, cancellation, queue overflow,
pause or session change. Keep only control IDs and timing after disposal.
If the worker is ready, an isolated error affects only that entry.
If an attempt ends while it is busy or its status is unknown, stop
dispatch and start bounded recovery immediately. Request cancellation
where applicable. New entries cannot reset this deadline.
Drain unresolved entries as originals, preserve ready results and pass
new entries through in order. Show a local indication.
Never wait for cancellation to send chat.

A successful check permits future dispatch only when translation is
enabled. Immediately retire a lost worker or failed device. After
retirement require a safe reset and self-check outside play. Never
start a second model alongside a stuck one.

Set a finite queue capacity before testing. If admitting a new entry
would overflow it, resolve unfinished entries with originals and drain
in order, preserving ready results. Apply the same worker recovery rule
even if the queue is now empty. Admit the new entry only if there is
room. Otherwise notify the player locally and retain the unsent draft
without stealing focus. Never silently evict older entries. Test both
at capacity and one entry beyond it.

#### When to pause and how to resume

Reserve a **performance pause** for repeated evidence that the translator
itself cannot safely continue. Require a validated signal specific to its
work across separate submissions, such as repeated failure to release
inference resources within a tested safety budget. A busy fight, low FPS,
high overall GPU use, queue depth or slow translations alone never qualify.
Do not count multiple frames from one stall as separate incidents.

Before enabling a trigger, document its signal, threshold, observation
window and reset rule. Reproduce the problem with translation active
and rule out false pauses in matched busy scenes with translation off
and with healthy translation on. If attribution is unreliable, leave
that trigger off. Confirmed worker failure still stops inference.

- **On pause or worker loss**, stop dispatch, invalidate outstanding
  message callbacks and timers, preserve ready results and resolve
  unfinished entries with their originals. Drain in order without waiting
  for cancellation. New submissions pass through unchanged while paused.
- **While paused**, keep a local indicator visible beside the chat input
  whenever it opens, for example `Translation paused · Sending originals`
  and a **Resume translation** button. Preserve the draft, channel, IME
  and focus. Never post the status to chat or interrupt play with a modal.
  Show the reason if recovery requires leaving the match.
- **On explicit resume**, use the already loaded worker only if prior
  work has stopped and it is ready. Allow a single readiness check at a
  time. Do not reload assets in a match. On failure stay paused and show
  why. A crash or device loss disables the button until safe recovery.
  A successful resume clears old performance evidence and applies only
  to future submissions. Never replay originals. Improved FPS, elapsed
  time or reopening chat cannot resume translation. Ignore checks from
  a previous session, worker or pause, including a late health check
  that would otherwise restore dispatch.

#### Required checks without a game or model

Use a fake clock, a translator that can hang or reply out of order, and
a recording recipient. Assert the exact sequence of attempted handoffs
including destination and body. Check that no later callback adds another.

| Scenario | Required result |
| --- | --- |
| IME commit, Escape, then a real submit | Only the submitted message enters the queue. |
| Hold a team call, open all-chat and start typing | The first result goes only to team. The second draft and focus survive. |
| Team A, all B, team C finish C, B, A | A, B, C once each to their original channels. |
| Two identical submissions and duplicate callbacks | Two handoffs in order. Re-entering the submit handler during handoff creates no third entry. |
| A never acknowledges dispatch, then English B arrives | At dispatch expiry hand off both originals in order without another key. A late acknowledgement cannot restart translation. |
| Capacity two, A hangs, B waits, C overflows before A expires | A and B drain as originals. C also passes through once while recovery runs. With no worker response the independent health deadline retires it. |
| Worker finishes at 950 ms, queue validates at 1,020 ms for a 1,000 ms translation limit | Only the original is handed off. Conversely, a result committed at 950 ms remains valid while waiting behind an earlier entry. |
| Supported but unreviewed source, then an unsupported source | Attempt the first and validate its result. Pass the second through unchanged without translation. |
| A hangs, B needs translation, C is English | At A's deadline send A, B and C in order as originals without further input, even if A never releases its worker. Ignore late A. |
| Result just before, exactly at and after expiry | Only the first case uses the result. Test with the timeout callback deliberately delayed. |
| Session lost, old callback and timeout after reconnect | No old handoff. A new submission with the same ID still works. |
| Destination invalid, game rejects or outcome unknown | Skip invalid destinations. Never retry an attempted send. The next valid entry progresses. |
| Invalid output, including empty, truncated and over-limit text | One original handoff followed by a successful translation on the same healthy worker. |
| Busy fight, long frames, isolated timeout on a ready worker | No pause. The timed-out message uses its original. The next call translates. |
| A slow cancellation completes within the health deadline | Originals keep moving. No performance pause or replay. The next call translates. |
| Confirmed performance pause during a burst | Ready results survive. Pending and new originals drain in order once. Late replies are ignored. |
| Earlier health check succeeds after a pause | Translation stays paused until the player resumes it. |
| Reopen chat after FPS recovers | Pause indicator and button remain. No automatic restart or repeated notification. |
| Double-click Resume, then fail the readiness check | One check runs. Chat stays usable in original mode with a reason shown. |
| Resume successfully during play | Only new messages translate. A stale incident cannot immediately pause translation again. |
| Worker dies, then resets outside play | Pending originals drain. Resume requires a healthy worker and player action. Old replies are ignored. |
| Match accepted before warm-up completes | Entry proceeds. A late success cannot enable translation or post the warm-up text. New messages use originals. |
| Ready worker, then 30 simulated minutes without chat | No inference, unload or reload. The next submitted call uses the same worker. |
| Reconnect with the worker present or lost | Discard pending messages. Reuse only a healthy worker when permitted. Never load a replacement during play. |
| Missing, interrupted or corrupt model setup | No inference on unverified assets. Preserve a working installation or pass through originals. |

### 3. Select and verify the translation engine

#### Validating translations

Accept one complete, nonempty, plain-text message within the game's
verified send limit. Check the actual unit on the target client. Test the
boundary with both Latin and multibyte text. Reject incomplete generation,
explanations, multiple alternatives, added lines, abnormal loops, control
characters and output that would be interpreted as a command. On invalid
output use the original once, subject to the game's own checks. Never
truncate or split a translation to fit. Rejecting a bad result must not
disable a healthy worker.

Freeze authored development, regression and unseen sets separately.
Include slang, misspellings, short replies and long text. Keep paraphrases
together. Review the final text sent for meaning, allowing natural variants.

| Input | Required behavior |
| --- | --- |
| `gg`, `Ivy`, `mid?`, `wait 5s` | Preserve each exactly. |
| `今は入らないで` | Keep the negative instruction and timing. |
| `俺が行く` | The speaker will go. Do not instruct someone else to go. |
| `右じゃなくて左` | Choose left and reject right. |
| `Ivy、あと5秒待って` | Ask Ivy to wait five more seconds. |
| `necesito ayuda` | Recognize a request for help despite all-Latin input. |

#### Scoring unseen calls

Before seeing outputs, record each authored call's intended action,
speaker, target, polarity, timing, quantities, conditions and acceptable
variants. Have a reviewer fluent in both languages who did not tune the
candidate score the final handoff blind to model identity. A separate
reviewing agent may fill this role. Review the whole message.
Use the most severe applicable error.

| Grade | Decision rule |
| --- | --- |
| Pass | Faithful, natural English or an exact required pass-through. |
| Minor | Awkward wording with no loss of meaning or change in action. |
| Major | Missing or distorted meaning without a critical change. |
| Critical | Reverses or invents a call, changes who should do what, or changes a direction, condition, number or time. |
| Fallback | A required translation produced only the original or no handoff, including a missed detection or timeout. |
| Unverified | Meaning or evidence is unclear, or reviewers disagree. |

For example, given `右守って`, accept `Defend right.` A version that
changes the request to a personal promise or says left is critical.
Grade expected pass-through controls separately and require exact text.
Assess fidelity separately from runtime output validation.

Score the first attempt for each frozen case, including a timeout.
Record generation settings and seed where supported. Report repeat runs
separately. They cannot replace a miss. A critical change in any run
still disqualifies the candidate. Pass and Minor count as faithful. For
each translation pair, divide their combined count by **all** assigned
translation cases. Count Major and Fallback as misses.
Any Critical fails the candidate. Keep Unverified in the denominator and
block sign-off until a second independent bilingual reviewer adjudicates
against the frozen intent. If still unresolved, report the block. Never
drop or replace difficult cases after scoring. After tuning, retain the
failure as a regression and repeat on fresh unseen inputs.

#### Model and performance checks

Try a small multilingual model in the game's embedded browser first.
Follow [Build Translator's separation of responsibilities](0003-separate-translation-work-from-game-state-and-display.md)
for the model and UI. Its [runtime](../modules/build-translator/RUNTIME.md#game-states)
stops inference during matches. Its [Hideout measurements](../modules/build-translator/README.md#paired-menu-comparison)
do not qualify a model for this workload. Compare CPU (including
WebAssembly SIMD), GPU and feasible mixed configurations. Select the
backend before the match.
Include small translation-specific models and quantized variants. Judge
them by measured quality and game impact. Residency does not require GPU use.

Compare candidates on identical inputs and a fixed reference configuration.
Record first use, steady use and bursts separately. Include cold start,
long messages, model loss and recovery. Measure submit to focus release,
worker time, queue wait and submit to game handoff separately. Include
failures and timeouts in the report. Never count a fast fallback as a fast
translation.

Calibrate deadlines by Unicode code point count on successful translations
before the final run. Record the ranges, sample counts, observed tail
latencies and chosen finite limits. Use a monotonic clock. Repeat at each
boundary with the final model. A typical short call should reach the game
in under one second including queue wait. This target is separate from
worker deadlines.

#### Verifying residency

- Verify that the same worker survives the menu-to-match transition.
  Record loads, warm-ups and translation requests separately. Exercise
  incomplete setup as a separate fault test.
- Time an unseen short call at match start, after 15 and 30 minutes
  without chat in separate runs, and after reconnect with a ready worker.
  Report each condition separately from steady play. Require a faithful
  English handoff in under one second without reloading in each of these
  checks. Count unexpected unavailability and original fallbacks as misses.
- Compare 30 minutes of no chat against stock play and the unloaded mod,
  including busy scenes and limited memory. Require zero idle inference
  and apply the same game-impact checks as for active translation.
- Across three consecutive matches, check for duplicate workers, stale
  replies and retained allocations. Verify actual resource release after
  disable and exit. A closed panel alone does not prove release.

If idle residency alone harms play, try a smaller model, lower precision
or a different CPU/GPU allocation and repeat the quality and performance
checks. Pausing inference leaves resident memory occupied. If only active
translation causes hitches, reduce inference cost and retest.

#### Measuring game impact

Use the same client build, hardware, graphics settings, resolution, frame
cap and scene for each comparison. Record the actual CPU and GPU work.
Do not assume one backend is faster from its name. Compare stock play,
the mod without a loaded model, the idle resident model, single calls,
long calls, bursts and recovery. Include both quiet and busy scenes.
Compare each workload separately and alternate the run order.

Use an independent record of presented frame intervals. Align it with
submit, focus release, inference start, completion and handoff on a common
clock. UI ticks alone cannot establish game smoothness. Record intervals
that began before submission separately. For each call or burst inspect
the longest frame from submission through a fixed period after both
handoff and inference have ended. Include work that continues after a
timeout. Start with a 500 ms follow-up window and match total duration
in the control. If work never stops, report a recovery failure. Record
peak RAM and VRAM, allocation failures and growth over repeated matches.

Pair each active workload with the same input and focus events, model
resident and translation disabled. Use a recording recipient in both.
Match control windows to the active run's phase boundaries by offset
from submission. Compare against stock separately to catch costs shared
by both runs. If the clocks cannot be aligned or a control is missing,
mark that comparison unverified.

Use these comparisons to select a model before release. They require
paired observations. A low frame rate in a live match by itself cannot
identify translation as the cause. Do not use the offline thresholds as
an automatic switch during play.

#### Who decides whether the first release passes

- **Mandatory behavior.** The decisions, delivery and recovery checks,
  fixed examples, privacy, integration and packaging requirements must
  all pass. Never accept a critical meaning change or a rewritten control.
- **Release criteria.** Apply the first-release checks below as written
  until the maintainer explicitly approves a revision to this record.
  Freeze hardware, game build, settings, input sets and timing limits
  before ranking candidates. Record revisions and rerun affected checks.
  If no candidate passes, report failures and alternatives to the
  maintainer. Implementers cannot waive checks or relax thresholds.
- **Optimization goals.** Only the table immediately below is advisory.
  Exceeding a reference alone does not fail a candidate. Measure transfer
  size separately from additional idle and peak memory relative to stock.

These criteria specify targets. No results have been measured. Use a
recording recipient for bulk tests to avoid posting to chat.

| Metric | Aim | Comparison reference |
| --- | ---: | ---: |
| Model download, including bundled weights | 100 MB or less | 500 MB |
| Additional VRAM | 256 MiB or less | 512 MiB |
| Additional RAM | 512 MiB or less | 1 GiB |
| Median short-call latency | 200 ms or less | 500 ms |
| Short-call p95 latency | 500 ms or less | Under 1 s |

#### First-release checks

- **Meaning.** Require Pass or Minor on fixed translations and exact
  preservation on controls. Reserve at least 50
  previously unseen Japanese calls, 20 in another supported language
  and 20 English or ambiguous controls. Require at least 95% faithful
  translations per tested pair using the grading rules above. Use exact
  ratios without rounding. For 50 cases, 48 meet the rate and 47 fall short.
- **Startup.** With verified assets installed, run ten consecutive full
  launches per reference configuration in an authorized controlled test.
  Start each match as soon as the game allows, without waiting for the
  mod. Record preparation time available. Require readiness at acceptance
  in all ten. In each run require the first unseen short Japanese call
  at match start to reach handoff in faithful English in under one second.
  Report both counts out of ten. A missed readiness check also counts
  as a first-call miss, even if the original is sent immediately.
  Never replace a missed run. Separately require a successful clean
  install and correct fallback during deliberately interrupted setup.
  Report successes and attempts for each. Neither enters the ten launches.
- **Residency.** Require each separate 15-minute, 30-minute and healthy
  reconnect check above to pass. Report each count over all planned
  trials, with at least one trial per condition. Include unexpected
  failures. A deliberately lost worker belongs to the recovery suite.
- **Latency.** Use at least 100 fresh, clearly translatable Japanese calls
  of 1–30 code points during steady play. Require at least 95% to reach handoff
  with a faithful translation in under one second. Report median, p95, p99,
  worst case and fallback count. Check first use and post-idle calls
  separately as described above. Report cold setup outside play and a
  burst of three submissions within one second using a simulated recipient.
- **Sustained impact.** Use three matched pairs per workload and scene,
  with equal windows of at least 1,000 presented intervals per run. Use
  nearest-rank percentiles. Reject a candidate if its p99 frame time
  exceeds 105% of stock in at least two pairs for any workload. Do not
  average quiet and busy scenes together.
- **Brief hitches.** A single slow frame can disappear from p99. For each
  matched submission compare the longest frame with translation on and
  off. Flag a peak that exceeds the control peak by at least the median
  frame interval of the control run.
  Reject a repeatable excess in the same phase in at least two of three
  pairs. Investigate any smaller reproducible interruption reported during
  play. Passing the numeric screen cannot override a confirmed hitch.
- **Responsiveness.** Require focus release by the next UI frame. Reject
  reproducible input stalls, crashes, memory exhaustion or sustained
  resource growth across sessions.
- **Selection.** Disqualify any candidate that fails a mandatory check.
  Among passing candidates prefer fewer meaning errors, then smaller
  frame-time impact, then lower p95 latency. If none passes, report the
  failed cases and continue testing alternatives within scope. Do not
  relax requirements silently.

### 4. Verify the installed mod and report completion

Record the tested commit, game and DMM versions, OS, hardware, settings,
model identifiers and checksums. For each check record expected and
observed results and mark it passed, failed or unverified. Keep synthetic
checks, game observations and estimates separate.

- **Clean build.** Follow [Development](../DEVELOPMENT.md). Create the
  module README with public prerequisites, exact build, check and package
  commands, supported configurations, limitations and a link here. Update
  the catalog with the implementation. Rebuild from a clean checkout and
  run the offline checks without private data, game, model or GPU.
- **Integration.** Demonstrate both channels on the target client with
  controlled recipients in an authorized session. Verify the original is
  withheld, focus returns, the replacement arrives once, a new draft is
  untouched and session changes cancel pending work. Verify the pause
  indicator and button with a live draft and IME composition. Check that
  resuming neither sends the draft nor changes its destination.
- **Privacy.** Use unique synthetic markers for a submitted body, a
  distinct fake translation and an unrelated incoming message. With a
  recording recipient, check success, timeout, cancellation, errors and
  restart. Check the real model input boundary as well as the fake.
  Inspect mod network requests (including setup, updates and diagnostics),
  logs, browser history and storage, caches and the unpacked release for
  raw and encoded markers. Only the submitted marker may enter the model.
  Require no markers in mod traffic, retained data, logs or distribution
  files. Verify an empty conversation after restart. Keep only reviewed
  test results. Any required path that cannot be observed is unverified.
- **Package.** Inspect the DMM archive, endpoints, dependencies, required
  notices and redistribution terms. Install from the archive on a clean
  system. Demonstrate first use, offline translation after restart, a
  failed update and recovery. Check disable, re-enable and removal. Stock
  chat must work after removal. Account for residual assets and verify a
  documented cleanup path that preserves unrelated data.
- **Report.** Provide the package checksum, commands, acceptance results,
  model comparison and unresolved limitations. Require all steps above
  to pass, including the offline suite, residency and release checks,
  output checks and first-release criteria. A failed or unverified
  check blocks a completion claim. Record the smallest missing observation
  and how to obtain it. A demo or successful build alone is insufficient.

This record grants no permission to run the game, send real messages,
publish a test endpoint or distribute a release. Keep working on independent
offline checks when a live step needs authorization.

## Consequences

One action returns control immediately. A slow message can delay a later
English reply, even on the other channel. Original-text fallback keeps chat
available but exposes the player's wording. Passing ambiguous text through
can leave short foreign phrases untranslated. Local inference avoids a
remote translation dependency but competes with the game for resources.
Keeping weights resident costs memory even in a silent match. Loading
on first send or unloading after inactivity would move setup work onto
the next call, potentially during a busy fight.

The implementer may choose the internal layout, language detector, model,
runtime, quantization, packaging route and measured timeout values within
these requirements. Record the evidence for those choices. Revisit this
decision before changing the send interaction, ordering, audience, privacy
boundary, fallback, residency or installation requirements.
