// Producer-side only. Turn the IWAD's MIDI tracks into native mixer assets.
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import {spawnSync} from "node:child_process";

const root = fileURLToPath(new URL("../", import.meta.url));
const [wadFile = path.join(root, "web/assets/doom/freedoom1.wad"),
  output = path.join(root, "out/music"), tools = path.join(root, "out/music-tools")] = process.argv.slice(2);
const {AdlMidiCore} = await import(pathToFileURL(path.join(tools, "node_modules/libadlmidi-js/src/profiles/dosbox.js")));
const rate = 32000;
const wad = fs.readFileSync(wadFile);
const count = wad.readUInt32LE(4);
const directory = wad.readUInt32LE(8);
const index = {};
fs.mkdirSync(output, {recursive: true});

for (let i = 0; i < count; i++) {
  const entry = directory + i * 16;
  const name = wad.toString("ascii", entry + 8, entry + 16).replace(/\0+$/, "");
  if (!/^D_[A-Z0-9]+$/.test(name)) continue;
  const offset = wad.readUInt32LE(entry);
  const midi = wad.subarray(offset, offset + wad.readUInt32LE(entry + 4));
  const synth = await AdlMidiCore.create();
  try {
    synth.init(rate);
    const bank = synth.getEmbeddedBanks().find(b => b.name === "WOPL (DMXOPL3 bank by Sneakernets)");
    if (!bank || !synth.setBank(bank.id) || !synth.loadMidi(midi)) throw new Error("Could not render " + name);
    synth.setLoopEnabled(false);
    const frames = Math.ceil(synth.duration * rate);
    if (!(frames > 0 && frames < rate * 3600)) throw new Error("Invalid duration for " + name);
    const pcm = Buffer.alloc(frames * 2);
    for (let frame = 0; frame < frames; frame += 8192) {
      const size = Math.min(8192, frames - frame);
      const block = synth.play(size);
      for (let j = 0; j < size; j++) pcm.writeInt16LE(Math.round((block[j * 2] + block[j * 2 + 1]) * 16384), (frame + j) * 2);
    }
    const dest = path.join(output, name + ".mp3");
    const ff = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "s16le", "-ar", String(rate), "-ac", "1", "-i", "pipe:0",
      "-c:a", "libmp3lame", "-b:a", "64k", "-write_xing", "0", "-id3v2_version", "0", "-f", "mp3", dest + ".tmp"], {input: pcm});
    if (ff.error || ff.status !== 0) throw ff.error || new Error(ff.stderr.toString());
    fs.renameSync(dest + ".tmp", dest);
    index[name] = {rate, frames};
    console.log(name + " " + (frames / rate).toFixed(1) + " s");
  } finally {
    synth.close();
  }
}
if (!index.D_E1M1) throw new Error("E1M1 music missing from IWAD");
fs.writeFileSync(path.join(output, "index.json"), JSON.stringify(index, null, 2) + "\n");
