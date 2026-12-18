# Tinfoil Hats for Everyone

[Download 1.1.0 on GitHub](https://github.com/NPJigaK/deadlock-mods/releases/tag/tinfoil-hat-v1.1.0) · [GameBanana](https://gamebanana.com/mods/756828)

## Purpose

Give each playable Deadlock hero a fitted foil hat. Version 1.1.0 changes
the models and leaves the top-bar portraits alone. Only you see the hats.
The mod includes companion caps for Baba, Calico, Graves, Rat King and Rem.

## Choose your heroes

The release ZIP contains 44 VPKs, one per hero. Mo & Krill share one file.
Companions and summons come with their heroes.

1. Close Deadlock. In Deadlock Mod Manager (DMM), choose **Mods Library → Add mods → Add Local Mod** and select `Tinfoil_Hats_for_Everyone_v1.1.0.zip`. You can also get the mod from the DMM store.
2. Enable the mod in **Mods Library**. Leave all 44 files checked for the full roster, or uncheck **Select All** and pick your heroes.
3. Click **Install Selected**, then **Launch modded**.

To change your selection later, open **Manage files** in **Mods Library**
and click **Apply** after making your changes. If another skin replaces a
hero's model, leave that hero unchecked to keep the skin. Disable older
copies of the mod before enabling 1.1.0.

![DMM's Manage Files window with only Baba and Calico selected out of 44 heroes](docs/manage-files.png)

*Only worried about Baba and Calico? We've got you covered. This is the Manage Files screen after installation.*

## Current status

The 1.1.0 ZIP uses models built for Steam build `27334807`. Across its 44
hero VPKs it contains 47 models and six shared material and texture files.
It omits the portrait overrides from 1.0.0. The full roster build below
still produces portraits and a combined VPK for development. Keep only
the models and shared foil resources when packaging the 1.1.0 variant.

The 44 release VPKs passed offline checks. Earlier solo Hero Sandbox
tests covered a subset of heroes. Some combinations of individual files
still need in-game checks. Game updates can change model layouts and
skeletons. Review the affected resources before updating a pinned model hash.

## Dependencies

Keep the [Doom Projector module](../doom-projector/README.md) in the
checkout. The compilers reuse its Source 2 resource readers. The default
portraits use your installed game and the source here.

| Task | Tools |
| --- | --- |
| Test portrait placements | Node.js 24.15 or later |
| Build the shared cap and material | [uv](https://docs.astral.sh/uv/) with Python 3.12 |
| Build all hero packages | Windows, the matching game build, [Source 2 Viewer CLI](https://s2v.app/ValveResourceFormat/guides/command-line.html) 21.2, Node.js with npm, uv with Python 3.12 and 3.14, OpenGL 3.3 |
| Supply painted portraits | The roster tools plus FFmpeg on `PATH` (tested with 8.1.1) |

## Development

From a fresh checkout, run the commands below in `modules/tinfoil-hat`.

### Quick checks without Deadlock

The [portrait tests](roster/painted_portraits.test.mjs) exercise every
placement using synthetic pixels. Build the shared cap and material before
running the [brim checks](roster/test_brim.py). These checks need neither
a graphics context nor external artwork.

```powershell
node --test roster/painted_portraits.test.mjs
uv run --python 3.12 build.py
uv run --python 3.12 roster/test_brim.py
```

Look for `.local/prototype/foil_single.glb` and
`.local/vyper/material_content/materials/devkey_tinfoil_hat/foil.vmat`.
For a visual comparison of both prototype shapes, run
`uv run --python 3.12 prototype/build.py` with OpenGL 3.3 available.

### Full roster build

On the first run uv resolves the Python packages. The build installs
`meshoptimizer@1.3.0` under the run directory with npm lifecycle scripts
disabled.

Set `$viewer` to the CLI executable and `$stockVpk` to the installed
`game/citadel/pak01_dir.vpk`. Keep the numbered VPKs beside it. Both paths
can be outside the checkout.

```powershell
$viewer = Read-Host 'Path to Source2Viewer-CLI.exe'
$stockVpk = Read-Host 'Path to pak01_dir.vpk'
uv run --python 3.12 build.py --viewer $viewer --stock-vpk $stockVpk
```

[build.py](build.py) exports the stock inputs, fits and compiles the models,
checks the companions, builds the portraits and verifies each VPK. It prints
a new run directory under `.local/roster/steam-build-27334807/`. A completed
run has 44 individual files and `tinfoil-hat-all-supported-heroes.vpk` in
`packages/`. The build leaves the game installation untouched. Run one
build at a time per checkout because the fitted caps share output paths.

If a step fails, inspect its error and the run's `compiled/models.json`
when present. Correct the cause and start a fresh build. Use the smaller
checks below when only the portraits change.

### Optional painted top-bar portraits

To use your own artwork, pass `--art` with a directory of straight-alpha
RGBA PNGs. The source tree contains placements and tests. Matching a
particular painting requires that painting as input.

```powershell
uv run --python 3.12 build.py --viewer $viewer --stock-vpk $stockVpk --art .local/portrait-art
```

Place all 132 inputs directly in the artwork directory. Match the names in
`stock/panorama/images/heroes/` under the run directory. Keep the stock pose
and framing. Mo & Krill use `digger_card_psd.png`,
`digger_card_critical_psd.png` and `digger_card_gloat_psd.png`. Each image
includes both caps. Separate layers position each cap independently.

To iterate on just these three images, reuse a completed run from the
same build. The following commands write new cards and packages without
rebuilding models. Use a hero key from `inventory.json` in both commands.

```powershell
$run = Read-Host 'Path to the completed roster run'
$trial = Join-Path $run ('revision-' + [guid]::NewGuid().ToString('N'))
$cards = Join-Path $trial 'cards'
node roster/painted_portraits.mjs --inventory-root $run --art .local/portrait-art --output $cards --hero hero_krill
if ($LASTEXITCODE -ne 0) { throw 'Portrait check failed' }
uv run --python 3.12 roster/package.py --viewer $viewer --inventory-root $run --models (Join-Path $run 'compiled') --vyper-vpk (Join-Path $run 'foil-materials.vpk') --cards $cards --output (Join-Path $trial 'packages') --hero hero_krill
```

## Entry points

| Goal | Start here |
| --- | --- |
| Change the common silhouette or foil finish | [Cap geometry](prototype/build.py) and [material maps](vyper/build_material.py) |
| Move a hat or correct clipping | [Per-hero placements](roster/cap_placements.json), [fitting](roster/fit_caps.py) and [hair and hat cutouts](roster/removals.py) |
| Change a custom shape | [Mo & Krill](mo_krill/fit.py), [Rem](rem/foil_geometry.py), [The Doorman](doorman/fit.py), [Abrams](abrams/fit.py), [Billy](billy/fit.py), [Rat King](rat_king/fit.py), [Seven and Celeste](roster/seven_celeste.py) |
| Fit a companion | [Attachments](roster/companions.py) and [checks](roster/check_companions.py) |
| Adjust the rendered portraits | [Renderer](roster/portraits.py), [placements](roster/card_placements.py) and [cutouts](roster/card_cutouts.py) |
| Adjust painted portraits | [Placements](roster/portrait_fits.json), [compositor](roster/portrait_layers.mjs) and [command](roster/painted_portraits.mjs) |
| Investigate a game update | [Roster selection](roster/stock.py), [model compilation](roster/compile_models.py) and [package validation](roster/package.py) |

## Constraints

Keep the folded rim and bent tip recognizable. Follow each hero's silhouette.
For example, Seven has three narrow rods, Celeste wears a miniature cap on
her horn, and Rem's nightcap follows its original bones.

For a shared cap, use the optional `brim` entry in
[cap_placements.json](roster/cap_placements.json) to deepen the fit while
keeping the tip in place. `front_mm` lowers the middle of the brow and
`side_mm` lowers the temples and back, in millimetres after placement.
`rim_scale` and `crown_scale` are optional width and depth multipliers
at the folded edge and just above it. Both default to `[1, 1]`. Where the
bands overlap, their weighted changes from 1 add together. Check the
eyebrows, glasses and hair from the front, then inspect the back of the
head from the player's usual angle.

When the brim rests on bulky hair, adjust `HAIR_FITS` in
[removals.py](roster/removals.py). Each fit lowers and narrows the hair
above a chosen height. Check the affected vertex count at each level of
detail. Inspect the compiled model for the final fit, since the placement
preview uses the original hair.

Painted layers use native pixels from the top left. `fit` sets the scaled
width, height and x/y offsets. `top` and `cut` trace the crown and brim.
`shiftY` moves the painting vertically. `transition` sets the feather radius.
Each boundary, shift or radius accepts a number or increasing `[x, value]`
points. `x` limits the horizontal range and `edge` fades its sides.

Use `replace` to remove a hat, `over` to keep the background, `clear` to erase
a patch, `stock` to restore the foreground and `matte` to clear faint pixels
up to `alphaMin`. The `locks` rectangles protect original features. Right and
bottom bounds are exclusive. Inspect the whole card at native size and
under the HUD mask. The pixel tests check only the marked features.

## Contributing

- Follow the [repository guide](../../CONTRIBUTING.md). Include the hero,
  affected poses or card states, game build and checks run. Add a synthetic
  regression test for a compositor change.
- Check the brim, hair and companions in motion and at each level of detail.
  For a local test in [Deadlock Mod Manager](https://docs.deadlockmods.app/using-mod-manager/library),
  use either the combined file or selected individual files. Another skin
  replacing the same model can conflict. In a solo Hero Sandbox session,
  check that the release changes the hat and leaves the top-bar card alone.
  Check both the model and the card when testing a development build
  with portrait overrides.
- Keep extracted game assets, paintings, local measurements, captures and
  generated packages under the ignored `.local/` directory. Submit source,
  authored tests and a short verification summary.

## Credits and licenses

KagiJPN designed the hats. Valve created the original Deadlock models,
animations and hero portraits. See the [repository terms](../../LICENSE.md)
for source contributions and the [GameBanana listing](https://gamebanana.com/mods/756828)
for the release terms.
