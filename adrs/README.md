<!-- SPDX-License-Identifier: MPL-2.0 -->

# Architecture decision records

Record choices here when future changes depend on understanding their tradeoffs. This directory holds both repository-wide and module decisions.

1. Use the next four-digit number across this directory and a short, lowercase, hyphenated title, such as `0001-keep-audit-events-append-only.md`.
2. Put `repo-wide` or the affected `modules/<name>/` path under **Scope** immediately below the title. Describe the problem, the choice, and its consequences. Include alternatives when they motivated the choice.
3. Link a module decision from its module README. If a later decision replaces it, link the two records and mark the earlier one as superseded.

```markdown
<!-- SPDX-License-Identifier: MPL-2.0 -->

# Keep audit events append-only

**Scope** `modules/audit/`

## Context

Support needs to reconstruct the order of account changes, including corrections.

## Decision

Store each correction as a new event that references the original event ID.

## Consequences

Event storage grows over time. Readers that need current state must apply the events in order.
```
