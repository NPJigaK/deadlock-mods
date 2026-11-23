"use strict";

// Static contract tests for the Panorama-side gate and lifecycle. These tests
// use only small panel mocks; they never start Deadlock or a browser.
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const sourcePath = __dirname + "/projector.js";
const source = fs.readFileSync(sourcePath, "utf8");

class Panel {
  constructor(id, classes, parent) {
    this.id = id || "";
    this.classes = new Set(classes || []);
    this.parent = parent || null;
    this.children = [];
    this.visible = true;
    this.style = {};
    this.urls = [];
    this.focusCount = 0;
    this.handlers = {};
    if (this.parent) this.parent.children.push(this);
  }
  IsValid() { return true; }
  GetParent() { return this.parent; }
  BHasClass(name) { return this.classes.has(name); }
  FindChild(id) { return this.children.find(child => child.id === id) || null; }
  FindChildTraverse(id) {
    const direct = this.FindChild(id);
    if (direct) return direct;
    for (const child of this.children) {
      const nested = child.FindChildTraverse(id);
      if (nested) return nested;
    }
    return null;
  }
  SetPanelEvent(name, callback) { this.handlers[name] = callback; }
  SetURL(url) { this.urls.push(String(url)); }
  SetIgnoreCursor(ignore) { this.ignoresCursor = ignore; }
  SetFocus() { this.focusCount += 1; }
  DropInputFocus() { this.dropInputFocusCount = (this.dropInputFocusCount || 0) + 1; }
  Activate() { this.activated = true; }
}

function run(config, root, schedule) {
  const messages = [];
  const dispatched = [];
  const keybinds = [];
  const unhandled = {};
  let now = 1000;
  class Clock extends Date { static now() { return now; } }
  const mock$ = {
    DeadlockDoomProjectorConfig: config,
    GetContextPanel: () => root,
    Msg: message => messages.push(String(message)),
    DispatchEvent: (event, panel) => dispatched.push({event, panel}),
    RegisterKeyBind: (scope, key, callback) => keybinds.push({scope, key, callback}),
    RegisterEventHandler: (name, panel, callback) => { panel.handlers[name] = callback; },
    RegisterForUnhandledEvent: (name, callback) => { unhandled[name] = callback; }
  };
  if (schedule) mock$.Schedule = schedule;
  vm.runInNewContext(source, { $: mock$, console, Date: Clock, JSON, encodeURIComponent, isFinite });
  return { api: mock$.DeadlockDoomProjector, messages, dispatched, keybinds, unhandled,
    advance: elapsed => { now += elapsed; } };
}

function makeWatch() {
  const watch = new Panel("Watch", [], null);
  const label = new Panel("WatchLabel", ["hideoutLabel", "watch"], watch);
  const activate = new Panel("DeadlockDoomProjectorActivate", [], label);
  const close = new Panel("DeadlockDoomProjectorClose", [], label);
  const html = new Panel("DeadlockDoomProjectorHTML", [], label);
  return {watch, label, activate, close, html};
}

{
  const context = new Panel("NativeWorldPanel", [], null);
  const root = new Panel("DeadlockDoomProjectorSurface", [], context);
  new Panel("DeadlockDoomProjectorActivate", [], root);
  new Panel("DeadlockDoomProjectorClose", [], root);
  const html = new Panel("DeadlockDoomProjectorHTML", [], root);
  const result = run({mode: "dedicated-surface", previewOnLoad: true, pageUrl: "https://example.invalid/"}, context);

  assert.strictEqual(result.api.state().active, true);
  assert.strictEqual(result.api.state().inputCaptured, false);
  assert.strictEqual(html.hittest, false);
  assert.strictEqual(html.urls.length, 1);
  assert.deepStrictEqual(result.dispatched, [], "opening the preview must leave game input alone");
  assert.deepStrictEqual(result.keybinds.map(({scope, key}) => [scope, key]), [[context, "key_f8"], ["", "key_f8"]]);

  result.keybinds[0].callback();
  result.keybinds[1].callback();
  assert.strictEqual(result.api.state().inputCaptured, true, "one key press may reach both bindings");
  assert.strictEqual(html.urls.length, 1, "focusing a preview must preserve its page");
  assert.deepStrictEqual(result.dispatched.slice(-2), [
    {event: "CitadelConCommand", panel: "hud_free_cursor 1"},
    {event: "SetInputFocus", panel: html}
  ]);

  result.advance(201);
  result.keybinds[1].callback();
  assert.strictEqual(result.api.state().active, false);
  assert.deepStrictEqual(result.dispatched.slice(-2), [
    {event: "DropInputFocus", panel: undefined},
    {event: "CitadelConCommand", panel: "hud_free_cursor -1"}
  ]);

  result.advance(201);
  context.visible = false;
  result.keybinds[1].callback();
  assert.strictEqual(result.api.state().active, false, "the global shortcut must ignore hidden layout contexts");
  context.visible = true;
  result.keybinds[1].callback();
  result.unhandled.CitadelActiveHideoutConnectionChanged();
  assert.strictEqual(result.api.state().reason, "hideout_connection_changed");
  assert.strictEqual(result.dispatched.at(-1).panel, "hud_free_cursor -1");
}

