# Doom Projector for Deadlock

Play Freedoom Phase 1 on the projector screen in Deadlock's Hideout. The mod runs locally inside Deadlock and includes the DoomGeneric engine, game assets, and audio in a single DMM package.

![Freedoom Phase 1 on the Hideout projector screen](distribution/screenshots/02-freedoom-title.png)

[Screening room](distribution/screenshots/01-screening-room.png) · [Gameplay](distribution/screenshots/03-gameplay.png)

## Install and play

1. In Deadlock Mod Manager, go to **Mods Library → Add mods → Add Local Mod** and select `doom-projector.zip`.
2. Enable the imported mod and select **Launch modded**.
3. Walk to the screening room in the Hideout. When the Freedoom title appears on the projector screen, press **F8** to start E1M1.

| Keys | Action |
| --- | --- |
| **I / K** | Move forward / backward |
| **J / L** | Strafe left / right |
| **U / O** | Turn left / right |
| **H** | Fire |
| **P** | Use doors and switches |
| **F8** | Start, pause, or resume |

Pausing displays the controls on the projector screen and stops the audio. When you resume, gameplay continues where you left off and the music restarts from the beginning of the track. Quitting Deadlock resets your progress.

![The in-game controls screen showing the key bindings and the F8 resume prompt](distribution/screenshots/04-controls.png)

## Compatibility and performance

Tested with Deadlock builds 6864 and 6865 and DMM 2.3.0. On 6865, the distribution ZIP was installed into a fresh DMM profile and tested by launching the modded client, walking to the screening room, starting E1M1, and fighting the first enemy. Firing reduced the ammo count from 50 to 49. The projector renders gameplay at 160 × 100.

The package includes 69 Freedoom sound effects and 41 music tracks. The tracks were rendered with the DMXOPL3 instrument bank by Sneakernets. In-game events trigger their corresponding effects, and music plays through Deadlock's music mixer. In-game audio was matched against the bundled waveforms for the E1M1 music, the pistol, and the lift starting and stopping. [Instrument bank credits](distribution/DMXOPL3-CREDITS.txt)

Before audio was added, Deadlock FPS was measured in the same screening room on one PC, using the same camera position, camera angle, and E1M1 starting point. Each measurement used the frame count and elapsed time over about 12 seconds.

| Build | Standing still | Turning left and right |
| --- | ---: | ---: |
| Original | 36.2 FPS | 30.0 FPS |
| Skip rendering frames the projector won't display | 47.8 FPS | 46.0 FPS |
| Also optimize pixel conversion and panel updates | 52.5 FPS | 50.4 FPS |

In each build, Doom ran at 35 ticks per second and targeted 18 screen updates per second. Each condition was measured once per launch. The measurements cover the E1M1 starting area.

## How the projection works

The rank board uses a 1024 × 1024 Panorama render target with a region that the board, frames, and electronic display leave unused. The mod draws Doom into that region and maps it onto a quad placed over the projector screen. The quad adds four vertices to the rank-board model and uses the stock Hideout map. [Model and render target](distribution/rank-surface.md)

## Build the DMM package

The build takes a local Deadlock installation, Python 3.11+, Git, Node.js, and FFmpeg with the `libmp3lame` encoder. Build the embedded engine in Linux x86-64 or WSL using the same checkout for the packaging step. The engine build guide covers the pinned Freedoom download, DoomGeneric checkout, and toolchain. [Engine build instructions](embedded/README.md)

After the engine build creates `embedded/out/manifest.json`, render the music and build the ZIP from the repository root in PowerShell. Set `$deadlockInstall` to the path shown by Steam's **Browse local files** action, and use a fresh output directory at `--output-dir`. The build uses Python 3.14 or newer if the client resources use Zstandard compression.

```powershell
$deadlockInstall = 'C:/Program Files (x86)/Steam/steamapps/common/Deadlock'
npm install --prefix out/music-tools --ignore-scripts libadlmidi-js@2.2.0
node distribution/render_music.mjs
python -B package_dmm.py --game-root $deadlockInstall --output-dir out/dmm-build
```

The ZIP contains one VPK that includes the engine's corresponding source, licenses, Freedoom credits, and runtime assets. After a Deadlock update, package against the target client and retest the Hideout projection.

## Credits and licenses

