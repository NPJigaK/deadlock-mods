# Tinfoil Hat

**Prototype · no download**

## Purpose

Add a handmade tinfoil hat to every playable Deadlock hero as seen by the
player who installs the mod. The first release targets hero models in matches
and practice, together with the hero portraits in the in-match top bar. The
shared design is a slightly oversized, crumpled cap with a folded rim and one
bent tip. The cap is fitted to each hero's head, with custom silhouettes and
miniature caps for selected companions.

## Hat and portrait designs

Keep the original pose, face size, and framing of each top-bar portrait. Add the
hero's corresponding hat and use the space already available around the face.
Adjust the crop slightly where a defining fold or tip needs room. The hat and
portrait belong to the same hero download.

Use Vyper's one-tip cap for the common fit. Where the foil follows an existing
hat, sculpt folds into the mesh and give the silhouette a visible pinch.

| Hero | Hat design |
| --- | --- |
| **Mo & Krill** | Replace Mo's newsboy cap with a large fitted foil cap and give Krill a tiny match. Give both the same folded rim and bend. |
| **Rem** | Keep the droop and tassel in both variants, fold the crown in 3D, and pull up one bent foil point. |
| **The Doorman** | Fit a sculpted foil shell over the uniform cap, keeping its gold lower edge and pinching the foil above its original crown. |
| **Abrams** | Tilt the cap around the long horn and leave the short horn visible below the raised foil edge. Bend the point over the slanted crown. |
| **Billy** | Cut two openings and curl the torn foil back around the horns. Keep the gathered point and leave the hair spikes visible. |
| **Seven** | Crimp a wide tilted cuff around the head plate and wrap its three connectors in slender, bent foil rods. |
| **Celeste** | Cap the end of the horn with a miniature tilted foil cap and leave the hair clear. |
| **Rat King** | Wrap the middle of the crown, turn one foil point between the five spires, and cap the three riders and the summoned rat. |
| **Haze** | Replace the high hair shape and smoke overhang with a fitted cap above the forehead mark. |
| **Paige** | Remove the bun, close its opening and wrap the foil over the crown and behind the face-framing curls. |
| **Holliday** | Replace the broad hat with a narrower cap that follows the sweep of her hair and leaves the side locks visible. |
| **Nurse Harrow** | Remove the bun and long hairpin. Shorten the back of the cap and keep the flared hair at both temples. |
| **Lady Geist** | Tuck the crown of the hair under a lower, smaller cap. Keep the side curls and the flower at her temple, and remove its three long pins. |
| **Baba and Calico** | Cap Baba's seated and flying pigeon and fit a foil cap to Calico's shoulder cat after removing its ears. |
| **Rem and Graves** | Cap Rem's helper and Graves's ghoul with small foil caps fitted to their animated heads. |

## Current status

The full roster build targets Steam build `27334807`. Of 68 hero definitions
in the installed `scripts/heroes.vdata_c`, the inventory selects the 44 that
are enabled and marked Release. The 44 individual VPKs and the combined VPK
cover the main model and three top-bar cards for each hero. The Rem, Graves
and Rat King downloads also include their spawned companion model. The
combined VPK includes the same companion models.

Source 2 Viewer verified all 45 VPKs and exported the 47 staged models to
glTF. The 132 cards decoded from the combined VPK match the authoring PNGs
pixel for pixel. The companion check verified 28 foil draws across the
relevant visibility groups and levels of detail (LODs).

The optional painted portrait build changes all 132 top-bar cards. In the
local build, all 334 protected regions on the decoded cards match the stock
RGBA pixels. These include eyes, mouths, face markings and foreground details
such as Mo's chain. The 47 models and six shared material resources match the
full roster build in size and SHA-256. This pass was checked offline. The
painted cards still need an in-game check.

The latest fit pass reduced the cap width by 28% on Holliday, 14% on Nurse
Harrow and 34% on Lady Geist relative to the preceding roster build. The
three caps follow the head in 99 offline pose samples (11 samples per
idle, run and jump clip per hero). The brims sit slightly inside the hair.
No hair broke through the upper foil in these samples. The nine corresponding
top-bar cards were checked under the HUD mask. The other 41 individual VPKs
matched the preceding build in size and SHA-256. These three new fits still
need an in-game check.

