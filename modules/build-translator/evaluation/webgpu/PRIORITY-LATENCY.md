<!-- SPDX-License-Identifier: MPL-2.0 -->

# Beta 3 short-field translation latency

Measured on December 18, 2026 (JST) with the candidate browser engine, an
NVIDIA GeForce RTX 3080 Ti (12 GB, driver 617.42), Chrome 159.0.8154.59 in
hardware-accelerated headless mode, and Node.js 24.15.0.
The screen used the official Tencent Hy-MT3-1.8B Q8_0 GGUF from the
[model manifest](models.json), with its pinned size and SHA-256 verified
before loading. The staged runtime lock was
`b220b6dd547ff67172cd71b50b99076023ccd5a1589e076b7ac94a6e0e841578`.

The final beta 3 engine adds a check for polite negative purchase
instructions after this timing run. Its stage hash differs. The measured
inference path and these two inputs are unchanged. This screen excludes
the surrounding HUD and result checks.

## Method

The [timing screen](priority-latency.mjs) stages the pinned wllama 4.0.0
worker with the candidate's GPU fence, then imports the shipping
[request and inference settings](../../distribution/runtime/overview.mjs)
and [inference adapter](../../distribution/runtime/ui-engine.js).
It uses the same two authored English source strings for each of the seven
priority languages in the order below.

1. Buy a defensive item before the next fight.
2. If the lane is going well, save for the third item.

The model is loaded once (33 GPU layers), followed by a warmup with a
separate Japanese example. Requests are sequential with the production
prompt reuse behavior enabled and temperature zero. The actual generation
limit was verified as 256 tokens for every measured request, with a
1024-token context. The model weights are supplied locally and the
isolated browser's page requests are restricted to the loopback origin.
On Windows, the script checks for Deadlock before and throughout inference
and closes its own browser if the game starts.

Time starts at the inference adapter call. First content is the first
nonempty streamed text chunk. Completion is the return from the adapter
after successful generation and confirmation of the drained GPU queue.
All 14 requests stopped normally, used hardware GPU submissions and
passed the queue fence.

## Results

All measured values are milliseconds (ms), rounded to the nearest
millisecond. Each column corresponds to one source string.

| Target | First content 1 | First content 2 | Complete 1 | Complete 2 | Mean complete |
| --- | ---: | ---: | ---: | ---: | ---: |
| Japanese | 149 | 157 | 398 | 438 | 418 |
| Russian | 178 | 160 | 372 | 475 | 423 |
| Chinese | 175 | 155 | 280 | 300 | 290 |
| Portuguese | 165 | 160 | 375 | 369 | 372 |
| Spanish | 181 | 161 | 343 | 362 | 353 |
| Thai | 180 | 162 | 416 | 524 | 470 |
| Korean | 177 | 159 | 375 | 433 | 404 |

The local model load took 4.138 seconds. The first Japanese warmup produced
content in 339 ms and completed in 539 ms. After warming the model, the
seven languages produced first content in 149–181 ms, and complete
translations in 280–524 ms. The sample is two short fields per language
on one desktop with the game closed. It measures browser inference
latency. Model retrieval, persistent storage setup, HUD scheduling,
in-game display latency, translation quality and behavior on other PCs
remain outside the scope of the screen.

## Reproduce

Use Node.js 24, desktop Chrome with hardware WebGPU, and the pinned
dependency sets for the [runtime](../../distribution/runtime/package.json)
and [evaluation](package.json). Prepare the Q8 model from the manifest
(as described in the [standalone setup](README.md#run)). From the
module directory, run the following PowerShell commands with Deadlock
closed and a new output filename. Set the model path to your local copy.

```powershell
npm ci --prefix distribution/runtime --ignore-scripts --no-audit --no-fund
npm install --prefix evaluation/webgpu --ignore-scripts --no-audit --no-fund --package-lock=false
New-Item -ItemType Directory -Force evaluation/runs
$modelPath = 'evaluation/webgpu/.local/models/Hy-MT3-1.8B-Q8_0.gguf'
node evaluation/webgpu/priority-latency.mjs $modelPath evaluation/webgpu/node_modules evaluation/runs/priority-latency.json
```

The JSON contains the staged lock, settings, warmup, browser version and
the timing and GPU submission count for each request. The ignored
`evaluation/runs/` directory holds only local output.
