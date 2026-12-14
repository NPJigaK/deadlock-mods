<!-- SPDX-License-Identifier: MPL-2.0 -->

# Deadlock Mods

Independent, community-made mods for Valve's Deadlock. Each mod has its own
build instructions and release status.

## Play Doom Projector

[Download Doom Projector on GameBanana](https://gamebanana.com/mods/745004)
and [install the ZIP with Deadlock Mod Manager (DMM)](modules/doom-projector/README.md#install-and-play).
In the Hideout, walk past the piano to the screening room. Press **F8**
when the title appears on the projector.

[See the projector in the Hideout](modules/doom-projector/distribution/screenshots/01-screening-room.png)
or [check the controls](modules/doom-projector/README.md#controls).

## Tinfoil Hats for Everyone

[Download Tinfoil Hats for Everyone on GameBanana](https://gamebanana.com/mods/756828)
and [choose your heroes in Deadlock Mod Manager](modules/tinfoil-hat/README.md#choose-your-heroes).
One ZIP covers all 44 heroes, with matching top-bar portraits and tiny hats
for companions, including Baba's pigeon.

## Modules

| Mod | What it does | Development | Availability |
| --- | --- | --- | --- |
| [Doom Projector](modules/doom-projector/README.md) | Play Freedoom Phase 1 in the Hideout, with sound and music. | [Build from source](modules/doom-projector/README.md#build-from-source) | [Released on GameBanana](https://gamebanana.com/mods/745004) |
| [Build Translator](modules/build-translator/README.md) | Translate English item notes from public builds into Japanese on your PC. | [Try the WebGPU experiment](modules/build-translator/evaluation/webgpu/README.md#run) | Prototype · no download |
| [Tinfoil Hats for Everyone](modules/tinfoil-hat/README.md) | Give your favorite heroes fitted foil hats and matching top-bar portraits. | [Build from source](modules/tinfoil-hat/README.md#development) | [Released on GameBanana](https://gamebanana.com/mods/756828) |

## Develop a mod

Start in the module directory. Each README lists its own prerequisites.
The Doom Projector build reads resources from your installed game.
You can run the [Build Translator tests](modules/build-translator/README.md#development)
without launching Deadlock or downloading a model.

## Repository guides

| What you need | Guide |
| --- | --- |
| Orient a coding agent | [AGENTS.md](AGENTS.md) |
| Make a change and verify it locally | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Add or work on a module | [DEVELOPMENT.md](DEVELOPMENT.md) |
| Record or revisit a design decision | [Architecture decision records](adrs/README.md) |
| Review a working-tree diff or pull request | [Diff review skill](.agents/skills/diff-review/SKILL.md) |

## Licenses

Read the [repository terms](LICENSE.md) and [component licenses](LICENSES/README.md)
before reusing material. Original project work outside existing grants has
limited permission for upstream contributions. The [MPL 2.0](LICENSES/MPL-2.0.txt)
covers this README, other files derived from the [monorepo
template](https://github.com/NPJigaK/ai-friendly-monorepo-template), and files
already under that license. [Doom Projector credits](modules/doom-projector/README.md#credits-and-licenses)
identify the engine, game content, music and runtime licenses.

Deadlock belongs to Valve. This project is independent of Valve.
