# Standalone WebGPU translation screen

Run a local development comparison before preparing a game test. This harness
installs a candidate in a fresh temporary Chrome profile, closes Chrome and
the loopback server, then opens the same profile with the origin down. It
translates all notes after restart. No player input or precomputed translation
is bundled. The harness does not launch or modify Deadlock.

For the next engineering step, use the [Q8 browser and Hideout
check](hideout/README.md). It tests a direct model download, counts GPU
submissions inside the inference worker and separates desktop observations
from the in-game acceptance check.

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
Input is a JSON array of nonempty strings. Its SHA-256 is over the UTF-8
encoding of `JSON.stringify(notes)`. The one-based row number refers to this
array. Repeat with the same array, order and mode for every candidate.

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
  The driver uses a 150-second safety limit per screen, independent of the
  [player-facing timing goals](../README.md#timing-and-game-impact).