{
  const root = new Panel("DeadlockDoomProjectorSurface", [], null);
  new Panel("DeadlockDoomProjectorActivate", [], root);
  new Panel("DeadlockDoomProjectorClose", [], root);
  const html = new Panel("DeadlockDoomProjectorHTML", [], root);
  const result = run({mode: "dedicated-surface", inputBridge: true, previewOnLoad: true,
    pageUrl: "https://example.invalid/play?mode=doom&bridge=1&view=screen"}, root);
  const initialUrl = html.urls[0];
  assert.strictEqual(html.ignoresCursor, true);
  assert.strictEqual(result.keybinds.length, 2, "only F8 is registered during preview");
  result.keybinds[0].callback();
  assert.strictEqual(html.urls.length, 1, "start waits for the web page's readiness title");
  html.handlers.HTMLTitle("DOOM_PROJECTOR|DOOM_READY");
  assert.strictEqual(html.ignoresCursor, false);
  assert.strictEqual(result.dispatched.some(({event}) => event === "SetInputFocus"), false);

  const key = name => result.keybinds.filter(({key}) => key === name);
  key("key_up").forEach(({callback}) => callback());
  key("key_space")[0].callback();
  assert.deepStrictEqual(html.urls, [initialUrl, initialUrl + "#dp=1,start",
    initialUrl + "#dp=2,forward", initialUrl + "#dp=3,fire"]);
  assert.strictEqual(result.api.sendBridgeAction("unexpected"), false);

  result.advance(201);
  key("key_f8")[0].callback();
  assert.strictEqual(key("key_up")[0].callback(), false);
  assert.strictEqual(html.ignoresCursor, true);
  assert.strictEqual(html.urls.at(-1), "about:blank");
}

{
  const panels = makeWatch();
  const result = run({pageUrl: "https://example.invalid/doom/index.html"}, panels.label);
  assert.strictEqual(result.api.state().status, "armed");
  assert.strictEqual(panels.activate.visible, true);
  assert.strictEqual(panels.close.visible, false);
  assert.strictEqual(panels.close.style.visibility, "collapse");
  assert.deepStrictEqual(panels.html.urls, [], "arming must not navigate");
  panels.activate.handlers.onactivate();
  assert.strictEqual(result.api.state().status, "active");
  assert.strictEqual(panels.html.urls.length, 1);
  assert.ok(panels.html.urls[0].startsWith("https://example.invalid/doom/index.html?"));
  assert.strictEqual(panels.html.visible, true);
  assert.strictEqual(panels.activate.visible, false);
  assert.strictEqual(panels.close.visible, true);
  assert.strictEqual(panels.close.style.visibility, "visible");
  assert.deepStrictEqual(result.dispatched, [{event: "SetInputFocus", panel: panels.html}]);
  panels.html.handlers.HTMLTitle("DOOM_PROJECTOR|EXIT");
  assert.strictEqual(result.api.state().active, true, "an old renderer's exit must not close a new page");
  panels.html.handlers.HTMLTitle("DOOM_PROJECTOR|READY");
  result.unhandled.HTMLTitle(panels.html, "DOOM_PROJECTOR|READY");
  assert.strictEqual(result.messages.filter(msg => msg.includes('"event":"page_ready"')).length, 1);
  assert.strictEqual(result.api.state().pageReady, true);
  panels.html.handlers.HTMLTitle("DOOM_PROJECTOR|EXIT");
  assert.strictEqual(result.api.state().status, "armed");
  assert.strictEqual(panels.html.visible, false);
  assert.strictEqual(panels.activate.visible, true);
  assert.strictEqual(panels.close.visible, false);
  assert.deepStrictEqual(result.dispatched.at(-1), {event: "DropInputFocus", panel: undefined});
  panels.activate.handlers.onactivate();
  panels.close.handlers.onactivate();
  assert.strictEqual(result.api.state().status, "armed");
  assert.strictEqual(panels.html.visible, false);
  assert.strictEqual(panels.html.urls.at(-1), "about:blank");
}

