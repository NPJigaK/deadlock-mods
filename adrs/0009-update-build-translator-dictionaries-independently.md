<!-- SPDX-License-Identifier: MPL-2.0 -->

# Update Build Translator dictionaries independently

**Scope** `modules/build-translator/`

Extends [ADR 0008](0008-bound-build-translator-beta-work-and-storage.md).

## Context

Players can identify a misspelled item or a slang phrase that changes buying
advice. Requiring a new install for each accepted correction slows adoption.
An offline game must still translate, and a new rule must never interrupt a
player reading the current build.

## Decision

Keep one small, hand-edited [revisioned JSON file](../modules/build-translator/distribution/dictionary-v1.json)
on the public main branch. Review names, English terms and contextual slang
together. A merge to main publishes the entire document. Use a higher
revision for a correction or rollback. Do not fetch pull request heads.

The browser trusts the repository maintainers and HTTPS delivery from one
fixed GitHub raw URL. There is no independent publisher signature. Accept
only bounded, validated literal data. No patterns, executable updates,
resource keys or request destinations come from the document. Run the
check under a revocable idle grant in the Hideout. An offline start uses
the saved copy with the packaged dictionary as fallback. The game must
resolve every alias against its own stock index before a new copy can
replace the last accepted one. Do not send build text or identifiers.

## Consequences

The main branch is a publishing boundary. Review examples and the meaning
of each phrase before merging. Write access to main can affect translations.
A rejected snapshot leaves the last working rules in place. A name absent
from an older stock index can prevent the entire update on that version.
New game identities, schema changes, executable logic and a new runtime
still require a VPK release. Keep the model and compatible disk translations.
See [the contribution and recovery guide](../modules/build-translator/distribution/DICTIONARY.md).
