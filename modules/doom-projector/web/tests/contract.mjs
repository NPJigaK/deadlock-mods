import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseWarp, validateIwad } from "../doom-host.js";
import { isDoomMode, resolveMode, resolveView } from "../mode.js";
import { ProbeRenderer } from "../probe-renderer.js";
import { parseProjectorInput } from "../projector-input.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const assets = join(root, "assets", "doom");
const manifest = JSON.parse(await readFile(join(root, "doom-assets.json"), "utf8"));

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex").toUpperCase();
}

for (const [name, expected] of Object.entries(manifest.files)) {
  const path = join(assets, name);
  const bytes = await readFile(path);
  assert.equal(bytes.length, expected.bytes, `${name}: byte size drifted`);
  assert.equal(sha256(bytes), expected.sha256, `${name}: SHA-256 drifted`);
}

const wad = await readFile(join(assets, "freedoom1.wad"));
assert.ok(wad.subarray(0, 4).equals(Buffer.from("IWAD")), "Freedoom must be an IWAD");
assert.ok((await stat(join(assets, "websockets-doom.wasm"))).size > 1024, "WASM asset is unexpectedly tiny");

assert.equal(resolveMode(""), "probe");
assert.equal(resolveMode("?mode=probe"), "probe");
assert.equal(resolveMode("?mode=doom"), "doom");
assert.equal(resolveMode("?mode=DOOM"), "probe", "mode matching is intentionally exact");
assert.equal(isDoomMode("?mode=doom"), true);
assert.equal(resolveView(""), "diagnostic");
assert.equal(resolveView("?mode=probe&view=screen"), "screen");
assert.equal(resolveView("?mode=doom&view=screen"), "screen");
assert.deepEqual(parseWarp("?mode=doom&warp=1,1"), ["1", "1"]);
assert.equal(parseWarp("?mode=doom&warp=E1M1"), null);
assert.deepEqual(parseProjectorInput("#dp=1,start"), { sequence: 1, action: "start" });
assert.deepEqual(parseProjectorInput("#dp=19,strafe-left"), { sequence: 19, action: "strafe-left" });
assert.equal(parseProjectorInput("#dp=0,start"), null);
assert.equal(parseProjectorInput("#dp=7,invalid"), null);
assert.equal(parseProjectorInput("#dp=9007199254740992,fire"), null);

const goodUserWad = new Blob([Buffer.from("IWAD\0\0\0\0")]);
Object.defineProperty(goodUserWad, "name", { value: "user.wad" });
await validateIwad(goodUserWad);
const badUserWad = new Blob([Buffer.from("PWAD\0\0\0\0")]);
Object.defineProperty(badUserWad, "name", { value: "patch.wad" });
await assert.rejects(validateIwad(badUserWad), /IWAD/);
const badExtension = new Blob([Buffer.from("IWAD\0\0\0\0")]);
Object.defineProperty(badExtension, "name", { value: "mod.pk3" });
await assert.rejects(validateIwad(badExtension), /\.wad/);

const drawCalls = [];
const fakeContext = {
  fillRect(...args) { drawCalls.push(["fillRect", ...args]); },
  beginPath() { drawCalls.push(["beginPath"]); },
  moveTo(...args) { drawCalls.push(["moveTo", ...args]); },
  lineTo(...args) { drawCalls.push(["lineTo", ...args]); },
  stroke() { drawCalls.push(["stroke"]); },
  fillText(...args) { drawCalls.push(["fillText", ...args]); },
};
const fakeCanvas = { width: 1, height: 1, getContext() { return fakeContext; } };
const snapshots = [];
const renderer = new ProbeRenderer(fakeCanvas, (snapshot) => snapshots.push(snapshot));
renderer.render();
renderer.setKey("KeyW", true);
assert.equal(fakeCanvas.width, 320);
assert.equal(fakeCanvas.height, 200);
assert.ok(drawCalls.length > 20, "probe should paint a visible frame");
assert.deepEqual(snapshots.at(-1).pressed, ["KeyW"]);
const resetSnapshot = renderer.reset();
assert.deepEqual(resetSnapshot.pressed, []);

const index = await readFile(join(root, "index.html"), "utf8");
const app = await readFile(join(root, "app.js"), "utf8");
const probe = await readFile(join(root, "probe-renderer.js"), "utf8");
const doom = await readFile(join(root, "doom-host.js"), "utf8");
const downloader = await readFile(join(root, "tools", "download-doom-assets.ps1"), "utf8");

for (const needle of ["projected-screen", "data-mode=\"doom\"", "data-mode=\"probe\"", "accept=\".wad\"", "wad-input", "title-status"]) {
  assert.ok(index.includes(needle), `index missing ${needle}`);
}
for (const needle of ["keydown", "keyup", "reset-button", "document.title", "Document.prototype", "DOOM_PROJECTOR", "setProtocol", "engineTitle", "DeadlockDoomProjector"]) {
  assert.ok(app.includes(needle), `app missing ${needle}`);
}
for (const needle of ["requestAnimationFrame", "setKey", "reset()", "render()", "INPUT:"]) {
  assert.ok(probe.includes(needle), `probe missing ${needle}`);
}
for (const needle of ["freedoom1.wad", "websockets-doom.wasm", "e0ba81004e27e7d66141925dfebb091a558e2fe8", "FS.writeFile", "callMain", "-warp"]) {
  assert.ok(doom.includes(needle), `Doom host missing ${needle}`);
}
for (const needle of ["raw.githubusercontent.com/danborden1/doom-web", "Get-FileHash", "ConvertFrom-Json", "sha256"]) {
  assert.ok(downloader.includes(needle), `downloader missing ${needle}`);
}

console.log(`doom-projector contract OK: ${Object.keys(manifest.files).length} pinned assets, IWAD header valid, probe/doom hooks present`);
