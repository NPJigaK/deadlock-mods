---
name: diff-review
description: Review a working tree, staged changes, commit, revision range, or pull request for material regressions using the diff and relevant checks.
license: MPL-2.0
---

<!-- SPDX-License-Identifier: MPL-2.0 -->

# Diff review

Read the root [AGENTS.md](../../../AGENTS.md) first. Use [CONTRIBUTING.md](../../../CONTRIBUTING.md) for change rules, [DEVELOPMENT.md](../../../DEVELOPMENT.md) to locate modules and check commands, and `modules/<name>/README.md` for the affected module's contract and checks.

## Select the comparison

Use the scope the user requested. When the request leaves it open, review the current working tree and state that assumption. Run `git status --short` to orient yourself, then select one comparison for the review.

| Scope | Evidence |
| --- | --- |
| Working tree | Use `git diff HEAD` for tracked local changes. For an explicitly unstaged review, use `git diff`. Find relevant untracked files with `git ls-files --others --exclude-standard` and read their contents directly. Before the first commit, inspect the staged and unstaged changes together with the relevant untracked files to establish the final working-tree contents. |
| Index | Use `git diff --cached` and read file context from the index. |
| Commit | Resolve the commit and compare it with its parent. For a merge commit, identify the parent used for the comparison. For a root commit, compare against an empty tree. |
| Revision range | Resolve both endpoints. Use `git diff <base> <head>` for the difference between the endpoints or `git diff <base>...<head>` for the branch changes since the merge base. |
| Pull request | Use the PR's base and head revisions and its published comparison. Reuse local evidence when its comparison matches and its check results apply to the reviewed snapshot. |

Record the scope and applicable revision IDs. Read surrounding code, tests, and callers from the selected snapshot so unrelated edits stay out of the review.

## Check and report

Use the [review points](references/review-points.md) that apply to the diff. Look for concrete failures introduced or exposed by the change, and run the smallest relevant documented checks against the reviewed snapshot when feasible.

Report material findings in impact order. Give each finding an ID, severity, file and line, the condition that triggers it, and the consequence. Include the evidence and any assumption that affects the conclusion. If no material findings are supported, say so and include any remaining verification gaps.

List checks actually run and their outcomes. Identify the source and revision for any reused results. If an applicable check has no result for the reviewed snapshot, mark it unverified and give the reason. Return the review in the current conversation unless the user asks for another destination or action.
