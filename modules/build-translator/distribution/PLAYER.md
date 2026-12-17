# Build Translator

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
Controls are in Japanese or English. Available targets depend on the model.
Not every language, script or translation direction has been checked in game.

Use Original to check details. Translation can reverse conditions, miss
negations or confuse what to buy, sell or swap. Some long or ambiguous fields
can stay in the original language. If setup fails, check your free space and
network, then use Retry when available. You can turn off new translations
during practice. At match start, the mod is designed to release the model
and show only translations it already has. Unrecognized states can pause work.

## Storage and removal

The browser saves the model in a dedicated storage bucket. This build requests
expiry 30 days after the last time it opens that storage. Your browser controls
when storage is reclaimed. If the model expires or is evicted, the next setup
needs internet access again. You can clear saved translations in the mod settings
when available. This does not erase the model.

Close Deadlock and uninstall in DMM, or remove only the VPK you installed manually.
Removing the VPK stops the mod. It cannot immediately erase browser storage.
The small runtime cache, preferences and saved translations may remain.

## Credits

Model and language list
https://huggingface.co/tencent/Hy-MT3-1.8B-GGUF

The archive includes the mod source as text in build_translator/source.
MPL-2.0 and runtime dependency notices are in build_translator/licenses.
Deadlock and its game resources belong to Valve.
