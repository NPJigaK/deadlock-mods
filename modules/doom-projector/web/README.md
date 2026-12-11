# Deadlock Doom projector browser side

This directory is a browser-only prototype for a Source 2 HTML world panel.
It starts in a visible, dependency-free probe mode. For the embedded engine
in the DMM package, see the main README. [DMM installation](../README.md#install-and-play)

## Modes

```text
index.html              animated projection probe (default)
index.html?mode=probe   force the probe
index.html?mode=doom    load the pinned Chocolate Doom + Freedoom host
index.html?mode=probe&view=screen   compact canvas-only projection surface
index.html?mode=doom&view=screen    compact Doom surface for a world panel
index.html?mode=doom&warp=1,1       start the bundled IWAD at Freedoom E1M1
index.html?mode=doom&view=screen&warp=1,1&bridge=1
```

The probe paints a 320×200 pixelated frame at a 35 Hz target, exposes the
current frame and held key set, and updates `document.title` on every input
transition. The title channel uses the Panorama contract: the initial page
signal is `DOOM_PROJECTOR|READY`, key transitions are
`DOOM_PROJECTOR|KEYDOWN|KeyW` / `DOOM_PROJECTOR|KEYUP|KeyW`, and a hidden page
emits `DOOM_PROJECTOR|EXIT`. Other states retain the same prefix, for example
`DOOM_PROJECTOR|PROBE|running` or `DOOM_PROJECTOR|DOOM_READY`. `Reset` releases
held keys and resets the probe frame. The Emscripten SDL window title is
captured as `window.DeadlockDoomProjector.engineTitle` and cannot overwrite the
Panorama protocol title.
The `view=screen` variant hides the topbar, controls, telemetry, and notice;
the canvas and boot overlay fill the viewport while `document.title` remains
the status channel.

## Doom host

`assets/doom/` is staged from `danborden1/doom-web` at commit
`e0ba81004e27e7d66141925dfebb091a558e2fe8`:

- Chocolate Doom Emscripten engine: GPL-2.0
- Freedoom Phase 1 IWAD v0.13.0: BSD-3-Clause
- corresponding source revision: `Saketh-Chandra/doom-wasm-pwa@a77edfd8bbc7`

The exact byte sizes and SHA-256 values are in `doom-assets.json`. The two
licenses and Freedoom credits are kept beside the binary assets.

If the large binary files are absent from a checkout, reproduce the staging
from the pinned commit with:

```powershell
.\tools\download-doom-assets.ps1
```

Doom mode uses the bundled `freedoom1.wad` by default. The file picker accepts
a user-supplied `.wad` IWAD; the first four bytes are checked for the `IWAD`
header, then the file is written only to the Emscripten virtual filesystem in
memory and is never uploaded or persisted by this page. Pick the file before
clicking the projected screen to start the engine. A PWAD/PK3 is deliberately
rejected because this Chocolate Doom launcher has no verified base-IWAD/mod
selection contract.

The Emscripten build is kept as an upstream asset rather than rebuilt here.
The host loads it only after Doom mode is selected, so the normal probe has no
network or asset dependency. A static HTTP(S) origin is required for the
WASM/XHR path in the embedded browser; a `file:` URL is not a supported Doom
launch environment.

Click the canvas or press Enter to start. Use WASD to move, Left and Right to
turn, Space to fire, E to use, and Esc to open the game menu. Quit from the
menu or press F10 then Y. The engine emits `DOOM_PROJECTOR|EXIT` on exit so the
Panorama host can close the display and release focus. Reset and mode changes
reload the document to give the Emscripten engine a fresh session.

With `bridge=1`, the Panorama host can also start and control Doom through
same-document URL fragments. Use `#dp=1,start` to start after loading,
`#dp=2,forward` to move and `#dp=3,fire` to shoot. The other actions are
`back`, `left`, `right`, `strafe-left`, `strafe-right`, `use`, and `exit`.
Sequence numbers must increase within a document. A single gameplay command
holds its SDL key briefly and then releases it. Repeated commands extend the
hold. The bridge defaults to silent mode so it can start from the native
keybind without a Chromium audio gesture. `sound=on` opts into sound.

## Local check

Use Node.js 22 or newer. Run the following from this directory. The smoke test uses a local Microsoft Edge installation.

```powershell
node .\tests\contract.mjs
node .\tests\edge-doom-smoke.mjs
node --check .\app.js
node --check .\doom-host.js
node --check .\probe-renderer.js
node --check .\mode.js
```

The contract check validates the pinned assets, licenses, WAD header, and the
browser-side mode/input/status hooks. The Edge smoke test runs the pinned
engine and checks the title, E1M1 rendering, keyboard movement, turning,
ammunition display, and quit. For E1M1 it sends the same fragment commands
as the Panorama host and verifies that the document survives those updates.
It also checks that stale commands are ignored. Source 2 panel rendering and
focus require a separate in-game check.
