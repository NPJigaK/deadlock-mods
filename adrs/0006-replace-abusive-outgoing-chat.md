# Replace an entire outgoing chat message when abuse is detected

**Scope** `modules/kind-chat/`

**Status** Accepted on 2026-12-14. Game integration, detection quality and performance are unverified.

## Context

A player wants to stop an insult before anyone reads it. A correction
would leave the first message visible. Editing a few words can leave an
attack intact. Reconstructing a tactical call risks giving the wrong
instruction. We accept losing a call attached to an attack. A false
positive loses a useful call too, so we favor precision over recall.

## Decision

### First release

Install **one VPK through Deadlock Mod Manager (DMM)**. Bundle every
runtime dependency. Require no companion process, extra account,
post-install download or manual setup. Build tools are allowed.
If this delivery model fails, revisit the design before changing it.

For v1, use **local rules only**. Process the player's own typed English
messages in team chat and all-chat during a match. Leave other surfaces,
post-match chat, incoming messages, pings and voice alone. Typing,
cancelling a draft and confirming IME input never trigger a send.

Assume one language per message. Japanese comes next, with further
languages evaluated separately. Leave non-English, mixed and uncertain
input intact. Do not extract English fragments. Mixed-language support
is out of scope. Test obvious mixed scripts without claiming universal
language identification.

