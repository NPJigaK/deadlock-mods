<!-- SPDX-License-Identifier: MPL-2.0 -->

# Bound Build Translator beta work and storage

**Scope** `modules/build-translator/`

Extends [ADR 0007](0007-distribute-build-translator-as-one-mod.md).

## Context

Players want to read a build before a match and keep playing during setup.
A partial instruction may hide an exception. A new preview can briefly show
the previous selection. The embedded browser owns data outside the VPK and
can outlive the mod. DMM has no verified uninstall callback that can safely
remove only this browser data while the game is closed.

## Decision

- Pin Tencent Hy-MT3 1.8B Q8_0 for this beta. Retrieve the binary from the
  pinned upstream revision on first use and verify it. Ship one VPK and
  keep the engine on a versioned HTTPS path. A new engine may reuse a
  verified model. Keep compatible earlier engine paths available.
- Translate complete fields and allow up to 512 output tokens for longer
  text within the context budget. Preserve the original on incomplete
  output, detected contradictions or conflicting identities. When the
  preview cannot be bound safely, invite another selection.
- Prioritize the hovered note. Restrict new work to confirmed safe states,
  release the model on match entry, and keep validated results readable.
  Four seconds is a responsiveness goal. Gameplay has priority.
- Request a 30-day inactivity expiry for the dedicated model bucket on
  each open or renewal. The browser controls physical reclamation.
  Disclose the transfer size and storage lifetime before installation.

## Consequences

Removing the VPK stops the mod. Expiry also applies after long breaks and
can require another online setup. Settings, the service worker, engine cache
and saved translations can remain. No extra uninstaller, background service
or shared-profile cleanup is required. A future DMM integration must isolate
mod-owned data and preserve it across upgrades.

Saved results are scoped to the effective input, model, language and
translation policy. Bump that policy when acceptance changes. Test official
names against ordinary prose and evaluate translation quality separately
from speed. Keep progressive display, expanded terminology and automatic
cache maintenance on the [follow-up list](https://github.com/NPJigaK/deadlock-mods/issues/17).
