import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const out = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), "out");
const manifest = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8"));
const context = {$: {}, WebAssembly: undefined, atob: undefined};
for (const name of manifest.scripts) {
    runInNewContext(readFileSync(join(out, name), "utf8"), context, {filename: name});
}
const engine = context.$.DeadlockDoomEngine.create();
function advance(tics, render) {
    for (let i = 0; i < tics; i++) engine.tick(render);
}
function sample() {
    const {width, height, rgb} = engine.readFrame();
    assert.equal(width, 320);
    assert.equal(height, 200);
    assert.equal(rgb.length, width * height * 3);
    return Array.from({length: 40 * 13}, (_, i) => {
        const pixel = 3 * ((i % 40) * 8 + (Math.floor(i / 40) * 8 + 5) * width);
        return rgb[pixel] << 16 | rgb[pixel + 1] << 8 | rgb[pixel + 2];
    });
}
function frameDiff(a, b) {
    return a.filter((pixel, i) => pixel !== b[i]).length / a.length;
}

function checkPackedFrame() {
    const packed = engine.readPackedFrame();
    const {width, rgb} = engine.readFrame();
    assert.equal(packed.width, 160);
    assert.equal(packed.height, 100);
    assert.equal(packed.colors.length, packed.width * packed.height);
    for (let y = 0; y < packed.height; y++) {
        for (let x = 0; x < packed.width; x++) {
            const top = (2 * y * width + 2 * x) * 3;
            const bottom = top + 3 * width;
            let expected = 0;
            for (let channel = 0; channel < 3; channel++) {
                const sum = rgb[top + channel] + rgb[top + channel + 3]
                    + rgb[bottom + channel] + rgb[bottom + channel + 3];
                expected = expected << 4 | sum >> 6;
            }
            assert.equal(packed.colors[y * packed.width + x], expected, `packed pixel (${x}, ${y})`);
        }
    }
}

advance(10);
checkPackedFrame();
const baseline = sample();
const beforeAmmo = engine.ammo();
assert.ok(new Set(baseline).size > 10, "Freedoom should present a textured level");
assert.equal(beforeAmmo, 50, "E1M1 starts with 50 bullets");
const openingTrack = engine.music();
assert.equal(openingTrack.name, "D_E1M1");
assert.equal(openingTrack.looping, true);
assert.ok(openingTrack.sequence > 0);
assert.equal(engine.music(), openingTrack, "the current track remains stable between changes");

engine.input("forward");
advance(7, false);
assert.deepEqual(sample(), baseline, "ticks without rendering should preserve the previous frame");
advance(1, true);
checkPackedFrame();
const moved = sample();
assert.ok(frameDiff(baseline, moved) > 0.2, "movement should change the view");
assert.equal(engine.ammo(), beforeAmmo, "moving should preserve ammo");

engine.setKey("right", true);
advance(7);
engine.setKey("right", false);
advance(1);
const turned = sample();
assert.ok(frameDiff(moved, turned) > 0.2, "held Right should turn the view");

engine.input("fire");
advance(20, false);
assert.equal(engine.ammo(), beforeAmmo - 1, "one Fire pulse should consume one bullet");
assert.deepEqual(sample(), turned, "firing without rendering should preserve the previous frame");
const sounds = [];
engine.drainSounds((name, volume, separation, channel) => sounds.push({name, volume, separation, channel}));
const pistol = sounds.find(event => event.name === "DSPISTOL");
assert.ok(pistol, "a shot must enqueue the IWAD pistol sound even on skipped draws");
assert.ok(pistol.volume > 0 && pistol.volume <= 127);
assert.equal(pistol.separation, 128);
assert.ok(pistol.channel >= 0 && pistol.channel < 8);
engine.drainSounds(() => assert.fail("audio events must be consumed"));
const rgbView = engine.readFrame().rgb;
const previousRgb = Buffer.from(rgbView);
engine.tick();
assert.notDeepEqual(Buffer.from(rgbView), previousRgb, "existing RGB views should update with new draws");
checkPackedFrame();

const liftEngine = context.$.DeadlockDoomEngine.create();
for (let i = 0; i < 10; i++) liftEngine.tick(false);
liftEngine.setKey("forward", true);
for (let i = 0; i < 65; i++) liftEngine.tick(false);
liftEngine.setKey("forward", false);
liftEngine.input("use");
for (let i = 0; i < 45; i++) liftEngine.tick(false);
const liftEvents = [];
liftEngine.drainSounds(
    (name, volume, separation, channel) => liftEvents.push({name, channel}),
    channel => liftEvents.push({name: null, channel})
);
const liftStart = liftEvents.findIndex(event => event.name === "DSPSTART");
assert.ok(liftStart >= 0, "the E1M1 lift switch should start a platform sound");
const liftChannel = liftEvents[liftStart].channel;
const liftStop = liftEvents.findIndex((event, i) => (
    i > liftStart && event.name === null && event.channel === liftChannel
));
assert.ok(liftStop > liftStart, "the engine should explicitly stop the channel once the lift arrives");
assert.ok(liftEvents.slice(liftStop + 1).some(event => event.name === "DSPSTOP"));

console.log(JSON.stringify({
    canvas: "320×200",
    renderedColors: new Set(baseline).size,
    movementDifference: frameDiff(baseline, moved),
    yawDifference: frameDiff(moved, turned),
    ammo: [beforeAmmo, engine.ammo()],
    skipRendering: true,
    packedPixels: 16000,
    pistolSound: pistol,
    liftSounds: liftEvents,
    music: openingTrack.name,
    webAssembly: false,
}));
