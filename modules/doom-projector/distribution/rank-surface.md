# Projecting Doom on the stock Hideout map

The Hideout rank board uses `info_offscreen_panorama_texture` to supply a 1024 × 1024 Panorama render target to the model's material. The board, frames, and ticker in client 6864 leave room for the projection at `x=752…911, y=96…215`, a 160 × 120 texture region.

The build takes the installed rank-board model and layout and adds one quad at the screening room's projector screen. The quad has its own unlit material so that room lighting leaves the projection visible. The original vertex and index buffers remain byte-identical. The quad uses rank-board local coordinates, and the model and mesh bounds extend to include it. The package uses the stock Hideout map.

Build a four-color test surface from `modules/doom-projector` in PowerShell. Set `$deadlockInstall` to the Deadlock installation path.

```powershell
$deadlockInstall = 'C:/Program Files (x86)/Steam/steamapps/common/Deadlock'
python -B distribution/rank_surface.py --game-root $deadlockInstall `
  --output-dir out/dmm-rank-canary
```

In the screening room, check for red in the top left, green in the top right, blue in the bottom left, and yellow in the bottom right. Check that the original rank board remains legible. The build check rereads the two-resource VPK and verifies that the mesh retains the original compiled geometry and adds four vertices and six indices.

The distribution build was tested with DMM 2.3.0 on the stock Hideout in Deadlock 6864 and 6865. The projector remains visible from the screening room while the rank board is outside the camera view. Pressing F8 starts E1M1 at 160 × 100. Movement and turning change the scene, and firing spends ammo. [Controls](../README.md#install-and-play)

`rank_surface.build_resources(game_root, scripts=..., surface=...)` supports `canary` for the four-color test, `embedded` for the DMM build, and `html` for the browser prototype. The resources are generated from the installed Deadlock model and layout.

`package_dmm.py` defaults to the unlit projection material. For comparison, `--playback-material stock` uses the rank-board material. The unlit variant uses the game's opaque Panorama material as a template for `materials/doom_projector/screen.vmat_c`, which samples `inWorldRankTexture` as its color texture. The dedicated material applies only to the quad and retains the board's original draw and material references.
