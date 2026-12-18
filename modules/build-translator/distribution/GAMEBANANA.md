# Build Translator

[Live GameBanana listing](https://gamebanana.com/mods/758972) · [Player guide](PLAYER.md)

The following is reference copy for maintainers. The live listing focuses on in-game controls and may differ.

Read public builds in your language, right in the Deadlock shop. Open a build in the Hideout and its overview, section headings and descriptions translate in place. Hover over an item in your equipped build to translate the author's note. The build title, item icons and purchase controls stay where you expect them.

## BEFORE YOU INSTALL

- Install one VPK. First use automatically downloads the engine and a model of about 1.91 GB. Allow extra space for setup and saved translations.
- You need internet access for setup, a WebGPU-capable GPU and working storage in the game's embedded browser.
- Translation runs on your PC with Tencent Hy-MT3 1.8B Q8_0. The engine host, Hugging Face and GitHub's raw file service receive normal download requests. Your build text and IDs stay on your PC.

## GET STARTED

1. Close Deadlock. In Deadlock Mod Manager, go to Mods Library → Add mods → Add Local Mod. Select the ZIP, choose HUD and enable Build Translator. Use Launch modded.
2. Open the shop in the Hideout. The original stays readable while the small progress bar fills. Setup can take a while and may affect frame times.
3. The translation language defaults to the game's language when supported. Use the arrow beside the switch to choose another language. Your choice survives restarts, even if you change the game's language. The switch, settings and tooltips follow the game UI, with 18 interface languages and English as the fallback.
4. The switch shows the current view. Click it to see the original, then click again to return to the translation.
5. Long category text wraps in the existing space. To keep item buttons in place, longer translations may end in an ellipsis. Hover over the shortened text to read it in full.
6. Recognized English item, hero and ability names follow the game's display language. Capitalization and spacing do not matter. The mod also recognizes four reviewed spellings, "T Pulse", "Weapon Shield", "Enchanter Emblem" and "Enchanters Emblem". It uses nearby words to distinguish names from ordinary English.

## READ BEFORE A MATCH

New translations run only in the Hideout. Open your build, hover over the items whose notes you need and wait for translation to finish before queuing. If you turned translation off in an earlier beta, use Retry setup in the Hideout settings once to resume.

Street Brawl, Standard, Ranked, bot matches and the Sandbox only show saved translations. Everything else stays in the original language. The mod releases the model when you enter a match.

## BETA LIMITS

Machine translation can miss a condition, reverse a trade or misread slang and abbreviations. Check the original before buying or selling. Very long fields and uncertain previews may stay untranslated. The language picker includes 102 targets. Quality varies by language.

If the first Public Builds preview shows “Select another build” or the switch is missing, select another row, then return to the build you want. You do not need to equip it. Other HUD or dashboard mods can conflict. Game updates may require a new version.

## UPDATE OR REMOVE

Disable any previous version before enabling this one. Connect once for the beta 10 engine. It can reuse a verified copy of the same model and compatible translations.

When the translator is ready and the shop is closed in the Hideout, the mod checks GitHub for reviewed name aliases, game terms and slang phrases. Compatible edits can reach you without a new VPK. If the connection fails, the mod keeps working with the last saved dictionary or its built-in copy. Updated phrases may need translating again before a match.

To uninstall, close Deadlock and remove the mod in DMM. Manual users can remove the VPK they installed. The browser is asked to expire the model 30 days after its storage was last opened. Cleanup timing depends on the browser. Other cached files, settings and translations can remain. After a long break or storage eviction, setup may run again.

## FEEDBACK AND CREDITS

Help improve the [community dictionary](DICTIONARY.md) with an item spelling, a game term or a slang phrase in context. If a translation gets advice wrong, include an example you wrote, the actual translation and the intended meaning. Include your language pair and mod and game versions. Leave out player names, real build text, IDs and logs.

[Report an issue](https://github.com/NPJigaK/deadlock-mods/issues) · [Contribute to Build Translator](../README.md#contribute)

Model by Tencent. Powered by wllama, llama.cpp and hash-wasm. Source and notices are included in the ZIP. This is an unofficial mod and is not affiliated with Valve.