### Earlier roster checks

An offline fit pass reviewed all 44 heroes' default LOD0 meshes from five
angles. The visible gap under Infernus's cap closed after lowering and
leveling the brim. Mo and nine other heroes also received individual rim
adjustments. The brim stayed seated in sampled idle, run, and jump poses
for the ten common-cap adjustments. Seven's narrower rods are reflected in
all three HUD cards.

A local Hero Sandbox session on in-game build `#6,913` confirmed Seven's
revised hat and the cap brim on Infernus, Celeste's horn-tip cap, the
cap on Calico's shoulder cat, Rat King's riders, Rem's helper, and two
ghouls spawned from Graves's gravestone. The corresponding hero portraits
were visible in the top bar.

The preceding roster revision removed parts of stock hats and hair from 20
hero models, including the cat's ears, and closed scalp or ear openings on
Calico, Kelvin, Holliday, and Paige. In that revision, offline comparisons
showed no intersections for the 29 refitted heroes in the sampled default
LOD0 bind pose. Holliday, Paige, Nurse Harrow, Yamato, and Silver also
cleared 45 sampled idle, run, and jump poses. Companion pose previews covered
the pigeon, the shoulder cat, the Rat King riders, and the separately
spawned models. Seven and Celeste were previewed in stock movement clips.

Rem's three cards now use the same illustrated cap in the individual and
full roster builds. The bent point, jagged folds, and brighter creases were
checked with the game's top-bar mask at widths of 70, 56, and 36 pixels.
In an earlier prototype, Seven's cap rested on the head plate, Celeste's cap
sat behind the horn and Vindicta's cap rested above the hair. Rat King, Haze
and Paige had individual sculpts and matching top-bar cards. Their fits were
previewed in idle, run, jump and one ability pose. Paige's earlier cap cleared
the moving bun across 4,198 samples from 142 non-additive clip entries.

The pre-review combined VPK was checked in a single solo Hero Sandbox session on
in-game build `#6,913`. Rat King's wrap stayed on the crown in a jump. Haze's
cap stayed visible during Bullet Dance. Paige's jumping pose showed the cap
and bun separately. Bebop and Celeste wore the revised caps through jumps,
Vindicta during Flight, and Seven on the head plate in the normal stance.
Storm Cloud obscured Seven's foil in live lighting. Stock start and loop
poses confirmed the cap and plate move together in the offline preview.
Both the normal and low-health HUD displayed Rem's revised crumpled cap.
The gloat card was verified through the compiled texture and mask preview.
DMM's test entry was removed and the original add-on hashes matched.

The previous combined VPK was enabled in Deadlock Mod Manager (DMM) and
checked in one solo Hero Sandbox session on in-game build `#6,913`. The 3D
hats and normal top-bar portraits appeared for Vyper, Mo & Krill, Rem, The
Doorman, Abrams, Billy, and Nurse Harrow. Both of Mo & Krill's hats were
visible from the front. Rem's winter cap retained the raised point during a
jump and the nap cast. The Doorman's gold rim, Abrams' asymmetrical fit during
a shoulder charge, and Billy's two horn openings were visible in game. Billy's
low-health top-bar portrait retained the hat. The gloat portraits, alternate
ability forms, and the rest of the roster were outside this live sample.
The console reported a skeleton reference warning for Billy. The stock gun
overlay graph references Kelvin's skeleton, and the modified model retains
Billy's stock animation data. The sampled Billy poses displayed as expected.
After the session, the test entry was removed from DMM and the original
add-on files matched their pre-test SHA-256 hashes.

The earlier live tests below cover the Vyper, Mo & Krill, and Rem prototypes.

The Vyper foil finish VPK targets Steam build `27334807` (in-game build `#6,913`).
The cap is weighted to Vyper's head across all four model LODs and leaves the
eyes and the original head protrusions visible. The finish update strengthens
the broad folds in the normal map, adds crease shading, and lowers roughness
from 0.205 to 0.17. The VPK has the same seven entries as the first test, with
byte-identical model data and changes to the two foil textures. Source 2 Viewer
verified the archive and exported the model with the updated textures.

