# Choosing a translation model

Use this plan with the [product specification](../SPECIFICATION.md) and the
[observed baseline](../README.md#verified-on-deadlock-client-6911). It records
how to decide. Production models and measurements are still open.

## Candidate screen

Run the [standalone WebGPU screen](webgpu/README.md) to check local
inference after an offline browser restart with authored development notes.
Keep desktop timings separate from the in-game checks below.

1. At selection time, check current upstream releases, model cards, runtime
   support and distribution terms. Compare translation-specific models and
   compact multilingual language models. Include Download candidates above
   1 GB. Record the total initial download, largest file and installed size.
2. Require automatic source detection and direct translation from multiple
   languages, including English, into Japanese. Document supported direct
   pairs separately from quality-checked pairs. The English-only Bergamot
   prototype provides a baseline. Evaluate both editions on the same inputs.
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
| Benchmark | Repeat identical comparisons across candidates, editions and updates. |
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
  improved terminology, invented advice and extra time. Test long-text
  segmentation separately if needed.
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
The targets are 1.5 seconds for Lite and 2–4 seconds or faster for Download.
Four seconds is a goal, never a display timeout.

| Check | Method and evidence |
| --- | --- |
| First use | With assets installed, restart and open the shop immediately. Use an uncached note. Repeat on return from a match. Report these separately from warm runs. |
| Warm runs | Measure fresh notes and translation cache hits separately. Report sample size, typical and slow cases, and the actual times above target. |
| Origin down | Stop distribution, fully restart Deadlock, and translate another unseen note in place. Confirm verified local asset reads and zero additional asset bytes. A previous translation cache hit cannot pass this check. |
| Recovery | Check a missing file, interrupted file, unchanged model across VPK updates and a changed model. Verify retained files, progress, original text and automatic menu recovery. |
| Matchmaking simulation | With the same candidate roster and builds, alternate early notes per hero. Compare empty and partially populated translation caches with the same starting state for each candidate. |
| Match transition | Record RAM, VRAM and frame times before setup, during prefetch, after unloading and after menu return. Confirm immediate download cancellation, zero new match inference, cached display and the pause explanation. |

For the simulation, take snapshots at **15, 30, 60 and 120 seconds**. Record
the count ready per hero, early-category coverage, overall coverage and the
least-prepared hero. Separate pre-existing hits from newly translated notes.
Use a known denominator only. Report inaccessible notes or missing roster
access explicitly. Label a fixture-driven simulation as such.

Keep detailed runs with the approved evaluation inputs. For a release, publish
the measured environment, supported and checked pairs, model and runtime
versions, a performance summary and known limitations. Review all examples
and output for publication first.
