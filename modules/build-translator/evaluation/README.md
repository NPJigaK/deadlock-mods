# Evaluating Build Translator

Use the [player specification](../SPECIFICATION.md) and
[runtime rules](../RUNTIME.md) for decisions. The [observations](../README.md#current-status)
are scoped to the tested builds. [ADR 0008](../../../adrs/0008-bound-build-translator-beta-work-and-storage.md)
pins Hy-MT3 1.8B Q8_0 for the single-VPK beta. See the [tested package](../distribution/PACKAGE.md#beta-3-checks)
and [seven-language timing screen](webgpu/PRIORITY-LATENCY.md). These checks
do not certify a language pair. Earlier experiments and proposed comparisons
below remain useful for future model or UI changes.

## Check capture gaps

Use [frame_intervals.py](frame_intervals.py) with two simultaneous PresentMon
CSV captures of the same Deadlock DXGI swap chain recorded with `--qpc_time_ms`.
Keep traces local. From this directory, run the synthetic tests and substitute
a QPC start time covered by both files in the example below.

```sh
python -B -m unittest test_frame_intervals
python -B frame_intervals.py first.csv second.csv --start-qpc-ms 100000 --duration-ms 20000
```

Compare each trace with the combined intervals. A gap that disappears can
indicate a missed event in one capture. A shared gap alone cannot establish
a visible stutter or attribute it to a mod. Compare separate runs with and
without the mod at the same FPS cap and the same point in the first Hideout visit.

## Official names

Check the [beta 8 results](../distribution/PACKAGE.md#beta-8-checks) and
[beta 9 alias checks](../distribution/PACKAGE.md#beta-9-checks) before
changing the [matcher](../distribution/hud/official-terms.js). Run both
distribution suites. Check each kind with and without spaces, ambiguous
nouns in ordinary prose, overlapping names, mismatched UI and target
languages, missing labels, direct names and mixed cache batches.
Keep game text local. A simulated localization callback cannot confirm
the live lookup or the translation model's fidelity.

## First checks

Use these checks when changing the affected behavior. The existing
[offline suite](../README.md#development) covers the experiment. Extend
coverage with authored inputs before relying on the new behavior.

1. **Prove the game signals.** Trace startup, shop and preview reuse, scroll,
   practice, search, acceptance, reconnect and confirmed menu return.
   Identify which fields and stable identifiers the game exposes. Test
   lost signals and late callbacks during every model phase. No heavy work
   may start in an unknown state. Keep simulated transitions distinct from
   real observations.
2. **Prove storage ownership.** Verify model reuse without duplicate copies.
   Check inactivity expiry and recovery on return. Do not assume an event can delete browser data. Measure what
   remains after disable, re-enable, update and removal with the game closed.
   Include incomplete setup and an unavailable host. Protect unrelated data.
3. **Establish a whole-field reference**, then compare progressive overviews
   on identical inputs. Extend to long descriptions and notes only if
   purchase meaning, hover responsiveness and layout hold up. Test decimal
   points, lists, abbreviations, URLs, mixed punctuation and an exception
   in a later sentence. Keep uncertain groups intact. Test an isolated
   failure and match acceptance halfway through a field.
4. **Exercise the two shop views.** Bind to the same build, switch targets,
   return to Original, rapidly change and reopen builds, and recreate
   panels while work is pending. Confirm no stale draws, cross-language
   flashes or ghost spinners. Preserve native input and the reading position.

Use the [Hideout check procedure](webgpu/hideout/README.md) for the existing
probe only. Its timed pause does not detect real match entry. The probe's
[official label limit](webgpu/hideout/README.md#try-installed-ui-names)
and encoded message budget need checking with long text. Never truncate
advice to fit. Validate actual labels on fresh inputs before enabling hints.

## Candidate screen

Run the [standalone WebGPU screen](webgpu/README.md) to check local
inference after an offline browser restart with authored development notes.
Keep desktop timings separate from the in-game checks below.

1. At selection time, check current upstream releases, model cards, runtime
   support and distribution terms. Compare translation-specific models and
   compact multilingual language models. Include candidates above
   1 GB. Record the total initial download, largest file and installed size.
2. Require automatic source detection and direct translation from multiple
   languages, including English, into Japanese. Document supported direct
   pairs separately from quality-checked pairs. The English-only Bergamot
   prototype provides a baseline. Evaluate candidates on the same inputs.
3. Record the exact model, tokenizer, runtime, precision, revision and file
   digests. For an official-host-only candidate, verify permitted automatic
   access without login, a stable pinned version, hash verification and real
   retrieval from the embedded browser. Check redistribution terms separately
   for hosting, bundling and transformed weights.
4. Test current WebGPU runtimes in the stock game. Check actual adapter and
   fallback status, profile the model's GPU work and any CPU fallback, and
   capture memory and frame times. A successful sample shader alone cannot
   establish hardware-accelerated inference. WebGPU-only candidates qualify.
   Check device compatibility before starting a large model download.
5. Consider offline conversion or quantization with established tools when
   permitted. Compare each conversion with the source model for meaning,
   load time, inference time, memory and usability. Keep a transformed version
   only for a demonstrated benefit. Players install a single VPK.

## Comparable inputs

Use self-authored examples for public checks. Pass optional real datasets
explicitly, following the [data boundary](../../../adrs/0002-separate-private-evaluation-data.md).
Freeze a sample before comparing candidates. Preserve field boundaries and
the exact context. Include short notes, long descriptions, headings, mixed
languages, slang, misspellings, abbreviations, numbers, humor and conditional
advice from different authors and heroes.

| Split | Use |
| --- | --- |
| Development | Investigate known failures, prompts, context, glossary and runtime settings. |
| Benchmark | Repeat identical comparisons across candidates and updates. |
| Blind | Reserve fresh material for the two finalists. Keep it out of tuning and candidate selection. |

Keep duplicates, copied builds and near-identical revisions together across
splits. A repeated input is useful for cache tests. Count its meaning once in
quality comparisons. After a blind round, move used examples into the benchmark
and reserve new examples for the next round.

## Improve existing models first

Keep the published weights fixed during input experiments. Compare the
[instruction and terminology variants](webgpu/README.md#compare-translation-instructions-and-terms)
without sending the visible item or category. Keep readability with a
visible label separate from fidelity to the original note. A clear
translation can still change the side, number or required action.

Retain a small set of authored examples that differ only in ownership,
negation, necessity or an exception. Check the same distinctions on
previously unseen public notes before drawing conclusions. Keep a separate
set for later blind review.

Reconsider fine-tuning only if material errors recur on new examples
after testing instructions and reviewed terminology. Document the failure
class and why training might help. Evaluate data permissions, model terms,
distribution and post-quantization quality before starting training.
An evaluation sample does not grant permission to train on it.

## Quality decisions

- Check each source against the final translation. Record the intended action,
  who or what it concerns, conditions, negation, exceptions, sequence,
  priority, numbers and any unresolved shorthand. Check [effect duration
  versus repeat interval](webgpu/README.md#review-short-purchase-notes)
  even when the number and unit are correct. Use the
  [menu comparison](webgpu/README.md#check-meaning-against-the-menu-request)
  to isolate terms from added context. Distinguish a wrong
  instruction from awkward wording. An unresolved reading stays unverified.
- Compare text alone and available context on the same examples. Look for
  improved terminology, invented advice and extra time. Compare whole and
  segmented readings of the same advice, including previously correct cases.
- Hold a candidate that changes purchase conditions or reverses negation.
  If a common cause is fixed, rerun **all** candidates with the same settings
  on fresh unseen notes. Keep the original failure as a regression example.
- Give the owner a small blind English-to-Japanese comparison. Show the
  original and two complete translations with randomized A/B positions.
  Offer **A**, **B**, **both usable**, and **neither usable**. Record which
  advice is clear at a glance before revealing identities, sizes or timings.
- For both finalists add the same unseen public-build examples from two or
  three other source languages into Japanese. Only mark a pair quality-checked
  after verifying the original advice, including conditions and negation,
  against the final translation. Record the reviewed sample and limitations.
  An English review cannot qualify a different pair.
- Prioritize correct decisions. At equal accuracy for conditions, negation
  and priority, prefer greater useful prefetch coverage over a small fluency
  advantage. Report serious errors individually alongside aggregate results.

## Timing and game impact

Use the owner's normal PC, game settings and embedded browser. Record client
revision, CPU, GPU, RAM, runtime, model, game settings and cache state. Run
English-to-Japanese comparisons on the same notes. Keep gameplay settings fixed.

**Time to read** starts when the pointer settles on the intended note, before
any debounce or queue wait, and ends when the complete translation appears in
its original slot. Include remaining startup time and scheduling delays. Track
initial asset acquisition separately. Keep actual overruns and failures.
The beta target is 2–4 seconds or faster with assets already installed.
Four seconds is a goal, never a display timeout.

| Check | Method and evidence |
| --- | --- |
| First use | With assets installed, restart and open the shop immediately. Use an uncached note. Repeat on return from a match. Report these separately from warm runs. |
| Warm runs | Measure fresh notes and translation cache hits separately. Report sample size, typical and slow cases, and the actual times above target. |
| Origin down | Stop distribution, fully restart Deadlock, and translate another unseen note in place. Confirm verified local asset reads and zero additional asset bytes. A previous translation cache hit cannot pass this check. |
| Recovery | Check a missing file, interrupted file, unchanged model across VPK updates and a changed model. Verify retained files, progress, original text and automatic menu recovery. |
| Prefetch during search | Compare empty and partly warm caches with the same active build, recently opened favorite and navigation sequence. Vary the candidate roster alone and confirm it creates zero work. |
| Match transition | Record RAM, VRAM and frame times before setup, during prefetch, after unloading and after menu return. Confirm immediate transfer cancellation, zero new match inference, cached display and the pause explanation. |
| Solo practice | Compare no mod, resident idle model and active translation. Measure FPS, 1% lows, frame times, VRAM, cancellation latency and GPU activity immediately after closing the shop. Repeat rapid closes, reopening and exit. |
| Scroll and hover | Compare a fresh hover alone and during a long overview. Include time to real GPU stop, wasted work, repeated cancellations, memory drift and effects on frame time and exit. Scrolling under a stationary pointer must not trigger a succession of interrupts. |
| Progressive display | Measure time to first readable unit, intervals between units, full text, and 50%, 90% and 100% of the known visible fields. Record layout shifts and translation quality separately. |
| Cache tiers | Separate L1, L2 and misses. Check first visible frame, end-to-end latency and source flashes. Change only a heading, term, locale, model, or input boundary. Revoke maintenance during pending work and check rollback. |
| Storage limits | Measure bytes per unit and build, deduplication, lookup cost, quota, peak disk use and frame impact of cleanup. Set caps and eviction headroom from evidence. Confirm pruning preserves model assets and settings. |

Take prefetch snapshots at **15, 30, 60 and 120 seconds**. Report early
category and total coverage for eligible builds. Separate existing hits
from newly completed notes, and inaccessible fields from misses. Use
known totals only. Keep simulations out of live matchmaking.

For frame and shutdown work, repeat the [five Hideout controls](webgpu/hideout/README.md#compare-frame-intervals-and-shutdown)
including first download separately. Correlate independent presentation
and UI timing. Separate startup, model load, generation, idle, cancellation
and shutdown. Record hangs, exit time and resource recovery. Keep one
long interval distinct from a reproducible regression.

## Transition checks

| Scenario | Expected observation |
| --- | --- |
| Restart with a warm cache and slow mandatory setup | Saved translations can appear under preparation UI. The mode switch stays hidden until ready. No bar flash on an already ready opening. |
| Installed, deliberate cache-only mode | Switch available. In a match, change target, show hits and originals only, then change back without recomputation. Never initiate a download. |
| No supported default language | Untranslated build, one hint, direct picker on click. Subsequent manual choices survive restart. Explicit Original survives a target change. |
| Match acceptance during a transfer, a generation or a replacement | Stop at every phase. Preserve verified files and completed units. Late results cannot revive work. Stay paused through reconnect. |
| Match interrupts a reload versus an unfinished first install | An installed model enters cache-only mode with the switch. An incomplete install shows the pause explanation. On menu return hide the switch during required reload. |
| Automatic translation maintenance | Check below and at the high-water mark, revoke during scan and commit, fill disk slots, then reopen. Keep equipped and recently used results. Verify that settings and the model survive. |
| Update changes supported languages | Only a successful switch can change available targets and cache identity. A dropped target must never cause a silent language change. |
| Search or shop opens during replacement | Defer before old model release. Continue after release unless blocked by game state. Prevent repeated unload and reload cycles. |
| New model fails after a valid hash | Fail a real uncached call or storage reopen. Retain the old installation. On success confirm same-session cleanup and separately test an offline restart. |
| Low storage or quota | No destructive fallback or retry loop. Preserve the old model, recover on menu return or next launch when space permits. |
| Legacy manual stop or uncertain state | Use saved results only. Check that an explicit Retry setup needs a safe Hideout and a fresh resume ticket. |
| Transient note failure versus device loss | Retry just the failed group on request or deliberate re-hover. Stop dispatch on engine failure. Do not fan out failed jobs or retry during matches. |
| Native controls and layout | Check the two anchors across widths, UI scales and locales. Test both buttons, wheel, Escape, search, focus restoration, overlays and scene changes against native dropdowns. No unintended purchase, Quick Buy or favorite action. |

## Alternatives to compare

These are trials or conditional fallbacks. They do not change the
[first-release rules](../RUNTIME.md#scheduling) by themselves.

| Area | First choice | Fallback or comparison |
| --- | --- | --- |
| Hover | Interrupt safely with a resident model | Finish one unit first if necessary. Compare a concurrent lane only with frame, memory and throughput evidence. |
| Practice shop close | Cancel promptly and keep the resident model | Finish the active unit if safer. Try a short grace period only for measured waste on repeated opens. |
| Search | Allow low-impact download and verification | Suspend updates during search if they affect play. |
| Long text | Start with overviews, then long fields | Whole field on unsafe splits. Compare splitting shorter text separately. |
| Scrolling | Retain bound translations and memory hits during motion and settling | Compare deferring only geometry changes. Consider speed-sensitive hover handling only if needed. |
| Setup display | Bar at normal and compact widths, ring at minimum | Compare a circular indicator at every size in motion. |
| Background model update | Progress in the switch tooltip | Compare a very thin lower edge on the switch. |
| Removal | [Request 30-day model expiry](../RUNTIME.md#distribution-and-removal). | Test renewal, recovery after expiry and retention of unrelated data. Immediate DMM cleanup remains a future option. |

**Provisional values.** Try roughly 300 ms of stable preview,
150–250 ms on the same note and 100–150 ms after scroll movement. Overlap
the last two timers. Try a spinner around 70–85% of text height and a
heading font floor near 90%. Tune against measured behavior. The unknown
state grace period, retry counts, storage budgets and acceptable frame
impact remain open.

Defer adaptive preview delays, bulk retry, performance
presets, manual update postponement, deleting the working model to reclaim
space and custom download sharding or byte-range resume. Revisit only with
measurements or concrete user feedback. Keep [pivot translation](https://github.com/NPJigaK/deadlock-mods/issues/1)
out of the first release.

## Release evidence

Keep detailed runs with the approved evaluation inputs. For a release,
publish the measured environment, supported and checked pairs, model
and runtime versions, a performance summary and known limitations. Review
examples and output for publication first. Verify the [update notice and
removal behavior](../RUNTIME.md#distribution-and-removal) independently
of translation quality.
