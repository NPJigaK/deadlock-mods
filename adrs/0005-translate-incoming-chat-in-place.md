# Translate each incoming chat message independently

**Scope** `modules/incoming-chat-translator/`

**Status** Accepted on 2026-12-14. Chat integration, model suitability
and in-match performance remain unverified.

## Context

A player wants to read what other players type without copying text or
requesting a translation for each message. Short replies often omit the
subject. A translator that fills in the gap from nearby messages can
attribute a call to a player who never made it.

## Decision

### First-release requirements

The mod must work on its own and translate new messages locally during
play. Preserve the game's audience, mute rules, sender and message
order. Both the two-level display (translation above a readable original)
and on-demand translation of visible history are required for the first
release. Each must work in the installed mod. A desktop demonstration
or cache-only match does not establish readiness.

Implementers may choose the model, packaging route, scheduling mechanism
and progress indicator within these requirements. Persistent translations,
extended reading time and sharing resources with other mods are optional
experiments. If a required capability proves unavailable, test alternative
approaches, record the evidence and return for a design decision before
dropping or weakening it. Continue independent checks where possible.

### One message per translation

Translate each message as an independent unit. The only chat
text supplied to the translator is that message's body. Never include
earlier or later messages, their translations or a conversation summary.
Do not carry conversation state between requests, even for the same
speaker. Preserve what the player wrote without adding advice, resolving
references from other messages or rewriting the call.

For example, after `push left?`, a Japanese translation of `not yet`
could be `まだ`. Expanding the reply to `まだ左を押さないで` adds a
direction and an instruction that the second player did not type.

### Local translation only

Run language detection and translation on the player's PC, including
during matches. The mod must never send chat text, translations or
message metadata off the PC, including through diagnostics. Once the
required files are installed, translating a new message must work without
network access by the mod.

If local inference is unavailable, serve valid cache hits. For a miss,
show the original and clear any progress indicator. Never fall back to
a remote translation service.

### Model delivery

Start with a single VPK that downloads the model during initial setup.
Reuse the installed model across game restarts. Keep a VPK that
bundles the model and runtime as the alternative to test. Both designs
run translation inside the game without a separate companion app.
This sets the evaluation order and leaves the release lineup open.

### Automatic setup and recovery

Follow Build Translator's [automatic installation policy](../modules/build-translator/RUNTIME.md#installation-and-recovery)
for the download design. Disclose the download size, temporary space and
automatic setup on the distribution page before installation. Start at
the first confirmed main menu without a confirmation dialog. Check device
support and available storage where observable before a large transfer.
Show progress without taking focus or blocking play.

Pin file versions, sizes and SHA-256 hashes in the VPK's manifest.
Verify each download against that manifest before use. Reuse
verified files across restarts and VPK updates. Fetch only missing,
changed or corrupt files. Launch a complete installation locally without
waiting for the host. Retry transient failures with increasing delays and
a finite limit. Explain failures and offer a manual retry when useful.

While matchmaking, continue initial setup only if it stays low impact.
Pause transfers, verification, retries and model changes on match
acceptance, loading, play, reconnect or loss of game state, even if the
acceptance event was missed. Keep a ready, compatible model available
for chat inference under load control. If none is ready, serve cache
hits and originals for that match. Resume setup automatically on confirmed
menu return. Reuse verified files and restart each incomplete file from
the beginning.

