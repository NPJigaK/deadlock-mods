# Source 2 build tools

The build tools read the installed game resources and write the compiled layouts, scripts, and VPKs used by the projector. The packager reads the stock files from the game install at build time.

- `read_stock.py` reads the stock VPK index and selected compiled resources.
- `kv3_base.py` and `kv3_layout_patch.py` decode and write BinaryKV3 v5 and Panorama layout data.
- `panorama_resource.py` wraps Panorama script sources as compiled resources.
- `pack_vpk.py` and `source2.py` pack the VPK and check its index.

The project owner adapted these six files from their earlier Deadlock Build
Translator tools. The BinaryKV3 layout follows the format documented by
[ValveResourceFormat](https://github.com/ValveResourceFormat/ValveResourceFormat).
See the [component notices](../../../LICENSES/README.md) for the scope of
the project terms.

## Build the DMM package

The build takes a local Deadlock installation, Python 3.11+, Git, Node.js, and FFmpeg with the `libmp3lame` encoder. Build the embedded engine in Linux x86-64 or WSL using the same checkout for the packaging step. Run the engine guide's checkout commands from `modules/doom-projector`. The guide covers the pinned Freedoom download, DoomGeneric checkout, and toolchain. [Engine build instructions](../embedded/README.md)

After the engine build creates `embedded/out/manifest.json`, render the music and build the ZIP from `modules/doom-projector` in PowerShell. Set `$deadlockInstall` to the path shown by Steam's **Browse local files** action, and use a fresh output directory at `--output-dir`. The build uses Python 3.14 or newer if the client resources use Zstandard compression.

```powershell
$deadlockInstall = 'C:/Program Files (x86)/Steam/steamapps/common/Deadlock'
npm install --prefix out/music-tools --ignore-scripts libadlmidi-js@2.2.0
node distribution/render_music.mjs
python -B package_dmm.py --game-root $deadlockInstall --output-dir out/dmm-build
```

The ZIP contains one VPK that includes the engine's corresponding source, licenses, Freedoom credits, and runtime assets. After a Deadlock update, package against the target client and retest the Hideout projection.
