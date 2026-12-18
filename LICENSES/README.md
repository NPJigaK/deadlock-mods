# License scope and release notices

The [repository terms](../LICENSE.md) reserve rights for project-owned material
outside existing grants. A file or component keeps the permissions and
obligations of its applicable license.

## Source and assets

| Area | Existing grant or provenance |
| --- | --- |
| Repository template | Template-derived files with MPL notices, including the root README, agent guidance, contribution guide, and review skill, remain under [MPL-2.0](MPL-2.0.txt). |
| Doom Projector engine | The pinned [DoomGeneric source](https://github.com/ozkl/doomgeneric/tree/e257a09527062bfb986b6e5e0780839b6cbd5b71) is shipped with its [GPL v2 text](../modules/doom-projector/distribution/licenses/doomgeneric-GPL-2.txt). The linked [port](../modules/doom-projector/embedded/port.c) and [sound code](../modules/doom-projector/embedded/sound.c) carry `GPL-2.0-or-later` notices. [Runtime notices](../modules/doom-projector/embedded/licenses) cover the WASI SDK, compiler runtime, and Binaryen components. |
| Doom Projector content | Freedoom carries its [BSD-3-Clause terms](../modules/doom-projector/distribution/licenses/FREEDOOM-COPYING.txt) and [music credits](../modules/doom-projector/distribution/licenses/FREEDOOM-MUSIC-CREDITS.txt). The DMXOPL3 instrument bank has its own [MIT notice and attribution](../modules/doom-projector/distribution/DMXOPL3-CREDITS.txt). |
| Doom Projector build tools | The project owner confirmed ownership and permission to publish the six [Source 2 helpers](../modules/doom-projector/tools/README.md). The project terms apply to their original code, subject to any existing license grants. |
| Build Translator | Marked files retain [MPL-2.0](MPL-2.0.txt). The [evaluation manifest](../modules/build-translator/evaluation/webgpu/models.json) identifies external models. Their weights, extracted localization tables and generated test packages are outside the source tree. Check the model author's terms before obtaining or redistributing a model. |
| Deadlock materials | The screenshots illustrate the mod in the Hideout. Valve retains its rights in the game content. See the [Steam Subscriber Agreement, section 2.D](https://store.steampowered.com/subscriber_agreement/#2). Check Valve's terms and any game-specific conditions separately before distributing game resources. |

## Doom Projector distribution

The [Doom Projector package](https://gamebanana.com/dl/1902400) contains
`doom_projector/source/engine-source.tar.gz`, the engine license, the Freedoom
license and contributor and music credits, the DMXOPL3 notice, and the runtime
notices. The VPK also includes stock-derived Hideout HUD, layout, and model
resources. Their inclusion in the current download establishes their presence,
while redistribution permission depends on Valve's applicable terms.

The license, contributor credits and music credits under
[`distribution/licenses/`](../modules/doom-projector/distribution/licenses)
match the files in the [Freedoom 0.13.0 release](https://github.com/freedoom/freedoom/releases/tag/v0.13.0).
The [download script](../modules/doom-projector/embedded/fetch_freedoom.py)
pins the archive checksum.

The [GameBanana listing](https://gamebanana.com/mods/745004) describes the
project's permissions for its own material. The licenses included with
DoomGeneric, Freedoom, DMXOPL3 and other third-party components continue to
govern reuse and redistribution of those components.

## Build Translator release checks

The [beta builder](../modules/build-translator/distribution/build.py)
ships a VPK, a guide, readable source under `build_translator/source/`,
the MPL-2.0 text and `build_translator/licenses/runtime.txt`. Keep the
license notices for each component. The [runtime stage](../modules/build-translator/distribution/runtime/stage.mjs)
also serves `licenses.txt` with notices for wllama and wllama-compat 4.0.0,
llama.cpp and hash-wasm 4.12.0. It records the adapter and GPU changes.

The player downloads the [Tencent Hy-MT3 1.8B GGUF model](https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF)
from the pinned upstream location. Neither the ZIP nor the engine site
redistributes the weights. The VPK contains layouts derived from the
installed game. Valve retains its rights in game material. Review the
applicable distribution terms before posting a package. Third-party
notices do not grant rights to Valve assets.

### Earlier CPU prototypes

The early Lite prototype used [Mozilla model data](https://github.com/mozilla/translations)
and [fzstd](https://github.com/101arrowz/fzstd/tree/v0.1.1), under MPL-2.0
and MIT respectively. Preserve the source references and MIT notice if
reusing that generator. For a Download build using Bergamot, verify the
source revision for the WASM binary as well as the loader, and include
the model and runtime notices.
