# DoomGeneric in Panorama

Runs DoomGeneric and Freedoom Phase 1 inside the game's Panorama JavaScript runtime. The Doom engine is compiled to a private WASM build intermediate and translated to JavaScript by Binaryen. The installed package needs typed arrays and Math.imul. It ships the IWAD as small LZ4-compressed JavaScript assets and allocates its own memory. It runs without network access, a browser, WebAssembly support, or a companion process. The port starts in E1M1 and keeps game progress in memory.

## Build

Use a Linux x86-64 environment or WSL. Install Python 3.11+, Git and the shared LZ4 library (`liblz4-1` on Debian or Ubuntu). The smoke test also uses Node.js. Extract the WASI SDK `.deb` with `dpkg-deb -x [package] [directory]` and use its enclosed `opt/wasi-sdk` path. Extract the Binaryen archive and use the directory that contains `bin/wasm2js`.

| Producer input | SHA-256 |
| --- | --- |
| WASI SDK 29 Linux x86-64 .deb | `20a5b880814adc14b93f8b14a2230e75a6174a1b77493c50e8fc00d27dcfdcb2` |
| Binaryen 133 Linux x86-64 .tar.gz | `2dc9c7813f5375db93d96ead4b78222fcc3e2677bbb832297af4797782a37489` |

[WASI SDK 29](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-29) · [Binaryen 133](https://github.com/WebAssembly/binaryen/releases/tag/version_133)

From the repository root in Linux or WSL, fetch the pinned IWAD, clone DoomGeneric, and run the build. The download script stages the Freedoom v0.13.0 IWAD and its notices in `web/assets/doom`. Pass `--archive /path/to/freedoom-0.13.0.zip` to use an existing copy of the official archive.

```sh
python3 embedded/fetch_freedoom.py
mkdir -p embedded/.build
git clone https://github.com/ozkl/doomgeneric.git embedded/.build/doomgeneric
git -C embedded/.build/doomgeneric checkout --detach e257a09527062bfb986b6e5e0780839b6cbd5b71
python3 embedded/build.py --sdk /path/to/wasi-sdk --binaryen /path/to/binaryen
node embedded/smoke.mjs
```

The default output in a checkout is `embedded/out`. Its manifest lists the JavaScript include order, the corresponding source archive for the engine and port, and the notices to ship with the DMM package. The licensed runtime inputs are WASI libc revision `ac020b86fd44bafe60aa4fa12f407d16e3731329`, LLVM revision `222fc11f2b8f25f6a0f4976272ef1bb7bf49521d`, and Binaryen version 133. The playback test sets `WebAssembly` and `atob` to undefined, then checks the textured E1M1 frame, movement, turning, and ammo consumption.

The source archive includes the pinned DoomGeneric sources, the producer and port scripts, and the runtime notices. To rebuild from the archive, run these commands from the extracted directory.

```sh
python3 fetch_freedoom.py --output-dir assets
python3 build.py --source doomgeneric --wad-dir assets --sdk /path/to/wasi-sdk --binaryen /path/to/binaryen
node smoke.mjs
```

## Host interface

Load the scripts listed in `manifest.json` in order, then call `$.DeadlockDoomEngine.create()`. Call `tick()` once per 35 Hz engine tic. Call `tick(false)` to advance the game and process input without generating a new frame. `readFrame()` returns `{width, height, rgb}`, with a 320×200 RGB view of the last rendered frame. `input(action)` sends a short input pulse. `setKey(action, pressed)` holds or releases an input. Supported actions are `forward`, `back`, `left`, `right`, `strafe-left`, `strafe-right`, `fire`, and `use`. `ammo()` returns the current number of bullets for verification.

For a 160×100 surface, call `readPackedFrame()` after a draw. It returns `{width, height, colors}` with a `Uint16Array` view of 12-bit RGB pixels. Each color is the 2×2 average of the matching 320×200 pixels, quantized to four bits per channel. The view is reused on the next call. Calling `readFrame()` opts this engine into full RGB conversion so any previously returned RGB views remain live.

After advancing the game, call `drainSounds(start, stop)` to consume queued audio events in order. `start(name, volume, separation, channel)` receives the uppercase IWAD sound lump, volume 0–127, stereo separation 0–254, and Doom channel 0–7. The optional `stop(channel)` receives explicit engine stops. A sound that reaches the end of its sample finishes naturally. `music()` returns the current `{name, looping, sequence}` or `null`. The sequence changes each time the engine starts or stops a track. Both methods also work after `tick(false)`.
