<!-- SPDX-License-Identifier: MPL-2.0 -->

# Deadlock Mods

This repository hosts mods for Valve's Deadlock. Each module documents its own
installation, build, and verification steps.

## Modules

| Mod | What it does | Build | Download |
| --- | --- | --- | --- |
| [Doom Projector](modules/doom-projector/README.md) | Play Freedoom Phase 1 on the projector in Deadlock's Hideout. | [Build the DMM package](modules/doom-projector/tools/README.md#build-the-dmm-package) | [GameBanana](https://gamebanana.com/mods/745004) |
| [Build Translator](modules/build-translator/README.md) | Read translated public build notes in the shop using on-device inference. | [Design and prototype status](modules/build-translator/README.md#current-status) | In development |

The Doom Projector README includes installation instructions for Deadlock Mod
Manager (DMM).

## Repository guides

| What you need | Guide |
| --- | --- |
| Orient a coding agent | [AGENTS.md](AGENTS.md) |
| Make a change and verify it locally | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Add or work on a module | [DEVELOPMENT.md](DEVELOPMENT.md) |
| Record or revisit a design decision | [Architecture decision records](adrs/README.md) |
| Review a working-tree diff or pull request | [Diff review skill](.agents/skills/diff-review/SKILL.md) |

## Licenses

This README and the repository files derived from the [AI-Friendly Monorepo
Template](https://github.com/NPJigaK/ai-friendly-monorepo-template) are licensed
under the [Mozilla Public License 2.0](LICENSE). For the licenses and
attribution notices of the mod's components, see [Doom Projector credits and
licenses](modules/doom-projector/README.md#credits-and-licenses).