- Engine by the DoomGeneric contributors. [Pinned DoomGeneric source](https://github.com/ozkl/doomgeneric/tree/e257a09527062bfb986b6e5e0780839b6cbd5b71) · [GNU GPL v2 text](distribution/licenses/doomgeneric-GPL-2.txt)
- Game assets by the Freedoom contributors. [Freedoom license](distribution/licenses/FREEDOOM-COPYING.txt) · [Freedoom credits](distribution/licenses/FREEDOOM-CREDITS.txt) · [Per-track music credits](distribution/licenses/FREEDOOM-MUSIC-CREDITS.txt)
- DMXOPL3 instrument bank by Sneakernets. [DMXOPL3 credits and license](distribution/DMXOPL3-CREDITS.txt)
- The embedded engine includes portions of the WASI SDK runtime and code generated by Binaryen. [Runtime notices](embedded/licenses)

## Development builds

| Target | Purpose |
| --- | --- |
| `--target screen` | Dedicated projector layout. With `--map-archive`, the VPK also includes a local Hideout map with the panel placed in the room. |
| `--target watch` | Uses the small **Watch** label above the stock projector to test browser rendering and input on the stock map. |
| `web/` | Test pattern and Chocolate Doom running in WebAssembly. |

Use a new output directory for each development build.

```powershell
python -B build.py --game-root $deadlockInstall --target screen --output-dir out/screen
python -B build.py --game-root $deadlockInstall --target watch --output-dir out/watch
```

For an embedded browser test, pass the HTTPS URL for `web/index.html` in `--page-url`. Use `view=screen` for the projector layout and select `mode=probe` for the test pattern or `mode=doom` for the game.

```powershell
python -B build.py --game-root $deadlockInstall --target screen `
  --page-url 'https://example.com/doom/index.html?mode=probe&view=screen' `
  --output-dir out/screen-html
```

This produces `doom_projector_dir.vpk`, the layout XML, and `build.json`. Host the page and Doom assets on the same HTTPS origin for the in-game browser. [Deadlock AI Mod Kit's browser loading details](https://github.com/UnExploration/deadlock-ai-mod-kit/blob/main/docs/04-persistence-and-io.md#pattern-a-in-detail-the-https-bridge-page)

To test the page in a regular browser, fetch the Chocolate Doom and Freedoom Phase 1 assets and run a local static server. [Browser setup](web/README.md)

### Patched Hideout map

`map_patch.py` generates a local copy of the installed Hideout map with a fixed panel in front of the screen. The placement was measured on client 6864 (SourceRevision 11254827). Pass `--start-in-room` to spawn in the screening room during testing. The release build uses the stock spawn.

```powershell
python -B map_patch.py --source "$deadlockInstall/game/citadel/maps/dl_hideout.vpk" `
  --output out/placement/dl_hideout.vpk
python -B build.py --game-root $deadlockInstall --target screen `
  --map-archive out/placement/dl_hideout.vpk `
  --page-url 'https://danborden1.github.io/doom-web/' `
  --output-dir out/room-doom
```

To test the native embedded engine with the patched map, pass `--map-archive out/placement/dl_hideout.vpk` to `package_dmm.py`. For the browser build above, use `?mode=doom&view=screen&warp=1,1` with the project's own test page.

Draw 7 of the combined map mesh contains the screen's 16 triangles. The cloth inside the frame measures 139.4 × 98.05 Source units. A panel centered at `12246.942 -5409.397 -244.738` sits 0.5 units in front of the cloth toward the projector. Its in-game angle was `0 0 90`.

The test map uses the stock resource path `maps/dl_hideout.vpk`. Client 6864 loaded the full replacement map from a regular mod VPK and spawned the player in the screening room. An entity-only override was ignored, and a minimal archive lost the stock lighting and geometry. The full-map build is for local testing.

### Rendering tests

- The local projector server displayed Chocolate Doom's E1M1 and accepted movement, turning, and firing from Deadlock. The projected ammo counter dropped from 50 to 49. This test build runs Node.js and headless Edge. [Local projector server](companion/README.md)
- Deadlock's embedded browser displayed the start screen of an HTTPS demo, but click delivery to the start button was unreliable.
- Client 6864's Panorama runtime lacked WebAssembly support. The release uses an engine compiled to JavaScript ahead of time and draws the pixels with native Panorama panels.

## Offline checks

```powershell
node panorama/projector.mock.test.js
node panorama/embedded_projector.mock.test.js
```

With the pinned web assets staged, run `node web/tests/contract.mjs` for the browser prototype. After building the embedded engine, run `node embedded/smoke.mjs` to check movement, turning, and firing.

The map test on client 6861 reloaded all 460 original entities with their KV3 types intact and found the one added panel. The other 274 resources matched the stock assets by size and SHA-256. The map extracted from the outer VPK matched the generated input.

Headless browser tests covered the test pattern, key presses and releases, Chocolate Doom's E1M1, and ammo consumption when firing.
