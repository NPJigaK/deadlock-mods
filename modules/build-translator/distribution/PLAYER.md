# Build Translator 0.1.0-beta.5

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

The browser and model hosts receive normal web requests. Translation runs locally.
The mod passes text within your PC using URL fragments and does not submit build
text to a translation service. Keep the browser's local data private.

## Reading builds

Open a build in the Hideout. Read the original while setup runs. Once ready,
the mod translates visible descriptions and headings and prioritizes an item
note when you rest the pointer on it. Build titles keep the author's wording.
The language defaults to the game language when recognized. If prompted, pick
a language. Use the arrow next to the translation switch to change it later.
The switch shows the current view. Click it to toggle between the original
and the translation. The arrow opens settings. Controls follow the game's
interface language, with English as a fallback. Your choice of translation
language only affects build text. Available targets depend on the model.
Not every language, script or translation direction has been checked in game.

If you see "Select another build" or a missing switch on the first Public
Builds preview, select a different row, then return to the row you want.
You can keep your equipped build. If the list is still loading, wait for it to settle.
Long translations wrap in the available space. Sections without items
can also use the space below the heading. If a heading or description
still ends in an ellipsis, hover over it to read the full text.

Switch to the original to check details. Translation can reverse conditions, miss
negations or confuse what to buy, sell or swap. Some long or ambiguous fields
can stay in the original language. If setup fails, check your free space and
network, then use Retry when available. Only the Hideout can start new
translations. You can disable them in settings to reduce the load on your PC.

Before joining the queue, open the build, hover over the item notes you
want to read and wait for translations to finish. Street Brawl, Standard,
Ranked, bot matches and the Sandbox use saved translations only. Text
without a saved translation stays in the original language. The mod is
designed to release the model on match entry. Uncertain game states can
also pause new work.

## Updating, storage and removal

Disable the previous version in DMM before enabling this one. Beta 5
uses the same engine, model and translation cache as betas 3 and 4. Earlier
versions may need internet access for updated engine files and may
regenerate old translations.

The browser saves the model in a dedicated storage bucket. This build requests
expiry 30 days after the last time it opens that storage. Your browser controls
when storage is reclaimed. If the model expires or is evicted, the next setup
needs internet access again. You can clear saved translations in the mod settings
when available. This does not erase the model.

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
