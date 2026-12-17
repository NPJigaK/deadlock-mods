# Build a player candidate

This package targets one VPK with automatic first-use setup. The browser
[engine build](runtime/README.md) runs without the game. A player ZIP requires
a local Deadlock installation. Keep stock game files and generated packages
off the deployment runner.

From the Build Translator module root, use Python 3.11+, Node.js 24 and
[Source 2 Viewer CLI 21.2](https://github.com/ValveResourceFormat/ValveResourceFormat/releases/tag/21.2).
Set `DEADLOCK_INSTALL` to the game installation and `BT_ENGINE_ORIGIN` to
the approved HTTPS origin. Do not include the version path. With the
corresponding engine already live, run

```powershell
npm ci --prefix distribution/runtime --no-fund --no-audit --ignore-scripts
python -B -m unittest discover -s distribution -p 'test_*.py'
$tests = (Get-ChildItem distribution -Recurse -Filter '*.test.mjs' | Where-Object FullName -NotMatch 'node_modules').FullName
node --test @tests
if (-not $env:BT_ENGINE_ORIGIN) { throw 'Set the production engine origin first' }
$stock = Join-Path $env:DEADLOCK_INSTALL 'game/citadel/pak01_dir.vpk'
$viewer = (Get-Command Source2Viewer-CLI).Source
python -B distribution/build.py --stock $stock --viewer $viewer --packages distribution/runtime/node_modules --llama-license distribution/runtime/llama-license.txt --origin $env:BT_ENGINE_ORIGIN --verify-live --out out/candidate
```

Use a new output directory. The builder rejects mismatched site contents,
unexpected redirects and incorrect MIME types. It verifies VPK checksums,
re-extracts its three entries and compares each size and SHA-256.
The player ZIP contains one VPK, the [guide](PLAYER.md), text sources and
notices. Only the static site belongs on the engine origin. Keep the local
manifest to compare independently built copies. The `published` field
refers to the player package. `httpsVerified` reports the site check.

For an offline inventory preview omit both `--origin` and `--verify-live`.
The resulting UNCONFIGURED archive cannot run translations. Never distribute it.
A verified candidate is still subject to live compatibility, removal and
[component checks](../../../LICENSES/README.md#build-translator-release-checks).
This build does not install into the game or publish to a mod listing.
