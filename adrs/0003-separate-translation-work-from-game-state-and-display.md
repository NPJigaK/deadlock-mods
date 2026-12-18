# Separate translation work from game state and display

**Scope** `modules/build-translator/`

[ADR 0007](0007-distribute-build-translator-as-one-mod.md) replaces the edition split.
[ADR 0008](0008-bound-build-translator-beta-work-and-storage.md) supersedes the
single-action storage cleanup goal for the beta. The five responsibilities remain.

## Context

A player can scroll past several builds, settle on one item and enter a
match before a single request finishes. A cached translation can be useful
with no model in memory. In the Hideout experiment the model sometimes took
seconds to load, and changing which note was visible did not make an old
request safe to display. See the [measured limits](../modules/build-translator/README.md#paired-menu-comparison).

The [two editions](0001-package-build-translator-editions-separately.md)
share this problem. The decisions below apply to both where the capability
exists. The measurements describe the prototype only.

## Decision

Give five responsibilities separate owners. These are logical boundaries.
They require neither five threads nor five services.

| Owner | Decides | Boundary |
| --- | --- | --- |
| Game State Monitor | Which game state has been confirmed, whether the shop is open and which operations are allowed | Publish a common state to every consumer. A visible shop alone cannot authorize model work. |
| Translation Queue | Which eligible request should run next, who is waiting for it and when to interrupt it | Coalesce identical inputs. Recheck eligibility before dispatch. |
| Translation Cache | Which completed units are reusable, what to keep in memory and when to evict stored translations | A hit bypasses inference even while the model is absent or busy. |
| UI Update Queue | Which result, indicator or control belongs in the current panel and when to draw it | Recheck the binding at display time. Keep scrolling and game input responsive. |
| Model Manager | Which verified model can run, when to acquire, load, release, replace or recover it | Own model files and GPU resources. Never let a late load override a stop. |

**Match acceptance takes precedence at every stage.** Otherwise avoid
repeating expensive work. An action may change the desired display without
invalidating the computed translation. Conversely, clearing saved translations
must invalidate pending writes even if the same field is still visible.
[Runtime rules](../modules/build-translator/RUNTIME.md) specify the transitions.

## Consequences

| Decision retained | Reason and tradeoff |
| --- | --- |
| Bound prefetch to the open build, the current hero's active build and one deliberately visited favorite. | Scanning saved favorites or rotating through matchmaking candidates spends GPU time on guesses and grows the backlog. Some unseen builds will open untranslated. |
| Start with one inference at a time and try safe interruption. | A second inference lane could improve hover latency but competes for resources. Finish the current unit first if interruption is unsafe. |
| Commit complete units of meaning in long text. | Waiting for the entire overview delayed reading. Raw model tokens can expose an instruction before its negation. Keep coupled clauses together, falling back to the whole field. |
| Decide separately when to show saved text, prepare the model and show the switch. | Cached text can appear during startup. An early switch implies that setup has finished. A working model during an update or a deliberate match pause still supports the switch. |
| Verify a replacement from disk and run it before deleting the old model in the same session. | Deleting first risks losing offline translation. Keeping both until a second launch wastes disk space. Test restart behavior before release. |
| Aim for one removal action in Deadlock Mod Manager. | An extra in-game cleanup step is easy to miss. Browser storage outlives a VPK, so the current test cleanup cannot establish this property. |

The [player specification](../modules/build-translator/SPECIFICATION.md)
defines what to show. The [evaluation plan](../modules/build-translator/evaluation/README.md)
tracks which choices still need evidence, the fallback for each failure
and the alternatives reserved for comparison.