Apply [model replacements](../modules/build-translator/RUNTIME.md#replacing-a-model)
automatically at an idle menu outside matchmaking. Preserve the working
installation and language preference. Defer on insufficient space. Reopen
the replacement from disk and test uncached inference before switching
the model and cache identity together. A failed or interrupted switch
must not invalidate the previous installation or allow a late callback
to activate a model during play.

### Standalone operation and coexistence

Incoming Chat Translator must install, acquire its model and translate
new messages on its own. A player must be able to remove or update
another mod and keep using this one after restart. No other mod may
be required to supply files, start the engine or keep it alive.

Keep separate resources as the baseline. Test reuse of identical,
verified model files separately from sharing a running engine. Neither
is approved yet. Before adopting either, review the results against
each affected mod's ADR and record the agreed ownership and cleanup rules.

- [Build Translator](0003-separate-translation-work-from-game-state-and-display.md)
  [stops inference and releases its model on match acceptance](../modules/build-translator/RUNTIME.md#game-states).
  Its shutdown must still complete while incoming chat remains usable.
  Preserve its [separate settings and caches](0001-package-build-translator-editions-separately.md).
- [Outgoing Chat Translator (ADR 0004)](https://github.com/NPJigaK/deadlock-mods/pull/11)
  owns its outgoing queue, timeouts and delivery order. Incoming work
  must never enter that queue or trigger a send. Test whether a burst
  of received messages delays outgoing calls even when the queues are
  logically separate.

### Translation language

Default to the game's interface language. Let the player choose a
different target language for incoming chat without changing the game
interface. For example, a player can keep Deadlock in English and read
incoming messages in Japanese.

The proposed default setting is **Use game language**. In this mode the
target follows changes to the game language. An explicit choice takes
precedence until the player selects **Use game language** again.

When the effective target changes, immediately remove old translations,
spinners and pending display requests from live chat and open history.
Recheck visible messages only. Restore the normal original for messages
that no longer need translation, display valid hits and queue the remaining
eligible messages. Preserve the original order and fade times. Apply
this transition to automatic language changes as well.

Separate a display request from the inference job it waits for. An old
display request can never update a row again. If the player switches
back, have the fresh request join a still-running job with the exact same
translation settings. Require the same session and a healthy worker,
and exclude cancelled, expired or invalidated jobs. Deliver only to
current requests after rechecking the entry and target.

### Messages that need no translation

Apply the same lightweight local check in live chat and history before
showing a spinner or requesting translation. Keep the game's original
display for messages already in the target language, digits, punctuation
or emoji alone, and recognized standalone names or common game shorthand.
These messages need no extra line, translation job or model load.

Match the whole message. With Japanese as the target, leave `gg`, `glhf`,
`lol` and `Ivy` alone. Translate `Ivy is coming`, `gg defend left` and
`wait 5s` in full. Keep short calls like `back`, `run` and `wait` eligible.
Length, frequency or a familiar token alone cannot justify skipping a
message. If the check is uncertain, keep the message eligible.

Use [offline evaluation](#language-checks)
to refine the exceptions. Runtime decisions use only the current message
and local rules. They require no match data or API access.

### Deadlock terminology

Use a local glossary for game terms, abbreviations and slang. Select
candidates per language pair from recurring expressions and observed
translation errors in approved match chat. Prioritize terms that affect
what the reader understands or does. Frequency alone cannot establish
the intended meaning.

After the skip check, use only the current message to decide which
terms apply. For example, a hint for `ult` can help translate `no ult`
but must not add a cooldown duration or identify a speaker's hero.
Withhold ambiguous hints and translate the full message normally.
Keep only entries that improve meaning in the
[glossary comparison](#language-checks).

### Reusing translations

Start with a bounded in-memory cache across matches and one pending job
per distinct translation request. Check message eligibility first. Reuse
a completed translation immediately, without a spinner or model call.
Otherwise join an identical queued or running job before starting new
work. Keep each chat entry separate. If one entry disappears, detach only
that entry. Recheck every remaining entry and its target before display.

Match the exact message body and all translation settings that can affect
the result, including the target, language detection rules, model version,
instructions and applicable glossary hints. Keep this cache specific to
incoming chat. Sender and channel affect visibility only. Never merge
similar phrases or strip numbers or punctuation. Store only complete,
valid translations. A failed job must leave the next request free to retry.

Cap both entries and bytes, evicting the least recently used results.
Keep the cache independent of model residency. Discard pending bindings
at session end. A late callback cannot satisfy a new job for the same text.

Keep visibility checks, simple skip rules and cache lookup available
without the inference worker. Use the exact input and locally available
settings to find a candidate. Retain the detection decision and applied
hints with the result if the worker produced them. Reuse only when the
detector, glossary and other relevant versions still match. Run any
worker-dependent language check only on a miss. If the worker is down
and no compatible hit exists, show the original immediately.

Test a small persistent set of recurring translations in addition to
the memory cache. Load it into the same memory budget at the idle menu
and batch updates there. Never wait for disk access to display or start
translating a message. Keep persistence only if the
[restart comparison](#cache-and-restart-checks)
shows a benefit over memory alone.

### Protect gameplay under load

Adapt inference to the load on the game. Translate promptly when the
game has capacity. If faster translation would hurt frame pacing or
input responsiveness, slow or pause new inference first. Continue to
show originals and serve eligible memory hits without waiting for the
inference queue.

For the [first scheduling experiment](#performance-and-reading-time),
run at most one inference at a time. Space out new jobs under pressure
and resume gradually after sustained recovery. Recheck which messages
still need a result before starting each job. Bound the queue so a pause
cannot trigger an unbounded backlog. Do not assume that a running job
can be interrupted safely.

If load readings are missing or stale, try only a conservative fixed
rate already validated for play. Without such a rate, pause new inference.
This fallback and the load signal still need testing.

### Deadlines and engine recovery

Give each visible entry a finite wait from receipt or first display in
history. Queueing, joining an existing job and load pauses count toward
that wait. On expiry or queue overflow, clear the spinner and show the
original. Detach only that entry. Do not requeue it on each redraw.
Expiry alone does not mean the engine failed. Resume healthy work in the
same match when load recovers.

Monitor each dispatched job independently of the inference worker. Start
a separate finite timeout at dispatch, including language detection if
it uses the worker. Set both deadlines from measurements before acceptance
testing. A reported per-message error ends that job. A crash or a job
that never returns by its deadline makes the engine unavailable.

On engine loss, stop dispatch, invalidate outstanding jobs and remove
all waiting indicators. Serve valid cache hits and originals. Ignore late
results, including cache writes. Never restart the worker or reload the
model during that match, including reconnects. On confirmed menu return,
automatically recover from verified local files and check a fresh authored
translation before resuming. Bound recovery attempts and explain failure
with a manual retry in the menu. Rebuild demand from visible entries.

### One queue for live chat and history

Show the original immediately. Put all new inference jobs in one
first-in, first-out queue. Use enqueue order across live chat and
history. When several history entries become visible together, enqueue
them in display order, top to bottom. New arrivals join the tail.
Never promote, interrupt or reorder jobs based on message age or source.

Cache hits bypass the queue. Joining an identical pending job preserves
its position. When the last visible request leaves a queued job, remove
the job immediately from both the queue and the lookup for pending work.
Free its slot even while dispatch is paused. A later request for that
text joins the tail as a new job. Keep jobs with other visible requests.
An already running job that cannot stop safely may finish.

Recheck eligibility before dispatch. When the queue is full, keep existing jobs
in order and show only the original for a new request that cannot join
one. A result can update its own entry as soon as it is ready. The queue
controls inference order, never the order of chat entries.

### Experiment with reading time

Compare the game's normal fade timing with a small extension for a
translation that appears just before its entry fades. Add only the
missing reading time, up to a cap, once per entry. Start the reading
clock when the translation becomes visible. Waiting in the queue or
showing a spinner never extends the entry's life.

Preserve the game's order and let new messages displace older ones.
Never revive a hidden entry or reset the entire chat timer. If only a
global timer is available, keep normal timing. The
[timing comparison](#performance-and-reading-time)
will inform whether to extend entries at all and by how much.

### Translate chat history on demand

When a live message fades or scrolls out of view, drop its pending
request unless another visible entry still needs the same translation.
If an inference cannot stop safely, let it finish without reviving the
message. A valid result can still enter the cache.

On opening or scrolling chat history, recheck eligibility for the entries
currently in view. Show cached results immediately, join matching work
in progress and queue only missing translations for visible entries.
Do not scan the entire history. Closing history or scrolling away removes
only the requests for entries that left view. Keep live chat and history
under the same load limits.

### Display while translating and after completion

For each message awaiting translation, reserve one line beside the sender's
name for the result. Immediately show the original underneath in smaller,
dimmer text that remains legible. Use a subtle progress indicator in the
reserved space. The first design to try is a small spinner.

Replace the indicator with the translation at normal chat size and
brightness. Keep both texts in one entry and show the sender once. A
single-line translation should leave the original and nearby messages
in place. Allow longer translations to wrap.

On failure, remove the indicator and show the original alone at normal
size and brightness. Clear the indicator when the entry disappears or
its row is reused.

### Message eligibility and delivery

Check every free-text message from another player that the game shows
to the local player. Translate its body when needed. Apply the same rule across
all channels, including team chat, all-chat from allies and opponents,
and party chat. Offer no translation filters by channel, side or player.

Respect the game's mutes and visibility rules. Exclude the local player's
own messages, system notices, pings and preset chat lines. Skip a message
if its author, type or visibility cannot be established.

Treat a translation as a local annotation on one message. Keep the game's
sender, channel and order. Never submit a translation to chat or trigger
a new message notification. This feature needs no access to the outgoing
chat input or submission path.

Before displaying a result, check that the same message in the same
session is still eligible. Identical text can occur twice. A reused row
can show a different message. Neither the text nor the row alone identifies
the original message. If the check fails, discard the result.

## Consequences

Local translation keeps player messages out of third-party services.
The player's PC must run the translator alongside the game. Measure
translation latency and frame times under match load, including the
first request and bursts of messages. Under sustained load some messages
may expire before translation. In-match performance is unverified.

Separate installations may duplicate downloads and memory use. Reusing
files could reduce disk use while keeping model lifetimes independent.
A shared engine could also reduce memory use but couples scheduling and
shutdown across mods.

Downloading the model keeps the VPK smaller but requires a working
download source during setup and persistent local storage afterward.
Starting in the menu gives setup time before the first chat arrives.
An early match may still start before fresh translations are available.
Bundling increases package size and requires a way to load the model
and runtime directly from the VPK. Neither path has been verified for
incoming chat.

Players can follow conversations across channels without configuring
filters. They cannot turn off translation for opponents while keeping
their original messages visible through a separate mod setting.

Skipping standalone shorthand saves inference and display space, but
an overly broad rule can hide the meaning of a short call. Measure both
the work saved and the calls missed.

A glossary can improve a name while changing the surrounding instruction.
Check the meaning of the entire message whenever a term changes.

Short replies can stay ambiguous. Each message can be translated as soon
as it arrives without waiting for the next line. Independent requests
can finish out of order, so each result must stay with its source.

Combining pending work saves inference even before the first result
exists. Memory hits avoid later calls during the same game run. A saved
translation helps after restart only if it survives eviction and matches
a new request. Loading unused entries can displace more useful ones.

Opening history can delay the next live translation. A single queue
makes dispatch predictable and prevents later arrivals from continually
overtaking earlier requests. A live message may fade untranslated.
Reopening it in history can request translation again.

Reserving space keeps short calls stable at the cost of showing fewer
messages. A translation that wraps or a failed request that collapses
to one line can still shift nearby messages.

The first feasibility check is whether the chat UI exposes enough
information to distinguish other players from the local player, recognize
eligible messages and follow a message through a row update. These
capabilities are unverified.

## Verification plan

Use these checks to evaluate the installed mod. Record observed results
separately from design targets and optional experiments.

### Implementation order

1. **Prove chat access first.** Start with authored events. Confirm that
   the actual UI can distinguish local, remote and preset messages,
   respect mutes, bind visible entries to sessions and detect row reuse.
   A mock alone cannot establish this. Leave uncertain entries untouched.
2. **Try simulated translations in the UI.** Exercise live chat and
   history with delayed replies before choosing a model. Check that the
   original remains readable and the mod never sends or redirects chat.
3. **Select and integrate local inference.** Compare language quality,
   latency and memory offline. Then demonstrate a fresh translation in
   the installed mod during play, including the first request after idle.
4. **Exercise recovery and load.** Run the identity, scheduling, language,
   cache and failure checks below. Freeze the performance criteria before
   the acceptance run and report failures alongside successes.
5. **Verify the candidate package.** Check setup, update, restart, removal
   and network behavior with this mod alone. Verify distribution terms
   for any included or downloaded assets. Evaluate coexistence separately.
   Record the tested game build, package, device, model, language pairs
   and observed results. Identify any unverified requirements.

### Message identity and history

Start with authored messages and simulated results. Deliver two identical
calls from different players, mute one sender and reuse a row before
the result arrives. Verify that only the eligible message receives the
translation. Repeat with a change of target, a session change and results
arriving in reverse order. No result may trigger a send or notification.

Let an untranslated call fade and open history with that call, a cache
hit and a request already running in view. Expect one new job. Scroll
and close history while it runs. Verify that no hidden row starts new
work and no late reply overwrites a different message.

With Japanese selected, show one translated English message and another
awaiting translation. Switch to English without scrolling. Both must
immediately show only their originals, with no new inference. Deliver
the old reply and check that neither row changes. Repeat with a different
supported target and a game language change in both automatic and explicit
modes. An explicit target must stay selected.

In a separate run, switch from Japanese to English and back while the
original Japanese job is still running. Expect one inference and exactly
one update through the fresh Japanese request. Repeat with a worker
failure between switches. The old reply must never update a row or cache.

### Queue order checks

Queue five distinct visible history requests, then a live `back now`.
With room in the queue and all six still eligible, dispatch the live
request sixth. A cache hit during the wait should display immediately.

Repeat with dispatch paused. Add a live message matching the third job.
It must share that job without moving it. Close history while both live
entries remain visible. Resume and dispatch only the third job followed
by `back now`. In a separate run with a full queue, check that no older
job is displaced by a new one.

Pause a two-slot queue holding history A then live B. Close history and
enqueue live C before resuming. Expect B then C. Repeat with C identical
to A. It must still follow B because the original A lost its last request.

### Failure and recovery checks

Simulate a stalled job, a second entry waiting on it, a distinct queued
call and a cache hit. Keep history open. With no new messages, the
watchdog must clear all spinners and keep the hit readable. While the
worker is down, receive the cached text again from another visible sender.
Require an immediate translation on the new row without worker access.
A cache miss must show the original alone. Verify zero restarts in play
or on reconnect. Return to the menu, recover and retry the stalled job's
text. Deliver the old reply last. It must affect neither the
screen nor the cache. Repeat with recovery failing and check retries end.
Separately, expire a queued entry under load and verify that fresh work
resumes in the same match without restarting a healthy engine.

### Offline evaluation with match chat

Use authored cases for routine checks. For an optional offline study,
first verify permitted use and coverage in a small sample of completed
matches. The Deadlock API demo schema at `GET /v1/matches/demo/schema`
lists `ChatMsgEvent` with `tick`,
`player_slot`, `text` and `all_chat`. Check actual rows for missing fields,
timing units and channel coverage. Keep chat-wheel events separate.
An absent channel is unknown. A false global flag alone cannot distinguish
team from party chat. Follow the [evaluation data policy](0002-separate-private-evaluation-data.md).
Keep collected text out of the repository and package.

Fix the period, game and parser versions, modes and sampling rules.
Reserve later matches before tuning. Count both occurrences and distinct
matches. Report missing demos separately from verified matches with no
messages. Limit conclusions to observed channels and languages.

**Performance.** Where visibility can be reconstructed, simulate one
recipient at a time and exclude their own messages. Use gaps between
recorded events to drive the same FIFO for each candidate. Preserve repeated
messages and treat equal ticks as simultaneous. Test ordering sensitivity
where ties matter. Compare queue wait, peak depth, expiry and the share
of correct translations projected to appear within two seconds. Separate work saved
by skip rules, pending joins and cache hits. Label assumptions about
client delivery, history use and restarts. Demo ticks alone cannot measure
rendering latency or frame impact. Keep the uncached in-game test below.

### Language checks

**Release criterion.** Require at least 95% faithful translations for
each supported language pair and zero critical mistranslations on its
fixed acceptance set. Apply both checks to the complete translation
pipeline, including the base model, with or without glossary hints.
Passing the timing checks cannot compensate for a quality failure.

Before the run, freeze the held-out cases, expected meanings and scoring
rules. Include distinct, unambiguous calls that require translation.
Divide faithful translations by all such calls. Accept equivalent wording.
Count omissions that change meaning, false skips, untranslated calls and
failures against the score. Score intentionally unchanged controls and
ambiguous inputs separately so they cannot inflate the percentage.

A single critical error fails the pair. Examples include reversing
negation, swapping allies and opponents, changing a direction, time or
other consequential number, or inventing an instruction. Include contrast
pairs for each category. For 100 required translations, 95 faithful
results and five misses pass quality if there are no critical errors.
Even 99 faithful results fail if the remaining call reverses an order.

**Candidate comparison.** Compare candidates on the same held-out messages, one
message at a time. Review outputs without identifying the candidate.
Report both usage-weighted results and results on distinct phrases
absent from tuning. Check mixed languages, typos, slang and short calls
by language pair. Report missed translations, incorrect instructions
and ambiguous inputs separately. Frequent greetings must not mask
errors in rare calls.

Measure missed calls and work saved by the skip rules after cache hits
and duplicate jobs. Compare the same model with and without glossary
hints on unseen messages. Contrast `ult ready` with `ult not ready` and
`Ivy is fed` with `I'm fed up`. Check who did what, negation, timing and
numbers. Reject hints that introduce critical errors.

### Cache and restart checks

Test each installation on its own. After setup, restart with the download
host unavailable and translate a fresh authored message. Interrupt setup
and replacement at match acceptance. Verify that late callbacks cannot
restart transfers and a failed update leaves the previous model usable.

Start with an empty cache and a supported English-to-Japanese model.
Simulate another player sending `fall back` three times before the first
result, once after completion, once in the next match and once after
restart. Without eviction or errors, expect two inference calls in total
with memory alone and one if the saved result is restored.

Repeat the restart with the saved Japanese result and no other entries.
Changing the model or selecting a different supported translation language
requires one new inference if the message still needs translation.
Selecting English requires zero new calls. Show the original alone with
no spinner. In both cases, never display the stale Japanese result.

Compare runs with the same memory budget. Measure the extra inference
time saved by persistence against startup cost and delays on new messages.

### Local processing checks

Use distinctive authored inputs and simulated sender metadata. Check
outbound requests attributable to the mod separately from normal game
traffic. During setup, updates and retries, allow only the expected asset
requests. Verify that URLs, headers, request bodies and diagnostics carry
no message text, translations or message metadata.

After setup, test fresh translations, cache hits, history and a forced
engine error with connectivity available. Require no outbound request
from these operations, including on failure. Repeat with network access
blocked for the translator. A fresh uncached message must still translate
locally with a healthy engine. Check for attempted requests even when
blocked. Record the outcomes without retaining message contents.

### Performance and reading time

The provisional first-release targets for short, uncached live calls
under normal match load are **at least 90% visible within two seconds**
and **median latency at most one second**. These are evaluation targets,
not per-message timeouts or measured results.

Decide acceptance separately for each supported hardware configuration,
language pair and normal-load scenario with the selected model and
runtime. Each combination must meet both timing targets and the gameplay
tolerances. Report standalone and co-installed runs separately. A pooled
result cannot qualify a failing or untested configuration. For example,
100 of 100 calls on one device and 80 of 100 on another average to 90%,
but the second device still fails the two-second target.

Before the acceptance run, fix the authored short-call set, devices,
normal-load scenarios, sample sizes and tolerances for frame times and
input delay against a translation-off baseline. Define normal load from
the scenario and baseline, independently of the mod's scheduling choices.
Start with a working installation and an empty translation cache. Use
distinct messages that require translation, including the first after idle.

Measure from receipt to the first complete, faithful translation visible
on the correct entry, including queue and display time. Count every test
call, including false skips, failures, load pauses and calls that fade
untranslated. Treat missing or incorrect results as infinite latency
for both targets. A later history translation cannot rescue a live miss.
Report counts as well as percentages. For example, among 100 calls,
89 correct results within two seconds fail even if all 89 took under
one second.

Require both the translation targets and the agreed gameplay tolerances.
Report overload bursts separately and verify that new uncached calls
translate again after load recovers with a healthy engine. A cache-only
run cannot pass. Record and justify any target revision before retesting.

Compare translation off, an idle model, fixed scheduling and adaptive
scheduling with the same bursts. Include a long request, a cache hit
behind it and recovery from missing load readings. Check input delay,
slow frames and the median and 95th percentile time from receipt to visible
translation. Compare normal expiry with a capped extension. Count missing
translations as zero reading time and track displacement by newer messages
separately. Reject faster translation that degrades gameplay.

Repeat with other translators present. Compare separate installations,
shared files and a shared engine. Measure memory, transfer size and delay
in both directions. Check match transitions and outgoing delivery order.
Remove each mod in turn and verify that the remaining mod still works
after an offline restart in its supported game state.

## Open questions

- Can the game adjust one entry's fade time independently? How long
  should a message wait under load before showing only the original?
- Which UI signals identify visible history entries as the player
  scrolls and rows are reused? Resolve this before declaring UI support.
- Which language pairs can the translator handle? What should happen
  if the game language is unavailable or unsupported?
- Does either form of reuse justify its cost while preserving standalone
  operation and the other mods' behavior?
