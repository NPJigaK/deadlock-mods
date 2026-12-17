# Package the Build Translator editions separately

**Scope** `modules/build-translator/`

**Superseded by [ADR 0007](0007-distribute-build-translator-as-one-mod.md).**
The current plan distributes a single GameBanana mod.

## Context

Players can choose a bundled model or download a model on first use. Both editions
translate the same author-written item notes in the shop. Input text and inference
stay on the player's PC.

## Decision

Build two independently installable VPKs in one module. Install one edition at a
time. Use a separate namespace for each edition's settings and cached translations.
Pin the model in each build. Reuse downloaded assets across updates when their
identity is unchanged.

## Consequences

Both packages can use the same tooltip integration and acceptance examples.
The download edition must keep enough local data to translate a new note after a
full game restart while its distribution origin is unavailable.
