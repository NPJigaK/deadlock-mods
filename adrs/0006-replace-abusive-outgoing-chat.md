# Replace an entire outgoing chat message when abuse is detected

**Scope** `modules/kind-chat/`

**Status** Draft

## Context

A player wants to catch an insult in their own outgoing chat before
anyone reads it. A correction sent afterwards would leave the insult
visible. Editing the local chat history would leave it visible to others.

## Decision

Apply Kind Chat only when the player submits their own text. Typing,
confirming a word with an input method editor, cancelling a draft and
receiving a message cannot trigger a send. Leave voice chat alone.

**Keep the first version standalone.** Using Kind Chat together with
[Chat Translator](https://github.com/NPJigaK/deadlock-mods/pull/11) is
unsupported. Both would need control of the same submission, and a
translation failure could restore text that Kind Chat already replaced.
Kind Chat does not depend on a translator.

**Replace only clear attacks on other people.** Judge the submitted
message on its own. Preserve praise, frustration, self-criticism, and
ambiguous remarks. Accept some missed attacks to avoid erasing useful
messages. Support English first, then Japanese. Qualify each additional
language separately.

**Replace the entire message.** For a confirmed attack, randomly choose
one phrase from a reviewed set of positive messages. Draw once per
submission, even when several insults match. Never insert fragments of
the draft. Possible English phrases include `Let's keep going.`,
`We can do this.` and `I'll give it my best.` Avoid praise of a specific
play that could read as sarcasm after a mistake.

**Keep the send in the chat UI.** Capture the session and audience when the
player submits. Send the chosen phrase automatically, or pass an unflagged
message through unchanged. Hand off at most one message per submission.
Ignore late or duplicate results once the decision is final. Discard a
submission if its original destination or session is no longer valid.
Never retry a failed replacement with the original.

### Detection and failure handling

Keep a strict set of local rules that can identify clear attacks on
its own. Make any learned classifier optional. Evaluate only the
submitted text on the player's device. The detector returns a verdict.
It cannot compose text, select recipients or send messages.

| Condition | Action |
| --- | --- |
| A strict rule establishes a direct attack | Replace immediately. |
| The optional classifier and a broader targeting rule agree on an additional attack | Replace once. |
| The message is ambiguous or the two additional checks disagree | Send the original. |
| The classifier is absent, fails or misses the deadline | Use only the strict rules. Send the original if they find no clear attack. Ignore any late result. |
| The strict rules cannot run | Stop the send and notify only the sender, even if the classifier is available. |

The strict rules must be able to distinguish a negative result from a
failure to run. An unavailable classifier can let some attacks through.
An unavailable rule set can cost the player a time-sensitive call.

### Examples

These are design targets. Each replacement shows one possible draw.

| Submitted text | Detection | Text sent |
| --- | --- | --- |
| `you suck, defend right` | Attack and a call | `Let's keep going.` |
| `you suck` | Direct attack | `We can do this.` |
| `you suck, you're trash` | Two attacks | `I'll give it my best.` |
| `you're fucking amazing` | Praise | `you're fucking amazing` |
| `fuck, I missed` | Frustration | `fuck, I missed` |
| `I'm trash` | Self-criticism | `I'm trash` |
| `this item is trash` | Criticism of an item | `this item is trash` |
| `don't say "you suck"` | Quotation | `don't say "you suck"` |
| `nice job` | Possible sarcasm | `nice job` |

For Japanese evaluation later, replace `お前バカか、右レーン守れ` in
full. Preserve `右レーン守れ`, `バカうまい`, `クソ強い` and `今のやばい`.

## Consequences

The first example loses the request to defend the right lane. This is
intentional. Editing individual words could leave an insult intact, and
guessing the player's intended call could send the wrong instruction.
The player can submit the call separately. A false positive also loses
the whole call. An unrestricted substring match would even change
the request to stop insulting someone.

The first integration check is whether the game UI can withhold the
original and send the replacement once to the same audience. This is
unverified. Use authored examples and a simulated recipient. Force each
possible draw in turn. Check that a second result for the same submission
causes neither a new draw nor another send, and that switching from team
chat to all-chat cannot redirect a pending message. Simulate a timeout,
a late positive result after a pass, and an unavailable rule set. In
the last case the recipient must see nothing and the sender must see
the failure.

## Proposed detector experiment

Compare three approaches offline on the same English messages. The
classifier alone is a comparison point only.

| Candidate | When it recommends replacement |
| --- | --- |
| Rules alone | A reviewed phrase pattern identifies a direct attack in context. |
| Classifier alone | An insult score clears a threshold selected on development examples. |
| Rules and classifier | Keep strict matches. For the remaining messages, require both a plausible target identified by a rule and an insult score above the threshold for the full message. |

In the combined approach, the rules can recognize a target without
listing every insult. A pronoun, a swear word or a high general toxicity
score alone cannot authorize a change.

Start the comparison with [Detoxify's original-small](https://github.com/unitaryai/detoxify).
The original task distinguishes insults from obscenity. The authors
[warn](https://github.com/unitaryai/detoxify#limitations-and-ethical-considerations)
that profanity can outweigh intent. [CONDA, §3.3](https://aclanthology.org/2021.findings-acl.213.pdf#page=4)
also describes players using strong language to cheer. Neither source
establishes accuracy or latency in Deadlock.

Write pairs of attacks and similar harmless messages. Hold out entire
phrase families before tuning. On the unseen set, report unwanted
replacements by category, attacks caught and missed, and the fraction
of replacements that were warranted. Include a run dominated by ordinary
calls. Report cold start, warm median and 95th-percentile delay, memory
and frame times separately. Use these measurements to set and test a
deadline before enabling a classifier. Keep rules alone unless it catches
additional attacks without introducing new false replacements on the
protected examples or disrupting play. No model has been selected.
