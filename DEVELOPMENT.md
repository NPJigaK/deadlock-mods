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