In the Hideout and the solo Hero Sandbox, the updated foil showed deeper
creases and retained bright edges at the normal camera distance. The cap
followed Vyper during a jump in the Sandbox. Sustained aiming, distant views,
and match maps are still unverified. Disabling the VPK in Deadlock Mod Manager
(DMM) removed its active add-on and restored the three original active files.

The Vyper and Mo & Krill comparison uses the same tested foil material. Mo's
large cap and Krill's small cap follow their own head bones across four model
LODs. Both heroes have separate hat overlays for their normal, critical, and
gloat top-bar cards. Source 2 Viewer verified all three VPKs and decoded the
six cards in the combined VPK pixel-for-pixel against the source PNGs.

The combined VPK was temporarily enabled in DMM and tested in the solo Hero
Sandbox. The normal top-bar cards showed Vyper's cap and Mo & Krill's pair.
Vyper's 3D cap and Krill's small cap were clear from the player camera. The
tip of Mo's cap was visible above his shoulder. A follow-up test used a Mo &
Krill practice dummy to confirm both caps from the front at close range. Mo's
nose remained visible beneath the foil. The comparison was disabled after
both tests, and all pre-test add-on hashes matched. Ability poses and the
gloat card still need a live check.

The first Rem cap kept its original silhouette, drooping tip, and tassel. The
foil replaced the material on the existing skinned cap triangles, including the
seasonal trim and pom-pom. Four LODs and the separate no-shirt garment retain
the stock geometry and rig. The top-bar art keeps the eyes, framing, and
original alpha in the normal, critical, and gloat cards. Source 2 Viewer
verified the Rem-only VPK and the three-hero VPK. The cap's deformed vertex
positions match the stock model in 121 sampled test poses. Across 7,849 poses
from 107 stock clips, neither variant intersected the open-eye mesh. The
motion preview shows idle, run, jump, crouching cast, nap, and nap exit in
both cap variants. The solo Sandbox confirmed the winter cap and normal cards
in game, including the cap during a jump and on a sleeping practice dummy.
The critical and gloat cards were checked offline.

The new Rem mesh adds a raised, bent foil point to the crown in both variants
while retaining the three stock hat bones and their weights. Offline checks
compared the compiled folds to the source geometry at each LOD and checked
the deformed cap against Rem's open eyes. The Doorman, Abrams, and Billy caps
were also reviewed from multiple angles in their stock bind poses.

## Planned distribution

Publish Tinfoil Hat on a single GameBanana mod page and use DMM as the install
and file-selection workflow. List each download separately in the Files section.

| Download | What to install |
| --- | --- |
| **Vyper Only** and other hero files | Each download has one self-contained hero VPK inside a ZIP. Select as many hero files as desired. |
| **All Supported Heroes** | One ZIP with one VPK covering the heroes listed for that release. |

