<!-- SPDX-License-Identifier: MPL-2.0 -->

# Development

## Repository layout

- `modules/<name>/` contains one module and its `README.md`.
- [adrs/](adrs/) holds architecture decisions for the repository and its modules.
- [AGENTS.md](AGENTS.md) provides repository-wide instructions for coding agents.
- [CONTRIBUTING.md](CONTRIBUTING.md) describes the contribution and review workflow.

Choose languages and tools to suit the modules. Add shared tooling when a concrete cross-module need arises. Record shared commands in this guide and module-specific commands in the module README.

## Evaluation inputs

Keep a mod's source, build and test tools, and public examples together in
its module from the first prototype. Document the inputs required to run a
basic check from a clean checkout. Keep each module's generated outputs in
an ignored output directory and local working files under `.local/`.

For repeatable comparisons with externally supplied data, accept an explicit
dataset path. Keep the ordinary example run independent of that path. Record
the tested revision and detailed results alongside the private inputs.
Publish only reviewed examples and summaries. See the
[repository boundary decision](adrs/0002-separate-private-evaluation-data.md).

## Add a module

1. Choose a short, lowercase, hyphen-separated name and create `modules/<name>/`.
2. Add `modules/<name>/README.md` using the headings below. This is the canonical documentation for the module, including its constraints. Keep the sole `AGENTS.md` at the repository root.
3. Add the implementation. Document its public entry points and dependencies on other modules. Link to each dependency's README when it explains the contract you rely on.
4. Update the root README's module list and any shared configuration affected by the module. Run the module's checks and the checks for any affected dependents.
5. Record any lasting architectural decision in [adrs/](adrs/) and link it from the module README.

## GitHub releases

Release each mod independently. Use `<module>-v<version>` for the tag and
the mod's display name and version for the title. Mark betas as prereleases.
Link the mod's own release page from both the [catalog](README.md#modules)
and its README. A repository-wide “Latest” link can lead to a different mod.

### Write for players

Start with a direct link to the ZIP for Deadlock Mod Manager (DMM).
Give the most important reason to install or update in the next sentence.
Choose the rest according to what players need to decide.

| Release | Lead with | Example |
| --- | --- | --- |
| First release | What the mod does, where to find it and the first action to take | [Doom Projector](https://github.com/NPJigaK/deadlock-mods/releases/tag/doom-projector-v1.0.0) |
| Update | What changed since the previous version of this mod, who is affected and any action required | [Tinfoil Hats for Everyone](https://github.com/NPJigaK/deadlock-mods/releases/tag/tinfoil-hat-v1.1.0) |
| Beta | Setup cost, requirements, limits and a workaround or feedback link | [Build Translator](https://github.com/NPJigaK/deadlock-mods/releases/tag/build-translator-v0.2.0-beta) |

Group related changes. Give each player-visible effect one short bullet.
For a fix, describe the symptom and when it occurred. Call out removals,
incompatible mods and changes to saved data before the install steps.
Skip empty sections, internal refactors and unrelated commits.

Distinguish the game build used for packaging from versions tested in game.
Keep the first useful action in the notes and link to the tagged guide for
full controls, troubleshooting and credits. Keep the ZIP's SHA-256 in a
collapsed section. Check the [package contents](AGENTS.md#sensitive-information-in-commits-and-uploads)
before upload, then verify the public links, filename, size and digest.

Examples from other projects include [SMAPI's game requirements](https://github.com/Pathoschild/SMAPI/releases/tag/4.1.0),
[BepInEx's upgrade advice](https://github.com/BepInEx/BepInEx/releases/tag/v6.0.0-pre.2)
and [Tauri's regression notes](https://github.com/tauri-apps/tauri/releases/tag/tauri-v2.3.1).
See [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) for change categories.

## Module README example

Copy the example into `modules/<name>/README.md` and replace the example details with the module's actual paths, commands, and constraints.

```markdown
<!-- SPDX-License-Identifier: MPL-2.0 -->

# Report export

## Purpose

Turns completed reports into downloadable files.

## Entry points

`export` accepts a completed report and returns a file with its media type.

## Development

Use the empty-report and multi-page fixtures to check the export format. Add the setup and check commands here.

## Dependencies

The `reports` module supplies the completed report and its stable ID.

## Constraints

Each output file includes the source report ID so support can trace it back to the original report.
```
