<!-- SPDX-License-Identifier: MPL-2.0 -->

# Review points

Use the questions relevant to the change. A finding should connect a condition in the reviewed diff to an observable consequence.

- **Behavior.** Trace affected entry points and boundary inputs. Can a supported request produce the wrong result, lose data, or fail unexpectedly?
- **Compatibility.** When interfaces, defaults, or stored formats change, check existing callers and data. Can an upgrade break a consumer, reject existing data, or change behavior a caller relies on?
- **Failure and retry.** When the change adds side effects or shared state, trace errors, retries, and overlapping operations that the feature supports. Can a partial operation leave stale state, duplicate work, or make recovery fail?
- **Module boundaries.** When a shared module changes, inspect the affected consumers. Can the change alter a consumer's behavior or break its documented setup?
- **Checks.** Inspect whether the relevant checks exercise the changed path and assert the contract it must preserve. Flag a coverage gap when a plausible, material regression could pass the existing checks.