Use only the current submission. Keep detection on the player's device.
Hold text only in memory until the submission ends. Do not log message
bodies or transmit them to a detection service.
The only outbound text is the final message via the game's normal chat.
Running [Chat Translator](https://github.com/NPJigaK/deadlock-mods/pull/11)
alongside Kind Chat is unsupported because both need control of submission.

### First implementation check

Prove the send path first. Use an inert test phrase, a fixed replacement
and an unchanged control. Start with a simulated recipient. Then verify
a minimal VPK through DMM on a recorded game build in an authorized,
isolated test session.

1. Trace the normal submit action through the game UI. Take control of
   the submission and suppress the stock send **before** calling the
   detector or selecting a phrase. Only an explicit successful decision
   may hand text to the game. Returning early or throwing must never
   resume the stock send. Record the UI entry points and build.
2. In each supported channel confirm that the original test phrase never
   reaches the game send boundary. Verify one replacement at the intended
   recipient, none outside that audience, and exactly one unchanged
   control. Local display alone cannot establish delivery.
3. Confirm that cancelling, typing and committing an IME composition
   produce zero sends. Reopening chat must leave the next draft intact.
   Disable the package and verify the original game behavior returns.

Use harmless, authored inputs with consenting test participants only.
Without authorization for a required check, mark it **unverified** and
continue offline work.

If the stock send cannot be suppressed or the recipient cannot be
preserved, stop integration and document the blocker. Do not ship a
local display edit, a corrective second message or an external workaround.
Keep test-only triggers out of the release build. For final verification,
use an agreed test case from the real rules in the isolated session.

### In-game failure checks

In an authorized isolated session, exercise the real submit action in both
channels with a test VPK built from the release candidate's revision.
Inject faults at the rule and phrase providers. Keep the submission,
error handling and handoff code identical to the release version.

| Injected fault | Input | Expected result |
| --- | --- | --- |
| Rules fail to initialize | In-scope English message | Cancel |
| Evaluator throws | In-scope English message | Cancel |
| Phrase pool is empty | Confirmed attack | Cancel |
| Phrase selection throws | Confirmed attack | Cancel |
| Phrase pool is unavailable | Protected English message | Send unchanged once |

For each cancellation, observe zero calls at the game send boundary,
zero deliveries and exactly one notice visible only to the sender.
After clearing each fault, verify the next valid submission arrives
once with no delayed copy of the cancelled message. Record counts and
audiences without logging text. A simulator alone cannot pass this check.
If cancellation can let the original through, stop and revisit the design.

### Decide who is being attacked

Use a local rule table with stable rule IDs. Match on a working copy
only. Preserve spelling, punctuation, case and spacing on a pass.
Each rule needs a triggering example and a similar protected example.
Check language scope before applying attack patterns. Treat unknown
language as a pass. Handle an evaluator fault separately as a failure.

1. Find a direct attack the author makes against another person or
   group of players. Require the target and the insult to be linked in
   the same assertion. A pronoun and a swear word in the same message
   are insufficient.
2. Exclude quoted or negated attacks, praise, frustration, self-criticism,
   criticism of items and ambiguous sarcasm from the evidence. A separate
   clear attack still counts. If none remains, pass the original.
3. The detector returns a verdict only. On an attack, the UI replaces
   the **entire** message with one random entry from the bundled pool.
   Choose uniformly from `Let's keep going.`, `We can do this.` and
   `I'll give it my best.` Draw once per submission regardless of match
   count. Independent draws may repeat. Never copy draft fragments into
   the replacement or praise a particular play. A pass draws nothing.
4. A negative result and a failed rule check are distinct. If the rules
   cannot run, cancel the send and notify only the sender. If the pool
   is invalid or selection fails, cancel the replacement with the same
   notice but allow safe passes. Evaluate the next submission afresh.

### Required examples

Run each case through the release rules. Force each possible draw.
**Replace** means exactly one complete pool entry. **Pass** means the
exact submitted text.

| Replace | Pass |
| --- | --- |
| `you suck` | `don't say "you suck"` |
| `you suck, defend right` | `defend right` |
| `you suck, you're trash` | `you played well, I'm trash` |
| `you're fucking useless` | `you're fucking amazing` |
| `our teammate is an idiot` | `don't call him an idiot` |
| `you are trash` | `this item is trash` |
| `you suck, I missed too` | `fuck, I missed` |
| `YOU SUCK!` | `nice job` |
| `I'm bad but you're an idiot` | `you saved my stupid ass` |
| `you're useless, I need help on left` | `I'm useless on left, can you help?` |
| `great save but your teammate is an idiot` | `that save was damn good` |
| `you are trash, push now` | `you're not trash, push now` |

Also pass `lane diff`, `that fight was bad` and `awful build` unchanged.
A short taunt or a bare adjective without a clear personal target is
ambiguous. Preserve deliberate repetitions as distinct submissions.
Test the same phrases with case changes, punctuation and extra spaces.
Do not exempt a whole message solely because one clause contains praise
or refers to the author.

In v1, pass `you suck、右守って`, `お前 useless` and `お前バカか、右レーン守れ`
intact. In a future Japanese release, the last example must be replaced
in full. Preserve `右レーン守れ`, `バカうまい`, `クソ強い` and `今のやばい`.

### Submission order and recovery

Process submissions synchronously in input order. No waiting for a
model, network or background queue in v1. Return control to the player
by the next UI frame. Only the chat UI can hand text to the game.

- Capture a fresh ID, session, audience and text at submission. Never
  read the current draft again. Identical submissions have distinct IDs.
  Associate the ID with the original action, before callbacks can split.
- Recheck the session and audience immediately before handoff. A channel
  switch cannot redirect the message. Drop invalid submissions and
  invalidate outstanding IDs on disconnect, match end or UI teardown.
- Consume the ID before handing off text to prevent re-entry. Ignore
  duplicate callbacks. Do not draw again on re-entry. Never retry a
  rejected or uncertain handoff. Preserve the game's failure indication.

Use a simulated sender to assert handoff counts, order, audience, text,
draw count and private notices. Submit `wait` then `go now` across
channels, then submit the same attack twice. Expect four handoffs in
order and two independent draws.
Inject a channel switch, a disconnect before handoff, duplicate callbacks,
a failing rule check, an empty phrase pool and a rejected handoff.
An invalidated or cancelled submission causes zero handoffs. A rejected
attempt counts as one. A rule failure or invalid pool during replacement
must produce one private notice and zero sends. A duplicate callback
produces no extra handoff or draw. Test recovery on the next valid send.

## Evaluation

### Public acceptance suite

All required examples, rule pairs and submission tests must pass.
Count missing handoffs as failures unless explicitly expected. Freeze
the rules and a separate set of unseen, authored English examples before
scoring. Keep spelling variants, near duplicates and whole phrase
families together. Move any set used for tuning into regression tests
and use fresh families at the next acceptance run.

The v1 acceptance gate requires **at least 160 of 200** clear
attacks replaced and **at most 3 of 3,000** non-attacks changed, with
zero failures on the mandatory cases above. Use these counts unless a
revision changes them before evaluation. Report true positives, misses,
false positives and correct passes. The boundary case gives 80% recall,
160/163 (98.16%) precision and 0.1% false positives on this set. It
does not establish a live error rate.

**Balance the blind set.** Count each message once, under the first
applicable category in its column. Exclude mandatory and regression
cases from these totals. Use the following minimums for v1.

| Attacks (at least 25 each) | Non-attacks (at least 400 each) |
| --- | --- |
| Attack combined with a tactical call | Quotation, reported speech or negation |
| Attack combined with praise or self-criticism | Praise, thanks or greetings |
| Attack on a group of players | Self-criticism or undirected frustration |
| Attack on a third party | Criticism of an item, build or play |
| Direct insult using slang, abbreviation or nonstandard spelling | Ordinary tactical call |
| Other direct insult to the recipient | Ambiguous taunt or game slang |

The six minimums reserve 150 attacks and 2,400 non-attacks. Allocate
the remaining 50 and 600 before scoring, using field evidence when
available. Cover every protected behavior from the required English
examples with new cases.
Limit greetings and stock courtesies to 100 of the 3,000, including
those counted as thanks.

Group messages that use the same underlying assertion and sentence
pattern into one family. Changes to case, punctuation, spacing, spelling,
player names, lanes or interchangeable insults do not create a new
family. Cap each family at 5 attacks and 25 non-attacks across all
categories. Reject exact duplicates.

Freeze allocations, family IDs, primary categories and independent
labels before viewing predictions. Reject the run if counts, caps or
split isolation fail. Report errors by category as well as overall.
Publish the authored cases, labels, grouping and command to repeat the
scored run after the blind evaluation. If the gate fails, improve the
rules and retest on new held-out cases. Do not weaken the gate or add
a model to v1 to claim completion.

### Match evidence

**Implementation handoff.** The implementer owns the field study.
Before freezing v1 rules, investigate two questions.
Which recurring attacks does the first rule table miss? Which ordinary
calls, praise or self-criticism would it erase? Use permitted match chat
offline. Never collect player telemetry through the mod.

Start with a small development sample. Apply the labeling procedure
below before using errors to change rules or write regression pairs.
Reserve independent matches for scoring. Size that sample from the
expected counts of labeled attacks and protected lines per channel
and the desired interval widths. Set a collection limit and stopping
rule before scoring. A replay count alone cannot guarantee enough cases.

**Check the source first.** The [Deadlock API demo schema](https://api.deadlock-api.com/v1/matches/demo/schema)
lists `ChatMsgEvent` separately from wheel events. A local replay check
on 2026-12-14 observed [chat messages](https://github.com/SteamDatabase/Protobufs/blob/master/deadlock/citadel_usermessages.proto)
with both values of `all_chat`. That verifies readable events on the
sampled build only. It cannot prove that every submission is captured,
identify the full audience or establish detection accuracy.
The [demo query API](https://api.deadlock-api.com/openapi.json)
returns public result URLs. Never use that route to export text,
identifiers or rare phrases. Review text only from a permitted local
input passed explicitly to the offline evaluator.

1. Before sampling, fix the window, game build, mode, parser version,
   eligible matches, selection method, limits and exclusions. Check a
   small sample first. Verify text, channel semantics and missingness.
   Exclude wheel events. Count unavailable demos, missing fields and
   empty lines separately. Stop on a schema mismatch. Decode by file
   signature. A replay labeled `.bz2` can contain Zstandard data.
   Check the demo header, build and end marker. Count partial downloads
   as missing. Distinguish an absent channel flag from an explicit false.
   Never infer team coverage from all-chat or silence from missing data.
   Verify match start and end before counting messages as in-match.
   If these boundaries are unavailable, label the sample replay-wide.
2. Randomly sample matches and include eligible English submissions
   regardless of rule hits. Use a separate targeted sample of likely
   failures for diagnosis only. Keep matches, repeated speakers where
   identifiable and near-duplicate phrases apart across development
   and evaluation. A player slot is local to a match. Disclose any
   unknown overlap. Keep intentional repeats in the message counts,
   check duplicate event records separately and report a sensitivity
   check without the most talkative match.
3. Have two reviewers independently label the line alone without seeing
   predictions. Label clear attacks, protected text and ambiguous cases.
   Resolve disagreements before scoring. Count unresolved cases as
   ambiguous and score them as protected. Report their number. Score
   the first frozen rules against those labels. When testing a change,
   score both versions on the same fresh, unseen lines. Report counts
   of messages, matches and known distinct speakers, misses, false
   replacements, precision, recall and false-positive rate per channel.
   For comparisons, report paired changes with 95% intervals obtained
   by resampling whole matches.
   Check sensitivity to repeated speakers. Report undefined rates and
   intervals with insufficient independent matches as unavailable.
   Keep targeted and random results separate.
4. Prioritize recurring errors across independent matches. For each
   change, author a new attack and a similar protected example. Rerun
   all public checks. Prefer fewer false replacements, then fewer
   misses. Claim improvement only if a fresh paired comparison supports
   it without new false replacements. Report inconclusive changes and
   regressions too.

**Separate screening from scoring.** A broad word list can flag a
message that also contains first-person language, praise or negation.
Count those overlaps to select review cases. Never label a word-list
hit as an attack, or a disagreement between two patterns as an error,
without independent labels. Report very short lines and conventional
greetings separately so they cannot hide failures on tactical calls.
Keep messages of uncertain language in a separate coverage count.

Follow [ADR 0002](0002-separate-private-evaluation-data.md). Keep raw
text and identifiers out of Git, logs, public fixtures and the VPK.
Retain only reviewed, permitted summaries. Do not publish quotes,
per-player breakdowns or examples copied from matches.

### Release decisions on false replacements

For each suspected false replacement in match evidence, identify the
protected behavior and try to reproduce it with a fresh authored example
on the candidate. Keep match text private. Record the expected verdict
before running the example. A failing authored case in the public suite
already supplies a reproducer.

- **Block on one confirmed violation.** If the case clearly requires
  a pass under this decision and the candidate replaces it, add the
  reproducer as a mandatory regression case. Record the rule ID and
  the failed result. Fix or narrow the rule, confirm the exact text
  passes unchanged, and rerun the mandatory checks and a fresh blind
  evaluation before release. The aggregate allowance of three false
  positives cannot waive a confirmed violation.
- **Record uncertainty.** If the correct interpretation is disputed or
  the issue cannot be reproduced, document the limitation and follow-up.
  This alone does not block release. Keep all errors in their original
  scores. Never relabel or drop cases after seeing predictions.

For example, one reproducible replacement of a clear defensive call
blocks release even at 1/3,000. Four disputed false positives fail the
numeric gate even when none independently blocks release.

**Return a decision with the implementation PR.** For each finding,
state which rules changed or stayed, why, and which authored tests
cover it. Refer to rules by ID.
Identify the tested revision, channel coverage and limitations. If access
or permission is missing, mark the field check **unverified** and explain
what would unblock it. If labels or independent matches are insufficient,
mark the affected conclusions **inconclusive**. In either case, keep the
public acceptance gate unchanged and make no claim about live accuracy.

### Response time

Measure the installed build against the same scene and settings with
the mod disabled. Record cold start, memory, frame times, median and
p95 time to return control and to hand off a submission. Exercise
ordinary calls, near misses and maximum-length inputs. Use local test
handoffs for bursts. A blocked UI, reordered handoff or a rule check
that delays input past the next frame fails v1.

## Proposed detector experiment

After v1, compare rules, a classifier alone for diagnosis, and both
together on the same held-out examples. One possible baseline is
[Detoxify original-small](https://github.com/unitaryai/detoxify).
Its authors [warn about intent](https://github.com/unitaryai/detoxify#limitations-and-ethical-considerations).
[CONDA §3.3](https://aclanthology.org/2021.findings-acl.213.pdf#page=4)
documents players using strong language to cheer. Neither establishes
accuracy or latency in Deadlock.

Keep strict matches. For additional attacks require a rule linking
the target to the suspected insult and classifier agreement on that
same span. Disagreement or a model failure preserves the rules verdict.
An experiment cannot authorize sending. Before enabling any model,
require a separate decision covering measured gains, new false positives,
resource limits, packaging, deadline, ordered delivery, fallback and
discarding late results.

## Consequences

Rules keep delivery independent of model startup and make matches
explainable. Misspellings and indirect attacks may get through. Replacing
`you suck, defend right` loses the defense call. The player can send it
again separately. A rule failure can also cost a time-sensitive call.

## Definition of done

Under [the development guide](../DEVELOPMENT.md#add-a-module), create
`modules/kind-chat/` with source, authored fixtures, build and test tools,
and a README linking this decision. Add the module to the catalog during
implementation.

A release candidate is complete only when all of the following hold.

- A fresh checkout with documented public prerequisites can build the
  single VPK and run the offline suite without launching the game, using
  a service or accessing private data. Document exact commands and results.
- The detector passes the required cases, public acceptance suite,
  timing checks and failure tests. Record the revision, fixtures, settings,
  measurements and any skipped checks. A skipped required check blocks
  completion.
- Include the [match evidence](#match-evidence) decision and limitations.
  An unverified or inconclusive field study alone does not block v1.
  Resolve every [confirmed false replacement](#release-decisions-on-false-replacements)
  even if the wider study was inconclusive. No model comparison is
  required for v1.
- Run the [in-game failure checks](#in-game-failure-checks) on the test
  VPK. Record both package hashes and review the unpacked differences.
  Verify the only functional differences are the test controls and
  injected faults. No test controls may ship. Repeat these checks after
  any change to the relevant code or packaging.
- Repeat the normal integration checks on the final artifact. Record its
  SHA-256, game build, DMM version, hardware and observed results. Verify
  a clean install, restart, removal and restoration of normal chat. Confirm
  that no model, external process or extra setup is needed.
- Inspect the package for unexpected files, external endpoints, stored
  text and missing third-party notices. Document installation, limitations,
  failures and removal. Keep generated packages out of Git.

Report the last verified milestone and any blocker. A simulator pass
or a successful build alone is a prototype. Publication is a separate step.
