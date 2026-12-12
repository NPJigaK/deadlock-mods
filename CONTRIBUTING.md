<!-- SPDX-License-Identifier: MPL-2.0 -->

# Contributing

## Make a change

Read the affected module's README and inspect the current working tree. Keep
the change focused on its intended behavior and preserve unrelated work. When
a command, interface, or setup step changes, update the document that owns it.
Use an [architecture decision record](adrs/README.md) when the reasons for a
long-lived choice will matter to future maintainers.

## Verify locally

1. Read the resulting diff. Check the intended behavior, affected callers, and
   any assumptions about inputs or dependencies.
2. Run the relevant checks from the module README. Check affected dependents
   when changing a shared interface. For documentation changes, check links
   and follow any changed procedure where practical.
3. Record what changed, what you checked, and any material check you could not
   run. Give the reason and resulting uncertainty for a skipped check.

Use the same verification record when you open a pull request. For a dedicated
review, use the [diff review skill](.agents/skills/diff-review/SKILL.md) against
the intended comparison. Follow the [sensitive information rules](AGENTS.md#sensitive-information-in-commits-and-uploads)
before committing or uploading artifacts.

## Submit a change

Open a pull request against [NPJigaK/deadlock-mods](https://github.com/NPJigaK/deadlock-mods)
and follow the [repository rights and contribution terms](LICENSE.md). Contribute
only material you have permission to submit. Preserve the applicable license
and notices for material offered under an existing license.

For contributions to project-owned material covered by the rights reservation,
include the following acknowledgment in the pull request before it is merged.

> I have the right to submit this contribution. I grant the maintainers of
> NPJigaK/deadlock-mods a nonexclusive, worldwide, royalty-free license to use,
> copy, modify, and distribute this contribution as part of the official project.
