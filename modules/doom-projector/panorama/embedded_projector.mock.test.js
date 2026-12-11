"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const script = fs.readFileSync(path.join(__dirname, "embedded_projector.js"), "utf8");
const hudScript = fs.readFileSync(path.join(__dirname, "hideout_keys.js"), "utf8");

function run(maxStops, expectedSegment, initialLoadMs = 0) {
  class Panel {
    constructor(id, parent) {
      this.id = id;
      this.parent = parent;
      this.children = [];
      this.events = {};
      this.style = {};
      this.attributes = {};
      this.backgroundWrites = 0;
      if (parent) parent.children.push(this);
      let backgroundColor;
      Object.defineProperty(this.style, "backgroundColor", {
        get: () => backgroundColor,
        set: value => {
          const stops = (value.match(/(?:from|to|color-stop)\s*\(/gi) || []).length;
          if (stops > maxStops) throw new Error("gradient stop limit");
          this.backgroundWrites += 1;
          backgroundColor = value;
        },
      });
    }
    IsValid() { return true; }
    GetParent() { return this.parent; }
    GetChild(index) { return this.children[index]; }
    FindChildTraverse(id) {
      for (const child of this.children) {
        const found = child.id === id ? child : child.FindChildTraverse(id);
        if (found) return found;
      }
      return null;
    }
    SetPanelEvent(name, callback) { this.events[name] = callback; }
    SetFocus() { this.focused = true; }
    BHasKeyFocus() { return this.focused === true; }
    Blur() { this.focused = false; }
    SetAttributeInt(name, value) { this.attributes[name] = value; }
    GetAttributeInt(name, fallback) { return this.attributes[name] ?? fallback; }
    SetAttributeString(name, value) { this.attributes[name] = value; }
    GetAttributeString(name, fallback) { return this.attributes[name] ?? fallback; }
    DeleteAsync() { this.parent.children.splice(this.parent.children.indexOf(this), 1); }
  }

  const context = new Panel("game");
  const owner = new Panel("runtimeWorldPanel", context);
  const activate = new Panel("DeadlockDoomProjectorActivate", owner);
  const title = new Panel("DeadlockDoomTitle", activate);
  const pauseGuide = new Panel("DeadlockDoomPauseGuide", activate);
  const close = new Panel("DeadlockDoomProjectorClose", owner);
  const timers = [];
  const input = [];
  const drawRequests = [];
  const binds = [];
  const events = {};
  const logs = [];
  const cursorCommands = [];
  let created = 0;
  let ticks = 0;
  let ammo = 50;
  let pendingFire = false;
  const pendingSounds = [];
  const sounds = [];
  const playing = new Set();
  const track = {name: "D_E1M1", sequence: 1, looping: true};
  let now = 1000;
  class Clock extends Date { static now() { return now; } }
  const $ = {
    GetContextPanel: () => context,
    CreatePanel: (type, parent, id) => new Panel(id, parent),
    RegisterKeyBind: (scope, key, callback) => binds.push({scope, key, callback}),
    RegisterForUnhandledEvent: (name, callback) => { (events[name] ??= []).push(callback); },
    DispatchEvent: (name, data) => {
      if (name === "CitadelConCommand") cursorCommands.push(data);
      if (name === "DropInputFocus") data.Blur();
      for (const handler of events[name] ?? []) handler(data);
    },
    Schedule: (delay, callback) => timers.push(callback),
    Msg: message => logs.push(JSON.parse(message.slice("[DOOM_EMBEDDED] ".length))),
    DeadlockDoomProjectorConfig: {
      embeddedColumns: 4, embeddedRows: 2,
      embeddedGradientColumns: 12, embeddedGradientRows: 2,
    },
    DeadlockDoomEngine: {create() {
      created += 1;
      now += initialLoadMs;
      return {
        tick(render) {
          drawRequests.push(render);
          ticks += 1;
          if (pendingFire) {
            ammo -= 1;
            pendingSounds.push(["DSPISTOL", 64, 128, 0]);
            pendingFire = false;
          }
        },
        readFrame() { return {width: 2, height: 1, rgb: new Uint8Array([255, 0, 0, 0, 0, 255])}; },
        input(action) { input.push(action); if (action === "fire") pendingFire = true; },
        ammo() { return ammo; },
        drainSounds(start) { while (pendingSounds.length) start(...pendingSounds.shift()); },
        music() { return track; },
      };
    }},
  };
  const hud = new Panel("hud");
  vm.runInNewContext(hudScript, {$: {...$, GetContextPanel: () => hud, Msg() {}}});
  vm.runInNewContext(script, {$, Date: Clock,
    PlayUISoundEvent(name) { sounds.push(name); playing.add(sounds.length); return sounds.length; },
    StopUISoundEvent(handle) { playing.delete(handle); },
    IsUISoundEventPlaying(handle) { return playing.has(handle); },
  });
  const screen = owner.FindChildTraverse("DeadlockDoomEmbeddedFrame");
  const keyEntry = hud.FindChildTraverse("DeadlockDoomHudKeys");
  const api = $.DeadlockDoomEmbedded;
  assert.equal(screen.visible, false);
  assert.equal(keyEntry.visible, false);
  assert.equal(created, 0);
  assert.equal(title.visible, true);
  assert.equal(pauseGuide.visible, false);
  binds.filter(bind => bind.key === "key_f8").forEach(bind => bind.callback());
  assert.equal(created, 1);
  assert.equal(api.status().active, true);
  assert.equal(screen.visible, true);
  assert.equal(close.visible, false);
  assert.equal(activate.visible, false);
  assert.equal(keyEntry.visible, true);
  assert.equal(keyEntry.BHasKeyFocus(), true);
  assert.deepEqual(cursorCommands, ["hud_free_cursor 1"]);
  assert.equal(ticks, 1);
  assert.deepEqual(drawRequests, [true]);
  assert.deepEqual(sounds, ["DoomProjector.d_e1m1"]);
  assert.equal(screen.children.length, 2);
  assert.equal(api.status().ammo, 50);
  assert.equal(logs.find(log => log.event === "first_frame").data.ammo, 50);
  assert.equal(api.status().segmentWidth, expectedSegment);
  if (expectedSegment > 1) {
    assert.equal(api.status().renderer, "segments");
    const cells = screen.children[0].children;
    assert.equal(cells.length, Math.ceil(12 / expectedSegment));
    assert.match(cells[Math.floor(6 / expectedSegment)].style.backgroundColor, /from\( #ff0000 \).*to\( #0000ff \)/);
  } else {
    assert.equal(api.status().renderer, "grid");
    assert.deepEqual(screen.children[0].children.map(cell => cell.style.backgroundColor),
      ["#ff0000", "#ff0000", "#0000ff", "#0000ff"]);
  }
  const cells = screen.children.flatMap(row => row.children);
  assert.equal(cells.every(cell => cell.backgroundWrites === 1), true);
  assert.equal(binds.some(bind => bind.key === "key_f6" || bind.key === "key_f9"), false);
  binds.filter(bind => bind.key === "key_h").forEach(bind => bind.callback());
  assert.deepEqual(input, ["fire"]);
  now += 30;
  timers.shift()();
  assert.deepEqual(drawRequests, [true, false]);
  assert.deepEqual(sounds, ["DoomProjector.d_e1m1", "DoomProjector.dspistol"]);
  assert.equal(api.status().frames, 1);
  // The presentation interval has elapsed, with no new game tic to paint yet.
  now += 26;
  timers.shift()();
  assert.equal(api.status().frames, 1);
  now += 59;
  timers.shift()();
  assert.deepEqual(drawRequests, [true, false, false, false, true]);
  assert.equal(api.status().frames, 2);
  assert.equal(cells.every(cell => cell.backgroundWrites === 1), true);
  assert.deepEqual(logs.find(log => log.event === "ammo_changed").data, {from: 50, to: 49, lastAction: "fire"});
  for (const key of ["i", "k", "j", "l", "u", "o", "p"]) {
    if (key === "p" || key === "k") {
      keyEntry.text = key.toUpperCase();
      keyEntry.events.ontextentrychange();
      assert.equal(keyEntry.text, "");
    }
    if (key !== "k") {
      binds.filter(bind => bind.key === "key_" + key).forEach(bind => bind.callback());
    }
  }
  assert.equal(logs.find(log => log.event === "input" && log.data.key === "p").data.source, "hud");
  $.DispatchEvent("CitadelActiveHideoutConnectionChanged");
  assert.equal(api.status().active, false);
  assert.equal(screen.visible, false);
  assert.equal(activate.visible, true);
  assert.equal(title.visible, false);
  assert.equal(pauseGuide.visible, true);
  assert.equal(keyEntry.visible, false);
  assert.equal(keyEntry.BHasKeyFocus(), false);
  assert.equal(playing.size, 0);
  assert.deepEqual(cursorCommands, ["hud_free_cursor 1", "hud_free_cursor -1"]);
  assert.equal(binds.find(bind => bind.key === "key_h").callback(), false);
  assert.deepEqual(input, ["fire", "forward", "back", "strafe-left", "strafe-right", "left", "right", "use"]);
  timers.shift()();
  assert.equal(ticks, 5);
  now += 200;
  binds.find(bind => bind.key === "key_f8" && bind.scope === context).callback();
  assert.equal(created, 1);
  assert.equal(screen.visible, true);
  assert.equal(close.visible, false);
  assert.equal(keyEntry.BHasKeyFocus(), true);
  assert.equal(api.status().frames, 3);
  assert.equal(activate.visible, false);
  assert.deepEqual(sounds, ["DoomProjector.d_e1m1", "DoomProjector.dspistol", "DoomProjector.d_e1m1"]);
  assert.deepEqual(drawRequests, [true, false, false, false, true, true]);
  now += 200;
  binds.find(bind => bind.key === "key_f8" && bind.scope === keyEntry).callback();
  assert.equal(api.status().active, false);
  assert.equal(playing.size, 0);

  activate.events.onactivate();
  assert.equal(api.status().active, true);
  assert.equal(close.visible, true);
  close.events.onactivate();
  assert.equal(api.status().active, false);
  assert.equal(close.visible, false);

  activate.events.onactivate();
  assert.equal(close.visible, true);
  now += 200;
  binds.find(bind => bind.key === "key_f8" && bind.scope === keyEntry).callback();
  assert.equal(api.status().active, false);
  assert.equal(close.visible, false);
  now += 200;
  binds.find(bind => bind.key === "key_f8" && bind.scope === context).callback();
  assert.equal(api.status().active, true);
  assert.equal(close.visible, false);
}

run(32, 16, 450);
run(8, 4);
run(0, 1);
console.log("embedded projector gradients, game keys, fresh frames, skipped drawing, and resume passed");
