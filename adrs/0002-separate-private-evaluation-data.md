# Keep mod development independent of private evaluation data

**Scope** `repo-wide`

## Context

Mod development needs real examples to assess behavior across game updates.
Some source material, annotations and detailed results are unsuitable for a
public history. Removing them from a later release archive would leave earlier
commits accessible. Splitting implementation across repositories would also
make it difficult to reproduce a build or review a change.

## Decision

Keep every mod here from its first draft. This repository owns implementation,
build and evaluation tools, specifications, ADRs, authored fixtures and
reviewed summaries. A contributor can build and run the basic checks using
only this checkout and documented prerequisites.

Keep approved research inputs, human annotations, blind comparisons and
detailed measurements in a separate, permanently private repository. Use
matching module names. Each evaluation records the implementation revision
it exercised. Data flows into an optional evaluation through an explicit
path. Do not add a private submodule, a checkout discovery step, or a
dependency on private storage to the build, tests or runtime.

Keep original captures, raw logs, extracted game files, model binaries,
generated packages and material awaiting permission on the developer's
machine. Keep credentials in a credential store. Apply the
[sensitive information rules](../AGENTS.md#sensitive-information-in-commits-and-uploads)
to both repositories.

## Consequences

An outside contributor can repeat the method with their own inputs. Replaying
a particular internal comparison requires access to its approved dataset.
When an observation warrants a public regression test, write a fresh example
that exercises the same behavior. Review summaries, examples and packages
for embedded private details and third-party terms before sharing.
