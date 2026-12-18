# Build Translator 0.1.0-beta.11

Read player-written Deadlock build notes in your chosen language. A compatible
WebGPU device, recent embedded browser and sufficient free disk space are required.
This beta uses a single VPK. It does not require a separate translator application.

## Installing

With Deadlock closed, add the player ZIP in DMM under Mods Library, Add mods,
Add Local Mod. Enable Build Translator and launch the modded game. If you manage
mods manually, extract only build_translator_dir.vpk and install it in an unused
slot in your existing mod setup. Never overwrite the game's own archives.
Do not install two copies. Other mods that replace dashboard.vxml_c or hud.vxml_c
may conflict with this mod.

## First use

An internet connection is required for first setup. Deadlock's embedded browser
retrieves the engine from the address below and the Hy-MT3 1.8B Q8_0 model
directly from Tencent's repository on Hugging Face. The model alone is
1,908,528,448 bytes (about 1.91 GB). Leave additional space for the engine,
temporary writes and saved translations. The mod verifies the model before use.

The engine host, model host and GitHub's raw file service receive normal web
requests. Translation runs locally.
The mod passes text within your PC using URL fragments and does not submit build
text to a translation service. Keep the browser's local data private.

## Reading builds

Open a build in the Hideout. Read the original while setup runs. Once ready,
the mod translates visible descriptions and headings automatically. To translate
an author's note, hover over the item in your equipped build. Build titles keep
the author's wording. Some builds contain only item cards. Sections with
no original heading or description stay blank even when translation is on.
The language defaults to the game language when recognized. If prompted, pick
a language. Use the arrow next to the translation switch to change it later.
The switch shows the current view. Click it to toggle between the original
and the translation. The arrow opens settings. Controls follow the game's
interface language, with English as a fallback. Your choice of translation
language only affects build text. Available targets depend on the model.
Not every language, script or translation direction has been checked in game.

Full English item, hero and ability names use the game's display language
even if you choose a different translation language. The matcher ignores
case and spacing. The initial dictionary recognizes "T Pulse", "Weapon
Shield", "Enchanter Emblem" and "Enchanters Emblem". It also includes
English game terms and selected slang phrases for Japanese translations.
Use the original to check unfamiliar advice. Slang can change meaning in context.
Ordinary words may need a nearby cue, such as a purchase or opponent.
If the game cannot provide a name, the mod keeps the author's spelling.

If you see "Select another build" or a missing switch on the first Public
Builds preview, select a different row, then return to the row you want.
You can keep your equipped build. If the list is still loading, wait for it to settle.
Long translations wrap in the available space. Sections without items
can also use the space below the heading. To keep item buttons in place,
text that still does not fit ends with an ellipsis. Hover over the shortened
heading or description to read the full translation.
When scrolling in the same build, text already translated in this session
can stay visible. New translations wait until you stop scrolling.

Switch to the original to check details. Translation can reverse conditions, miss
negations or confuse what to buy, sell or swap. Some long or ambiguous fields
can stay in the original language. If setup fails, check your free space and
network, then use Retry when available. Only the Hideout can start new
translations. If you turned translation off in an earlier version, open the
arrow menu in the Hideout and choose Retry setup once to resume.

Before joining the queue, open the build, hover over the item notes you
want to read and wait for translations to finish. Street Brawl, Standard,
Ranked, bot matches and the Sandbox use saved translations only. Text
without a saved translation stays in the original language. The mod is
designed to release the model on match entry. Uncertain game states can
also pause new work.

## Updating, storage and removal

Disable the previous version in DMM before enabling this one. Connect once
for the beta 10 engine. An existing verified model can be reused.

When the engine is ready and the shop stays closed in the Hideout, the mod
checks the public dictionary on GitHub for approved aliases, terms and slang.
The request contains no build text or IDs. New translations use accepted rules
automatically. You can keep playing offline with the last saved dictionary
or the one in the VPK. Changes to these lists do not require another VPK.
An affected field may need translation again before queuing. Compatible
saved translations stay available.

The mod manages saved translations automatically. When space runs low,
it removes older results while the shop is closed and the Hideout is idle.
If the cache fills before then, some new translations may be available
only until you quit. This cleanup leaves the model and settings intact.

The browser saves the model in a dedicated storage bucket. This build requests
expiry 30 days after the last time it opens that storage. Your browser controls
when storage is reclaimed. If the model expires or is evicted, the next setup
needs internet access again.

Close Deadlock and uninstall in DMM, or remove only the VPK you installed manually.
Removing the VPK stops the mod. It cannot immediately erase browser storage.
The runtime cache, preferences and saved translations may remain.

## Credits

Model and language list
https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF

The archive includes the mod source as text in build_translator/source.
MPL-2.0 and runtime dependency notices are in build_translator/licenses.
Source and feedback
https://github.com/NPJigaK/deadlock-mods

Deadlock and its game resources belong to Valve. This is an unofficial mod.
