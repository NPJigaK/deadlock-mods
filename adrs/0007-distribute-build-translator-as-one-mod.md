# Distribute Build Translator as one GameBanana mod

**Scope** `modules/build-translator/`

Supersedes [ADR 0001](0001-package-build-translator-editions-separately.md).

## Context

The original plan offered two editions. The embedded browser trials
demonstrated local inference with a verified model acquired on first use.
The player wants one installation through GameBanana. Selecting a model,
an edition or a separate installer would add unnecessary steps.

## Decision

Publish one listing under **Build Translator**, with one installable VPK
per release. Players can install the same package manually or through
Deadlock Mod Manager. Do not offer Lite or Download variants.

Allow automatic first-use setup of the versioned runtime and pinned
binary model. Disclose the network and storage requirements on the
listing before installation. Keep inference and build text on the
player's PC. Once setup completes, a restart with the host unavailable
must still support a previously unseen note.

## Consequences

- Keep one stable settings and storage namespace owned by Build
  Translator. Separate cache entries by effective input, language,
  model and other output-affecting settings. Never clear another mod's
  data. A routine VPK update must reuse unchanged verified model files.
- Preserve the [five runtime responsibilities](0003-separate-translation-work-from-game-state-and-display.md)
  and the [implementation and evidence boundary](0002-separate-private-evaluation-data.md).
- Keep legacy edition names in historical experiments and their tests
  where needed for reproduction. Exclude those paths from the release.
- The [packaging guide](../modules/build-translator/distribution/PACKAGE.md)
  describes the local build. This decision does not select a final model,
  authorize deployment or establish automatic cleanup on uninstall.
