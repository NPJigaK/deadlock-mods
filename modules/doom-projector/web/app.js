import { DoomHost, DOOM_UPSTREAM, parseWarp } from "./doom-host.js";
import { resolveMode, resolveView } from "./mode.js";
import { ProbeRenderer } from "./probe-renderer.js";
import { ProjectorInput } from "./projector-input.js";

const canvas = document.querySelector("[data-projector-canvas='projected-screen']");
const titleStatus = document.querySelector("#title-status");
const titleValue = document.querySelector("#title-value");
const modeValue = document.querySelector("#mode-value");
const frameValue = document.querySelector("#frame-value");
const keysValue = document.querySelector("#keys-value");
const inputStatus = document.querySelector("#input-status");
const bootOverlay = document.querySelector("#boot-overlay");
const bootTitle = document.querySelector("#boot-title");
const bootMessage = document.querySelector("#boot-message");
const doomInputRow = document.querySelector("#doom-input-row");
const wadInput = document.querySelector("#wad-input");
const wadName = document.querySelector("#wad-name");
const modeButtons = [...document.querySelectorAll("[data-mode]")];
const TITLE_PREFIX = "DOOM_PROJECTOR";

const activeMode = resolveMode(window.location.search);
const activeView = resolveView(window.location.search);
let probe = null;
let doom = null;
const heldKeys = new Set();
let bridgeTitle = document.title;
let engineTitle = "";

document.body.classList.toggle("screen-view", activeView === "screen");

// The Emscripten SDL bridge sets document.title to the native window title
// (for example, "Freedoom: Phase 1 - Websockets Doom 0.0.1"). Panorama uses
// HTMLTitle as our control channel, so preserve the engine title for diagnostics
// while immediately restoring the DOOM_PROJECTOR protocol title.
const nativeTitleDescriptor = Object.getOwnPropertyDescriptor(Document.prototype, "title");
if (nativeTitleDescriptor?.get && nativeTitleDescriptor?.set) {
  Object.defineProperty(document, "title", {
    configurable: true,
    enumerable: true,
    get() { return bridgeTitle; },
    set(value) {
      const text = String(value);
      if (text.startsWith(`${TITLE_PREFIX}|`)) {
        bridgeTitle = text;
        nativeTitleDescriptor.set.call(document, text);
      } else {
        engineTitle = text;
        nativeTitleDescriptor.set.call(document, bridgeTitle);
      }
    },
  });
}

function setTitle(message, mode = activeMode) {
  const clean = String(message).replace(/\s+/g, " ").trim().slice(0, 120);
  const label = `${mode.toUpperCase()} · ${clean || "ready"}`;
  const protocol = `${TITLE_PREFIX}|${mode.toUpperCase()}|${(clean || "READY").replace(/\|/g, "/")}`;
  document.title = protocol;
  titleStatus.textContent = label;
  titleValue.textContent = protocol;
}

function setProtocol(token, visible = token) {
  const parts = String(token).split("|").map((part) =>
    part.replace(/\s+/g, " ").trim().replace(/[^A-Za-z0-9_.:/-]/g, "_").slice(0, 80)
  ).filter(Boolean);
  const protocol = [TITLE_PREFIX, ...parts].join("|");
  document.title = protocol;
  titleStatus.textContent = `${activeMode.toUpperCase()} · ${visible}`;
  titleValue.textContent = protocol;
}

function setBoot(title, message, hidden = false) {
  bootTitle.textContent = title;
  bootMessage.textContent = message;
  bootOverlay.classList.toggle("hidden", hidden);
}

function setModeButtons() {
  for (const button of modeButtons) {
    button.classList.toggle("active", button.dataset.mode === activeMode);
  }
  modeValue.textContent = activeMode;
  doomInputRow.hidden = activeMode !== "doom";
}

function reportInput() {
  const keys = [...heldKeys].sort();
  keysValue.textContent = keys.length ? keys.join(" ") : "-";
  inputStatus.textContent = keys.length
    ? `held: ${keys.join(", ")}`
    : activeMode === "doom"
      ? "WASD move · Left/Right turn · Space fire · E use · Esc menu"
      : "Probe accepts keydown/keyup. Hold any arrow, WASD, Space, or Ctrl key.";
}

function preventableKey(event) {
  return ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "ControlLeft", "ControlRight"].includes(event.code);
}

function onKey(event, pressed) {
  const code = event.code || event.key;
  if (!code) return;
  if (event.target === canvas && preventableKey(event)) event.preventDefault();
  if (pressed) heldKeys.add(code); else heldKeys.delete(code);
  reportInput();
  if (probe && activeMode === "probe") probe.setKey(code, pressed);
  if (activeMode === "probe") {
    setProtocol(`${pressed ? "KEYDOWN" : "KEYUP"}|${code}`, `${pressed ? "down" : "up"} ${code}`);
  }
}

function startProbe() {
  setBoot("PROBE", "Animated canvas is visible; input events are live.", true);
  probe = new ProbeRenderer(canvas, (snapshot) => {
    frameValue.textContent = String(snapshot.frame);
    keysValue.textContent = snapshot.pressed.length ? snapshot.pressed.join(" ") : "-";
    if (snapshot.frame === 1) setTitle("running");
  });
  probe.start();
  probe.render();
  canvas.focus({ preventScroll: true });
}

