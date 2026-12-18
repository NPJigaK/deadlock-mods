<!-- SPDX-License-Identifier: MPL-2.0 -->

# Contribute a name, game term or slang phrase

[Open the dictionary](dictionary-v1.json) · [Report a phrase](https://github.com/NPJigaK/deadlock-mods/issues/new) · [Contribution terms](../../../CONTRIBUTING.md)

You can help without writing code. Describe the language pair, the wording
you saw, what it should mean and a case where that meaning would be wrong.
Write your own short examples. Leave out real player text, build names, IDs,
screenshots, logs, game files and extracted localization tables.

## Send a change

1. Edit one list in `dictionary-v1.json`. Keep one entry per line.
2. Increase `revision` by one from the **current main branch**. Leave
   `schema` at 1. If another contribution lands first, rebase and check
   the number again. Each revision is a complete snapshot.
3. Open a pull request. Describe the context, the intended translation
   and a similar example that should remain unchanged. A maintainer can
   run the checks for you. Ask a speaker of the target language to review
   the meaning, especially negation, item order and purchase conditions.

| List | Use it for | Example row |
| --- | --- | --- |
| `aliases` | A close spelling of an existing item, hero or ability. Use the complete official English name. | `{"kind":"item","alias":"T Pulse","official":"Torment Pulse"}` |
| `terms` | An English stat or game term with a stable translation. | `{"source":"fire rate","target":"ja","translation":"発射速度","example":"This improves fire rate."}` |
| `slang` | A specific English phrase whose meaning is clear in a build. | `{"source":"lowkey for-fun dps","target":"ja","translation":"どちらかというと楽しさ重視の火力系","example":"These are lowkey for-fun DPS picks."}` |

### Names

Use `item`, `hero` or `ability`. Put aliases in alphabetical order.
Capitalization and spacing are already ignored. Punctuation matters.
Do not add initials, isolated fragments, ambiguous guesses or another
alias as the official name. In a shop instruction, “buy T Pulse” should
resolve to the game's localized item. “Don't pulse yet” must stay prose.
The [packaging checks](PACKAGE.md#contribute-a-name-alias) require a
matching identity in the installed game.

### Game terms and slang

Use lowercase English words with spaces, apostrophes or hyphens. Select a
non-English [target code](targets.json). Provide a short literal translation
and an original example containing the phrase. The example is for human
review only. The matcher uses the phrase itself as context. It ignores case
and repeated spaces, takes the longest registered phrase at word boundaries
and never runs its own output through the dictionary a second time.

Register the joined and separated spellings separately when needed. In
“A lowkey for-fun DPS pick”, the author describes a playful damage choice.
In “This is lowkey strong”, the meaning differs. A universal rule for
`lowkey` would lose that distinction. Slang entries require multiple
words. Leave instructions, conditions and negations outside the phrase.
Do not add URLs, markup, prompts, patterns, code or placeholders. A
term and a slang entry cannot share a source and target. Keep the file
within 32 KiB and 192 entries combined.

### Review and publish

From the module root, run the following checks with Node 24 and Python 3.11+.

```sh
node --test distribution/dictionary.test.mjs distribution/hud/dictionary-match.test.mjs distribution/hud/hud.test.mjs distribution/runtime/dictionary.test.mjs distribution/runtime/dictionary-transfer.test.mjs
python -B -m unittest discover -s distribution -p 'test_official_index.py'
```

Review the revision and the complete diff. Use a [local package build](PACKAGE.md)
to check new aliases and conflicts with stock identities before merging.
A schema check cannot establish linguistic accuracy. Only accept terms that
keep their meaning when repeated in the same instruction. An essential
approved phrase missing from the result leaves the source visible.

**Merging the file to main publishes the data.** No engine deployment,
new model or VPK is needed for compatible dictionary changes on beta 10 or
later. GitHub may cache the file. To revert a mistake, submit the previous
content with a higher revision. A lower number or a changed document with the
same number cannot replace an accepted copy.

The mod checks the fixed GitHub raw URL in a ready, idle Hideout with the
shop closed. It accepts only a complete compatible snapshot. The initial
dictionary is in the VPK. On restart it can restore the last saved revision
without a network request. A blocked request, malformed file or incompatible
game identity preserves the working rules. If the embedded browser cannot
save a new revision, the current session can still use it. See the
[runtime rules](../RUNTIME.md#community-dictionary) and
[trust boundary](../../../adrs/0009-update-build-translator-dictionaries-independently.md).
