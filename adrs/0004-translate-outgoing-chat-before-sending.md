# Translate outgoing chat before sending

**Scope** `modules/chat-translator/`

**Status** Draft

## Context

A player wants to type a call in their own language and have other
players receive it in English. Sending the original and following up with a
translation would post twice. A late translation can also change the
meaning of a time-sensitive call.

## Decision

The first release covers the player's own typed messages in team chat
and all-chat during a match. Leave incoming messages, spectator chat,
pings and voice alone. Running Kind Chat alongside this mod is unsupported
because both would need control of the same submission.

**Submit once and return to play immediately.** On the normal send action,
capture the message and its destination, close the composer and release
input focus without waiting for translation. Committing a word with an
input method editor (IME) must never count as submitting a message.

**Keep one first-in, first-out queue for both channels.** Enqueue every
submission before deciding whether it needs translation.
Each entry carries its own text, destination and submission ID. A result
can become ready out of order. Only the head of the queue can be handed
to the game. As soon as it is ready, submit it once and advance the queue.

**Detect the source language automatically.** Mark English and ambiguous
text such as `gg`, `Ivy` or `mid?` ready without changing it. This may
leave some short foreign phrases untranslated. When the non-English
meaning is clear, use a multilingual model to translate the full message
into English, including mixed-language calls. A complete translation
makes the entry ready to send.

**Fall back to the original on error or timeout.** Start the timer when
translation begins. Exclude time spent waiting in the queue. Set the
limit by input character count, using measured times for short and long
messages. On failure or expiry, mark the entry ready with the original
text. Only the first outcome counts. Ignore a late translation even if
the entry is still waiting to be sent.

**Let the chat UI own the send.** The translator returns text for a
specific submission. It cannot choose an audience or send a message.
Recheck the original session and destination at handoff. Remove invalid
entries and ignore their replies. If the game rejects a send or its
outcome is unknown, do not retry it with the original text.

### First experiment

Try a small multilingual model in the game's embedded browser.
Follow [Build Translator's separation of responsibilities](0003-separate-translation-work-from-game-state-and-display.md)
by keeping model preparation and inference separate from the chat UI.
Prepare the model before play and start with one inference at a time.
Run inference locally on submitted text. No model or package has been
selected.

Build Translator [stops inference during matches](../modules/build-translator/RUNTIME.md#game-states).
Its [Hideout measurements](../modules/build-translator/README.md#paired-menu-comparison)
cover English shop notes translated into Japanese. They do not establish
how fast a chat message can be translated into English during a match.

## Consequences

The player can resume play without a second confirmation. A slow first
message delays even an English follow-up. Sending whichever finishes
first could reverse a call. For example, if the player submits
`今は入らないで` and then `go now`, the game should receive the following
messages in order.

| First translation | First handoff | Second handoff |
| --- | --- | --- |
| Succeeds | `Don't go in yet.` | `go now` |
| Fails or times out | `今は入らないで` | `go now` |

Fallback preserves the call but exposes the player's original wording.
The timer must keep running if the translator stops responding. Test a
stalled first request followed by a second request and a late success
for the first. The queue must advance without a third message.

### Checking the chat integration

The first integration check is whether the game UI can hold the original
submission, release focus and submit a replacement once to the original
audience without reopening chat or disturbing a new draft. This
capability is unverified. Use authored messages and a simulated recipient
to check these cases before considering any live send.

- Open all-chat while a team message is being translated. The first
  message must still go only to the team.
- Submit the same text twice. Each submission should produce one message
  even if a translation callback fires twice.
- End the session with a translation pending. Neither a late result nor
  a timeout may send text into another session.

### Evaluating a model

Start with Japanese-to-English quality and latency. Check negation,
timing and mixed-language calls. For example, `Ivy、あと5秒待って`
should become something like `Ivy, wait 5 more seconds.` Preserve the
name and the five-second wait. Check that `wait 5s` stays unchanged.
Japanese results alone cannot establish quality for other languages.

Measure the time from submission to regaining control separately from
the time to hand the message to the game, including queue wait.
Aim for less than a second for a typical short call. Report first use
and steady use separately. This target has yet to be measured. It does
not set a send deadline.

Compare frame times with translation off, with the model idle and during
bursts of short messages. Check memory use and slow frames as well as
translation speed. Reject a fast candidate that reverses a call such as
`入らないで` into `Go in.`

## Open questions

- Can the game UI defer a send while preserving its destination and
  returning control to the player?
- Which local model meets the quality and performance goals, and what
  time limits do its measurements support for each input length?
