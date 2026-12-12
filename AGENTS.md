<!-- SPDX-License-Identifier: MPL-2.0 -->

# Repository guidance for coding agents

- Read [DEVELOPMENT.md](DEVELOPMENT.md) for the repository layout and module
  conventions. Read the affected module's `README.md` for its commands and
  editing constraints.
- Follow [CONTRIBUTING.md](CONTRIBUTING.md) when making or verifying a change.
  Use the module's documented tools and check related modules when the change
  spans a shared interface.
- Consult [adrs/](adrs/README.md) for decisions that constrain the work. Follow
  its format when recording a new long-lived decision.
- For a review, follow the [diff review skill](.agents/skills/diff-review/SKILL.md).
  It covers local changes and pull requests.

## Working across repositories

- Prepare every commit here for eventual publication, including work in
  progress. Keep all mod code, tools, design decisions, and reproducible
  checks here. A fresh clone must work with documented public prerequisites.
- Read the module's current status before implementing a target behavior.
  Distinguish observed game results, design targets, and open experiments
  when updating that status. Write repository documentation in English.
- Follow the [evidence boundary](adrs/0002-separate-private-evaluation-data.md).
  Use authored examples for routine tests. Keep collected player text, private
  evaluations and references to private resources out of this history.
  When an evaluation needs a separate evidence checkout, read its guidance
  first and give the tool an explicit input path. Never copy its tree here.

## Sensitive information in commits and uploads

- Keep API keys and access tokens, passwords, private keys, cookies and session
  data, personal data, local user paths, non-public URLs, and temporary tunnel
  URLs out of Git, uploads, and repository discussions. Exclude logs, dumps,
  and any generated assets, binaries, or archives carrying this information.
- Never force-add ignored artifacts. Inspect generated files and unpack any
  build or release package before sharing it. Verify that embedded endpoints are
  the ones intended for that distribution, including endpoints in generated
  scripts and VPKs.
- Before committing or uploading, review staged diffs, filenames, commit
  messages, attachments, and release packages as applicable. If you find
  sensitive information, stop and report its location without repeating the
  value. If it has already been exposed, report the incident and revoke or
  rotate affected credentials. Rewrite history only with explicit authorization.