async function startDoom() {
  setBoot("DOOM", "Loading pinned Chocolate Doom + Freedoom…");
  setTitle("loading engine");
  const search = new URLSearchParams(window.location.search);
  const useProjectorInput = search.get("bridge") === "1";
  const sound = search.get("sound");
  doom = new DoomHost({
    canvas,
    warp: parseWarp(window.location.search),
    sound: sound === "on" || (!useProjectorInput && sound !== "off"),
    onStatus(message, kind = "info") {
      if (doom?.started && kind !== "error") {
        // Chocolate Doom emits transient SDL/texture status strings while its
        // main loop is already running. Keep the stable protocol token
        // (DOOM_TITLE or DOOM_LEVEL) for Panorama, but retain the text in the
        // visible overlay for diagnostics.
        bootMessage.textContent = message;
        return;
      }
      setTitle(message);
      bootMessage.textContent = message;
      if (kind === "error") setBoot("DOOM ERROR", message);
    },
    onStarted({ warp }) {
      setProtocol(warp ? `DOOM_LEVEL|E${warp[0]}M${warp[1]}` : "DOOM_TITLE", warp ? `Doom E${warp[0]}M${warp[1]}` : "Doom title screen");
    },
    onExit() {
      projectorInput?.releaseAll();
      setBoot("DOOM", "Session ended. Reopen the projector to play again.");
      setProtocol("EXIT", "Doom exited");
    },
  });
  let starting = false;
  let startRequested = false;
  const play = async () => {
    if (starting || doom.started || !doom.ready) return;
    starting = true;
    wadInput.disabled = true;
    try {
      setProtocol("DOOM_START", "Doom starting");
      await doom.start(wadInput.files?.[0] || null);
      if (doom.started) setBoot("DOOM", "Running", true);
    } catch (error) {
      setBoot("DOOM ERROR", error?.message || String(error));
      setProtocol(`ERROR|${error?.message || error}`, "Doom error");
    } finally {
      starting = false;
      wadInput.disabled = doom.started;
    }
  };
  const projectorInput = useProjectorInput ? new ProjectorInput(canvas, {
    start() {
      startRequested = true;
      void play();
    },
    exit() {
      startRequested = false;
      setProtocol("EXIT", "Projector closed");
    },
    isPlaying() { return doom.started; },
  }) : null;
  if (projectorInput) {
    window.addEventListener("hashchange", (event) => {
      projectorInput.accept(new URL(event.newURL).hash);
    });
    window.addEventListener("pagehide", () => projectorInput.releaseAll());
    projectorInput.accept(window.location.hash);
  }
  try {
    await doom.loadEngine();
    setBoot("DOOM", useProjectorInput ? "Press F8 to start." : "Click the screen or press Enter to start.");
    frameValue.textContent = "ready";
    setProtocol("DOOM_READY", "Doom runtime ready");
    canvas.addEventListener("click", play);
    canvas.addEventListener("keydown", (event) => {
      if (event.code !== "Enter" || event.repeat || doom.started) return;
      event.preventDefault();
      event.stopPropagation();
      void play();
    });
    canvas.focus({ preventScroll: true });
    if (startRequested) void play();
  } catch (error) {
    setBoot("DOOM ERROR", error?.message || String(error));
    setTitle(error?.message || String(error), "doom");
  }
}

function switchMode(mode) {
  if (mode === activeMode) return;
  const url = new URL(window.location.href);
  url.searchParams.set("mode", mode);
  window.location.assign(url);
}

document.querySelector("#probe-mode").addEventListener("click", () => switchMode("probe"));
document.querySelector("#doom-mode").addEventListener("click", () => switchMode("doom"));
document.querySelector("#reset-button").addEventListener("click", () => {
  heldKeys.clear();
  reportInput();
  if (activeMode === "probe" && probe) {
    const snapshot = probe.reset();
    frameValue.textContent = String(snapshot.frame);
    setTitle("reset");
  } else if (doom) {
    window.location.reload();
  }
});

wadInput.addEventListener("change", () => {
  const file = wadInput.files?.[0] || null;
  wadName.textContent = file ? `${file.name} · browser memory only` : "Bundled Freedoom Phase 1 is the default.";
});

window.addEventListener("keydown", (event) => onKey(event, true), { capture: true });
window.addEventListener("keyup", (event) => onKey(event, false), { capture: true });
window.addEventListener("blur", () => {
  for (const code of [...heldKeys]) {
    heldKeys.delete(code);
    if (probe) probe.setKey(code, false);
  }
  reportInput();
});
window.addEventListener("pagehide", () => {
  // The Panorama side treats this exact token as a safe page-close signal.
  setProtocol("EXIT", "page hidden");
});

// Public, deliberately tiny hooks make an in-game HTMLTitle/host harness able
// to inspect the same status text without reaching into the renderer internals.
window.DeadlockDoomProjector = Object.freeze({
  get mode() { return activeMode; },
  get title() { return document.title; },
  get engineTitle() { return engineTitle; },
  reset() { document.querySelector("#reset-button").click(); },
  upstream: DOOM_UPSTREAM,
});

setModeButtons();
reportInput();
setProtocol("READY", `${activeMode.toUpperCase()} page ready`);
if (activeMode === "doom") void startDoom();
else startProbe();