{
  const root = new Panel("Play", ["hideoutLabel", "play"], null);
  const html = new Panel("DeadlockDoomProjectorHTML", [], root);
  const result = run({pageUrl: "https://example.invalid/doom/index.html"}, root);
  assert.strictEqual(result.api.state().status, "blocked");
  assert.strictEqual(result.api.activate("test"), false);
  assert.deepStrictEqual(html.urls, [], "a non-Watch shared label must never navigate");
}

{
  const context = new Panel("NativeWorldPanel", [], null);
  const root = new Panel("DeadlockDoomProjectorSurface", [], context);
  const activate = new Panel("DeadlockDoomProjectorActivate", [], root);
  const close = new Panel("DeadlockDoomProjectorClose", [], root);
  const html = new Panel("ScreenHtml", [], root);
  const result = run({
    mode: "dedicated-surface",
    pageUrl: "https://example.invalid/doom/index.html",
    htmlId: "ScreenHtml"
  }, context);
  assert.strictEqual(result.api.state().status, "armed");
  assert.strictEqual(result.api.state().htmlPanelId, "ScreenHtml");
  activate.handlers.onactivate();
  assert.strictEqual(result.api.state().mode, "dedicated-surface");
  assert.strictEqual(html.urls.length, 1);
  html.handlers.oncancel();
  assert.strictEqual(result.api.state().reason, "cancel");
  assert.strictEqual(close.visible, false);
}

{
  const callbacks = [];
  const context = new Panel("NativeWorldPanel", [], null);
  const result = run({mode: "dedicated-surface", pageUrl: "https://example.invalid/"}, context,
    (delay, callback) => callbacks.push(callback));
  assert.strictEqual(result.api.state().status, "blocked");
  const root = new Panel("DeadlockDoomProjectorSurface", [], context);
  const activate = new Panel("DeadlockDoomProjectorActivate", [], root);
  const close = new Panel("DeadlockDoomProjectorClose", [], root);
  const html = new Panel("DeadlockDoomProjectorHTML", [], root);
  callbacks.shift()();
  assert.strictEqual(result.api.state().status, "armed");
  activate.handlers.onactivate();
  close.handlers.onactivate();
  callbacks.shift()();
  assert.strictEqual(result.dispatched.some(({event}) => event === "SetInputFocus"), false);
  assert.strictEqual(html.visible, false);
}

{
  const panels = makeWatch();
  const result = run({pageUrl: "http://example.invalid/doom/index.html"}, panels.label);
  assert.strictEqual(result.api.state().status, "blocked");
  assert.strictEqual(result.api.activate("test"), false);
  assert.deepStrictEqual(panels.html.urls, [], "HTTP must be rejected before SetURL");
}

{
  const panels = makeWatch();
  const pattern = new Panel("DeadlockDoomProjectorPattern", [], panels.label);
  const result = run({pageUrl: ""}, panels.label);
  assert.strictEqual(result.api.state().status, "armed");
  assert.strictEqual(result.api.activate("native_probe"), true);
  assert.strictEqual(result.api.state().status, "active");
  assert.strictEqual(pattern.visible, true);
  assert.strictEqual(panels.activate.visible, false);
  assert.strictEqual(panels.close.visible, true);
  assert.deepStrictEqual(panels.html.urls, [], "empty URL is a native-only probe");
  result.api.close("native_probe");
  assert.deepStrictEqual(result.dispatched, [], "a native pattern must not capture or drop game input");
  assert.strictEqual(panels.activate.visible, true);
  assert.strictEqual(panels.close.visible, false);
}

console.log("projector Panorama contract tests passed");