Build both options from the same set of hero overrides. Within a release, shared
foil resources have matching bytes across the hero files and appear once in the
combined VPK. Use either the combined file or the desired hero files in a DMM
profile. To keep another model skin for a hero, select the individual Tinfoil Hat
files for the other heroes. DMM can change file selections through **Manage
files**. The release page should list the supported heroes, tested game build,
original hat-model credit, and install and removal steps. See the
[DMM library guide](https://docs.deadlockmods.app/using-mod-manager/library).

The first package comparison uses Vyper and Mo & Krill. The combined VPK has
been checked in the Sandbox. DMM checks with the individual VPKs are pending.
Verify one hero by itself, both individual files together, and turning one off.
Check that the top-bar portrait follows the same enabled hero selection.

## Entry points

- [`prototype/build.py`](prototype/build.py) generates the original shared cap,
  the twin-tip study, and comparison renders.
- [`vyper/fit.py`](vyper/fit.py) places the shared cap against a local stock
  Vyper export. It writes a hat-only GLB, the head-relative transform, and a
  static fit preview. Use `--no-preview` to skip the preview.
- [`vyper/build_material.py`](vyper/build_material.py) prepares the original foil
  material, color map, and normal map for Source 2. `--output-root` stages the
  files in a separate content root for comparisons.
- [`vyper/compiled_model.py`](vyper/compiled_model.py) adds the weighted hat to
  the pinned local Vyper model. The stock rig, hitbox, and animation data are
  carried through from the installed model.
- [`mo_krill/fit.py`](mo_krill/fit.py) fits the two caps to the stock Digger GLB.
  [`mo_krill/compiled_model.py`](mo_krill/compiled_model.py) weights the caps to
  Mo's `head` and Krill's `rider_head` in the installed model.
- [`portraits/build_cards.py`](portraits/build_cards.py) renders the cap onto
  the original cards. [`package_canary.py`](package_canary.py) compiles the cards
  and packages the individual VPKs and the combined VPK.
- [`rem/fit.py`](rem/fit.py) fits the foil UVs to Rem's original cap and
  renders ordinary and seasonal previews. [`rem/compiled_model.py`](rem/compiled_model.py)
  applies the folds and foil to the animated cap across the stock garment variants.
- [`roster/stock.py`](roster/stock.py) reads the installed roster, names, models,
  and cards. [`roster/fit_caps.py`](roster/fit_caps.py) fits the common cap.
  [`roster/compile_models.py`](roster/compile_models.py) builds the model overlays.
- [`roster/removals.py`](roster/removals.py) hides overlapping accessories and
  hair on 21 heroes, closes selected seams and reshapes Lady Geist's crown.
  [`roster/seven_celeste.py`](roster/seven_celeste.py) builds
  Seven's crown and Celeste's horn cap.
- [`roster/companions.py`](roster/companions.py) attaches miniature foil caps
  to the embedded companions and their separate models.
  [`roster/check_companions.py`](roster/check_companions.py) checks their LODs,
  visibility groups, fit, and bone binding.
- [`roster/portraits.py`](roster/portraits.py) builds the original-frame cards,
  using [`roster/card_cutouts.py`](roster/card_cutouts.py) for the outlines of
  the hair and headwear. [`roster/package.py`](roster/package.py) builds the
  complete archive set.
- [`roster/painted_portraits.mjs`](roster/painted_portraits.mjs) fits separately
  supplied artwork with [per-card placements](roster/portrait_fits.json).
  [`roster/portrait_layers.mjs`](roster/portrait_layers.mjs) blends the foil
  and checks that protected features keep their stock pixels.
- [`rat_king/fit.py`](rat_king/fit.py) sculpts the crown wrap.
  [`haze/fit.py`](haze/fit.py) and [`paige/fit.py`](paige/fit.py) reproduce
  the earlier hair-preserving fits.
  [`paige/check_motion.py`](paige/check_motion.py) checks the bun clearance
  against a stock GLB exported with `--gltf_export_animations`.
- [`vyper/compiled_material.py`](vyper/compiled_material.py) writes the foil
  VMAT and textures using the installed Vyper armor material as a shader
  template. Both scripts reuse the
  [Doom Projector Source 2 tools](../doom-projector/tools/README.md).
- [`vyper/modeldoc_tools/stage_vyper.py`](vyper/modeldoc_tools/stage_vyper.py)
  prepares the VMDL and hat DMX for ModelDoc. Pass the directory of the local
  build-specific reference export explicitly.

## Development

Run these PowerShell blocks from this module, in order in the same session.
Run each block together so a failed command stops that build before the next
step. Generating the original caps is the basic check and works independently
of a Deadlock installation.

```powershell
function Invoke-BuildStep($Command) {
    $ErrorActionPreference = 'Stop'
    & $Command @args
    if ($LASTEXITCODE -ne 0) { throw "$Command exited with code $LASTEXITCODE" }
}

. {
    Invoke-BuildStep uv run --python 3.12 prototype/build.py
    Invoke-BuildStep uv run --python 3.12 vyper/build_material.py
}
```

### Vyper test VPK

Use the matching Deadlock installation and Source 2 Viewer CLI 21.2. Set
`$viewer` to the CLI executable and `$stockVpk` to the installed game's
`game/citadel/pak01_dir.vpk`. Keep the numbered VPKs next to the directory VPK
so the tool can read resources stored in them. The model script checks the
model's SHA-256 before patching. A game update requires a fresh fit and a review
of the model and material layouts before changing the target.

```powershell
. {
    $buildRoot = Join-Path $PWD '.local/vyper/steam-build-27334807'
    $scratch = Join-Path $buildRoot ('pack-' + [guid]::NewGuid().ToString('N'))
    $stock = Join-Path $scratch 'stock'
    $overlay = Join-Path $scratch 'overlay'
    $materialContent = Join-Path $scratch 'material-content'
    $package = Join-Path $scratch 'tinfoil-hat-vyper-foil-finish.vpk'
    $model = 'models/heroes_staging/viper/viper.vmdl_c'
    $armor = 'models/heroes_staging/viper/materials/viper_armor.vmat_c'
    New-Item -ItemType Directory -Path $stock, $overlay -Force -ErrorAction Stop | Out-Null

    Invoke-BuildStep $viewer -i $stockVpk -f "$model,$armor" -o $stock --quiet
    Invoke-BuildStep $viewer -i $stockVpk -f $model -o (Join-Path $stock 'vyper-stock.glb') --gltf_export_format glb --gltf_textures_adapt
    Invoke-BuildStep uv run --python 3.12 vyper/fit.py (Join-Path $stock 'vyper-stock.glb') --no-preview
    Invoke-BuildStep uv run --python 3.12 vyper/build_material.py --output-root $materialContent
    Invoke-BuildStep uv run --python 3.14 vyper/compiled_model.py --stock-model (Join-Path $stock $model) --fit-glb .local/vyper/foil_single_vyper.glb --output (Join-Path $overlay $model)
    Invoke-BuildStep uv run --python 3.14 vyper/compiled_material.py --template (Join-Path $stock $armor) --source-material (Join-Path $materialContent 'materials/devkey_tinfoil_hat/foil.vmat') --output-root $overlay
    Invoke-BuildStep $viewer -i $overlay --vpk_create $package
    Invoke-BuildStep $viewer -i $package --vpk_verify
}
```

With Deadlock closed, use **Mods Library → Add mods → Add Local Mod** in DMM,
select the verified VPK, and enable its library entry. Check for other enabled
mods that replace the Vyper model. Start Deadlock and open Hero Sandbox for the
test. If the in-game console is already enabled, `map new_player_basics` opens
the local map and `selecthero hero_viper` selects Vyper after it loads. See the
[Deadlock console command reference](https://deadlock.wiki/Console).

After the test, close Deadlock and disable the entry. The library keeps the
local package available for another test.

### Vyper and Mo & Krill comparison

Use the same `$viewer` and `$stockVpk` from the Vyper example. `$package` is
the model-only Vyper foil finish VPK generated above. Each run creates a fresh
directory for the stock exports, compiled model, cards, and VPKs.

```powershell
. {
    $moRoot = Join-Path $PWD '.local/mo-krill/steam-build-27334807'
    $moRun = Join-Path $moRoot ('run-' + [guid]::NewGuid().ToString('N'))
    $moStock = Join-Path $moRun 'stock'
    $portraitStock = Join-Path $moRun 'portrait-stock'
    $moCards = Join-Path $moRun 'cards'
    $digger = 'models/heroes_staging/digger/digger.vmdl_c'
    $diggerGlb = Join-Path $moRun 'digger-stock.glb'
    $diggerOverlay = Join-Path $moRun "compiled-overlay/$digger"
    $filters = 'panorama/images/heroes/kali_card*_psd.vtex_c,panorama/images/heroes/digger_card*_psd.vtex_c,panorama/images/hero_badges/hero_image_mask_psd.vtex_c'
    $heroPackages = Join-Path $moRun 'packages'
    New-Item -ItemType Directory -Path $moStock, $portraitStock -Force -ErrorAction Stop | Out-Null

    Invoke-BuildStep $viewer -i $stockVpk -f $digger -o $moStock --quiet
    Invoke-BuildStep $viewer -i $stockVpk -f $digger -o $diggerGlb --gltf_export_format glb --gltf_textures_adapt
    Invoke-BuildStep uv run --python 3.12 mo_krill/fit.py $diggerGlb
    Invoke-BuildStep uv run --python 3.14 mo_krill/compiled_model.py --stock-model (Join-Path $moStock $digger) --mo-fit (Join-Path $moRoot 'foil_single_mo.glb') --krill-fit (Join-Path $moRoot 'foil_single_krill.glb') --output $diggerOverlay

    Invoke-BuildStep $viewer -i $stockVpk -f $filters -o $portraitStock --quiet
    Invoke-BuildStep $viewer -i $stockVpk -f $filters -o $portraitStock --vpk_decompile --quiet
    Invoke-BuildStep uv run --python 3.12 portraits/build_cards.py --hero vyper --stock-root $portraitStock --output (Join-Path $moCards 'vyper')
    Invoke-BuildStep uv run --python 3.12 portraits/build_cards.py --hero mo-krill --stock-root $portraitStock --output (Join-Path $moCards 'mo-krill')
    Invoke-BuildStep uv run --python 3.12 package_canary.py --viewer $viewer --vyper-vpk $package --mo-krill-model $diggerOverlay --stock-portraits $portraitStock --cards $moCards --output $heroPackages
}
```

In the local Sandbox, `selecthero hero_krill` selects Mo & Krill. The other
steps for testing and disabling a VPK are the same as for the Vyper test.

### Rem nightcap and three-hero comparison

Use the variables from both examples above. The decoder comes from
`meshoptimizer` 1.3.0 for Node.js. The patcher checks the stock model's SHA-256
and decodes the compressed geometry it needs to split the cap from the shirt.
Each run creates a fresh directory and reuses the successful Vyper and Mo &
Krill comparison inputs.

```powershell
. {
    $remRoot = Join-Path $PWD '.local/rem/steam-build-27334807'
    $remRun = Join-Path $remRoot ('run-' + [guid]::NewGuid().ToString('N'))
    $remModel = 'models/heroes_wip/familiar/familiar_wip.vmdl_c'
    $remStock = Join-Path $remRun 'stock'
    $remGlb = Join-Path $remRun 'rem-stock.glb'
    $remOverlay = Join-Path $remRun "compiled-overlay/$remModel"
    $remTools = Join-Path $remRoot 'tooling'
    $remPortraitStock = Join-Path $remRun 'portrait-stock'
    $remCards = Join-Path $remRun 'cards'
    $remFilters = "$filters,panorama/images/heroes/familiar_card*_psd.vtex_c"
    $remPackages = Join-Path $remRun 'packages'
    New-Item -ItemType Directory -Path $remStock, $remTools, $remPortraitStock, $remCards -Force -ErrorAction Stop | Out-Null
    Invoke-BuildStep npm.cmd install --prefix $remTools --ignore-scripts --no-audit --no-fund meshoptimizer@1.3.0
    $decoder = Join-Path $remTools 'node_modules/meshoptimizer/meshopt_decoder.mjs'

    Invoke-BuildStep $viewer -i $stockVpk -f $remModel -o $remStock --quiet
    Invoke-BuildStep $viewer -i $stockVpk -f $remModel -o $remGlb --gltf_export_format glb --gltf_textures_adapt --gltf_export_animations
    Invoke-BuildStep uv run --python 3.12 rem/fit.py $remGlb
    Invoke-BuildStep uv run --python 3.12 rem/fit.py $remGlb --motion
    Invoke-BuildStep uv run --python 3.14 rem/compiled_model.py --stock-model (Join-Path $remStock $remModel) --decoder $decoder --output $remOverlay

    Invoke-BuildStep $viewer -i $stockVpk -f $remFilters -o $remPortraitStock --quiet
    Invoke-BuildStep $viewer -i $stockVpk -f $remFilters -o $remPortraitStock --vpk_decompile --quiet
    Copy-Item -LiteralPath (Join-Path $moCards 'vyper'), (Join-Path $moCards 'mo-krill') -Destination $remCards -Recurse -ErrorAction Stop
    Invoke-BuildStep uv run --python 3.12 portraits/build_cards.py --hero rem --stock-root $remPortraitStock --output (Join-Path $remCards 'rem')
    Invoke-BuildStep uv run --python 3.12 package_canary.py --viewer $viewer --vyper-vpk $package --mo-krill-model $diggerOverlay --rem-model $remOverlay --stock-portraits $remPortraitStock --cards $remCards --output $remPackages
}
```

In the local Sandbox, `selecthero hero_familiar` selects Rem. For a front view,
set `citadel_hero_testing_dummy_target` to the hero ID before loading
`new_player_basics`. Mo & Krill use `18` and Rem uses `79`. The stationary
dummy near the gym can be viewed from `setpos 2050 -1115 65` and
`setang 6 0 0`. Restore the previous dummy ID after the test.

### Full roster build

Prepare Vyper's fitted GLB, Rem's folded model, and `$decoder` with the steps
above. This uses the installed roster from build `27334807` and the same
viewer, stock VPK, and Vyper foil finish `$package`.
The roster export includes material names for The Doorman, Abrams, and Billy
so their fitting scripts can identify the stock cap and horns.
Each run puts the stock exports, fits, overlays, cards, and packages under a
new roster directory. If a step fails, fix the cause and rerun the block.
Packaging checks `models.json` when present and requires a successful build
result for every selected hero.

```powershell
. {
    $roster = Join-Path $PWD ('.local/roster/steam-build-27334807/run-' + [guid]::NewGuid().ToString('N'))
    $inventory = Join-Path $roster 'inventory.json'
    $geometry = Join-Path $roster 'geometry'
    $fits = Join-Path $roster 'fits'
    $models = Join-Path $roster 'compiled'
    $cards = Join-Path $roster 'cards'
    $archives = Join-Path $roster 'packages'

    Invoke-BuildStep uv run --python 3.14 roster/stock.py --viewer $viewer --stock-vpk $stockVpk --output $roster
    Invoke-BuildStep uv run --python 3.14 roster/export_fit_inputs.py --viewer $viewer --stock-vpk $stockVpk --inventory $inventory --output $geometry
    Invoke-BuildStep uv run --python 3.12 roster/fit_caps.py --inventory $inventory --geometry $geometry --placements roster/cap_placements.json --output $fits
    Invoke-BuildStep uv run --python 3.12 doorman/fit.py (Join-Path $geometry 'hero_doorman.glb') --no-preview
    Invoke-BuildStep uv run --python 3.12 abrams/fit.py (Join-Path $geometry 'hero_atlas.glb') --no-preview
    Invoke-BuildStep uv run --python 3.12 billy/fit.py (Join-Path $geometry 'hero_punkgoat.glb') --no-preview
    Invoke-BuildStep uv run --python 3.12 rat_king/fit.py (Join-Path $geometry 'hero_ratking.glb') --no-preview
    Invoke-BuildStep uv run --python 3.12 mo_krill/fit.py (Join-Path $geometry 'hero_krill.glb') --no-preview --replace-mo-hat
    Invoke-BuildStep uv run --python 3.12 roster/seven_celeste.py
    Invoke-BuildStep uv run --python 3.14 roster/compile_models.py --inventory $inventory --stock (Join-Path $roster 'stock') --fits $fits --output $models --signature-fits .local --rem-model $remOverlay --meshopt-decoder $decoder
    Invoke-BuildStep uv run --python 3.14 roster/check_companions.py --inventory $inventory --models $models
    Invoke-BuildStep $viewer -i $models --recursive -e vmdl_c --test --test_gltf --threads 4
    Invoke-BuildStep uv run --python 3.12 roster/portraits.py --inventory-root $roster --output $cards
    Invoke-BuildStep uv run --python 3.12 roster/package.py --viewer $viewer --inventory-root $roster --models $models --vyper-vpk $package --output $archives
}
```

### Optional painted top-bar portraits

The full roster command above uses rendered caps by default. To use painted
foil, keep the stock export and compiled models from the same run. Supply
your own artwork in `.local/portrait-art/`. The paintings used for the local
review stay outside Git. Reproducing that exact appearance requires those
inputs.

Use one straight-alpha RGBA PNG per card, in a single directory. Match the
filenames under `$roster/stock/panorama/images/heroes/` and the pose and
framing of each stock portrait. For example, Mo & Krill use
`digger_card_psd.png`, `digger_card_critical_psd.png` and
`digger_card_gloat_psd.png`. Each painting includes both caps. The two
layers position them independently. The output keeps each original canvas
at 280 × 380 or 240 × 320 pixels.

Run the [placement tests](roster/painted_portraits.test.mjs) with Node.js
24.15.0. They use synthetic pixels and need no game files or FFmpeg.

```powershell
node --test roster/painted_portraits.test.mjs
```

For the build, put FFmpeg on `PATH` (tested with 8.1.1). Use new output
directories for each run. To build just Mo & Krill with three paintings,
append `--hero hero_krill` to both commands below.

```powershell
. {
    $paintedRun = Join-Path $roster ('painted-' + [guid]::NewGuid().ToString('N'))
    $paintedCards = Join-Path $paintedRun 'cards'
    $paintedPackages = Join-Path $paintedRun 'packages'
    Invoke-BuildStep node roster/painted_portraits.mjs --inventory-root $roster --art .local/portrait-art --output $paintedCards
    Invoke-BuildStep uv run --python 3.12 roster/package.py --viewer $viewer --inventory-root $roster --models $models --vyper-vpk $package --cards $paintedCards --output $paintedPackages
}
```

Edit the matching hero and state in `portrait_fits.json` when a painting
needs adjustment. Coordinates are in native pixels from the top left.
Layers run in order. Each `fit` gives width, height and the x and y offsets
of the scaled painting. The optional `x` range ends before its right edge.
`top` and `cut` follow the crown and brim, `shiftY` moves the artwork
vertically, and `transition` sets the feather radius. Each can be a number
or a line through increasing `[x, value]` points. `edge` fades the sides.

Use `replace` to remove an existing hat, `over` to keep the background,
`clear` to erase a patch, `stock` to restore the original foreground and
`matte` to clear faint pixels up to `alphaMin`. The `locks` rectangles
exclude protected features from every layer. The right and bottom edges
are exclusive. A card that only erases the original hat fails the build.
Check the result under the HUD mask as well as at native size. The feature
check covers only the marked regions.

### Optional ModelDoc source stage

Use the variables from the VPK example and export a ModelDoc source tree from
the same installed build. The stage command also uses the fit and material
generated above.

```powershell
. {
    $modelDocRun = Join-Path $buildRoot ('modeldoc-' + [guid]::NewGuid().ToString('N'))
    $modelDoc = Join-Path $modelDocRun 'modeldoc'
    New-Item -ItemType Directory -Force -Path $modelDoc -ErrorAction Stop | Out-Null
    Invoke-BuildStep $viewer -i $stockVpk -f $model -o $modelDoc --vpk_decompile
    Invoke-BuildStep $viewer -i $stockVpk -f 'models/heroes_staging/viper/viper.vnmskel_c' -o $modelDoc --vpk_decompile
    Invoke-BuildStep python -B vyper/modeldoc_tools/stage_vyper.py hat-modeldoc-stage --build-root $modelDocRun --fit-glb .local/vyper/foil_single_vyper.glb --material-content $materialContent --include-stock
}
```

The VMDL keeps the stock `viper.vnmskel` and AnimGraph 2 paths.
Resolve them from the matching local
build when configuring the compiler. See the [Source 2 Viewer CLI guide](https://s2v.app/ValveResourceFormat/guides/command-line.html)
and [hero model compile guide](https://wiki.divineskins.gg/en/docs/deadlock/models/hero-swap-compile).

## Dependencies

Python 3.12 and `uv` run the asset scripts. The comparison and fit renders use
OpenGL 3.3. The test VPK path uses Python 3.14 for Zstandard decoding and
builds from the installed resources without launching ModelDoc. Compiling the
optional ModelDoc stage requires a compatible Source 2 toolchain.

## Constraints

Keep generated files, previews using the game's model, exported Valve assets,
compiler inputs tied to the installed game, and candidate VPKs under `.local/`.
Check cap fit, skinned poses, LOD coverage, cards, and VPK contents offline.
Group finished heroes into one practice session to check engine lighting,
movement, aiming, and appearance at play distance. Remove temporary test
entries from DMM after the session and keep their reviewed VPKs in `.local/`.
A release also needs a verified build number, install and removal instructions,
and reviewed in-game screenshots.
