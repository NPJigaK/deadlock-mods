export const DOOM_UPSTREAM = Object.freeze({
  repository: "https://github.com/danborden1/doom-web",
  commit: "e0ba81004e27e7d66141925dfebb091a558e2fe8",
  sourceRevision: "Saketh-Chandra/doom-wasm-pwa@a77edfd8bbc7",
  engineLicense: "GPL-2.0",
  freedoomLicense: "BSD-3-Clause",
});

export const DOOM_ASSETS = Object.freeze({
  script: "./assets/doom/websockets-doom.js",
  wasm: "./assets/doom/websockets-doom.wasm",
  wad: "./assets/doom/freedoom1.wad",
  config: "./assets/doom/default.cfg",
});

export function parseWarp(search = globalThis.location?.search || "") {
  const query = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const value = query.get("warp");
  if (!value) return null;
  const match = /^(\d{1,2}),(\d{1,2})$/.exec(value);
  return match ? [match[1], match[2]] : null;
}

function toAbsoluteUrl(path) {
  return new URL(path, document.baseURI).href;
}

async function fetchAsset(path) {
  const response = await fetch(toAbsoluteUrl(path));
  if (!response.ok) throw new Error(`Failed to load ${path} (HTTP ${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

function once(target, type, listener) {
  target.addEventListener(type, listener, { once: true });
}

export async function validateIwad(file) {
  if (!file) return null;
  if (!/\.wad$/i.test(file.name)) {
    throw new Error("Chocolate Doom mode accepts an IWAD .wad file; PK3 is not an IWAD");
  }
  const header = new TextDecoder().decode(new Uint8Array(await file.slice(0, 4).arrayBuffer()));
  if (header !== "IWAD") {
    throw new Error(`${file.name} is not an IWAD (expected an IWAD header)`);
  }
  return header;
}

export class DoomHost {
  constructor({ canvas, warp = null, sound = true, onStatus = () => {}, onStarted = () => {}, onExit = () => {} }) {
    this.canvas = canvas;
    this.warp = warp;
    this.sound = sound;
    this.onStatus = onStatus;
    this.onStarted = onStarted;
    this.onExit = onExit;
    this.module = null;
    this.ready = false;
    this.started = false;
    this.wadPath = "freedoom1.wad";
  }

  status(message, kind = "info") {
    this.onStatus(message, kind);
  }

  async start(wadFile) {
    if (this.started) return;
    if (!this.ready) throw new Error("Doom runtime is not ready yet");

    if (wadFile) {
      await validateIwad(wadFile);
      const bytes = new Uint8Array(await wadFile.arrayBuffer());
      const safeName = wadFile.name.replace(/[^A-Za-z0-9._-]/g, "_") || "user.wad";
      this.wadPath = `/user/${safeName}`;
      this.module.FS.writeFile(this.wadPath, bytes);
      this.status(`starting user WAD ${wadFile.name}`);
    } else {
      this.wadPath = "freedoom1.wad";
      this.status("starting bundled Freedoom Phase 1");
    }

    // The upstream config uses O/P for turning. Supply DOS scan codes for
    // Left/Right without modifying the verified upstream asset on disk.
    const config = this.module.FS.readFile("default.cfg", { encoding: "utf8" });
    const projectorConfig = config
      .replace(/^(key_left\s+)\d+/m, (_, key) => key + "75")
      .replace(/^(key_right\s+)\d+/m, (_, key) => key + "77");
    this.module.FS.writeFile("projector.cfg", projectorConfig);
    this.started = true;
    const args = [
      "-iwad", this.wadPath,
      "-window",
      "-nogui",
      "-nomusic",
      "-config", "projector.cfg",
      "-savedir", "/savefiles",
    ];
    if (Array.isArray(this.warp)) args.push("-warp", ...this.warp);
    if (!this.sound) args.push("-nosound");
    if (typeof window.callMain !== "function") {
      this.started = false;
      throw new Error("The pinned Emscripten bridge did not expose callMain");
    }
    this.canvas.focus();
    try {
      this.onStarted({wadPath: this.wadPath, warp: this.warp});
      window.callMain(args);
    } catch (error) {
      this.started = false;
      this.status(`Doom failed: ${error?.message || error}`, "error");
      throw error;
    }
  }

  async loadEngine() {
    if (this.module) return;
    this.status("loading pinned Chocolate Doom WASM…");

    const host = this;
    let resolveRuntime;
    let rejectRuntime;
    const runtimePromise = new Promise((resolve, reject) => {
      resolveRuntime = resolve;
      rejectRuntime = reject;
    });
    const module = {
      canvas: this.canvas,
      noInitialRun: true,
      locateFile(path, prefix) {
        if (path.endsWith(".wasm")) return toAbsoluteUrl(DOOM_ASSETS.wasm);
        return prefix + path;
      },
      print(text) { host.status(String(text)); },
      printErr(text) { host.status(String(text), "warn"); },
      setStatus(text) { if (text) host.status(`[engine] ${text}`, "engine"); },
      monitorRunDependencies(left) { host.status(`loading engine assets (${left} remaining)…`); },
      onRuntimeInitialized() {
        resolveRuntime();
      },
      onAbort(reason) {
        const error = new Error(`Doom runtime aborted: ${reason || "unknown reason"}`);
        host.status(error.message, "error");
        rejectRuntime(error);
      },
      onExit(status) {
        host.started = false;
        host.ready = false;
        host.onExit(status);
      },
    };
    this.module = module;
    window.Module = module;

    const scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = toAbsoluteUrl(DOOM_ASSETS.script);
      script.async = false;
      once(script, "load", resolve);
      once(script, "error", () => {
        const error = new Error("Failed to load the pinned Doom engine script");
        reject(error);
      });
      document.head.appendChild(script);
    });
    const [wad, config] = await Promise.all([
      fetchAsset(DOOM_ASSETS.wad),
      fetchAsset(DOOM_ASSETS.config),
      scriptPromise,
      runtimePromise,
    ]);
    module.FS.mkdir("/savefiles");
    module.FS.mkdir("/user");
    module.FS.writeFile("freedoom1.wad", wad, { canOwn: true });
    module.FS.writeFile("default.cfg", config, { canOwn: true });
    this.ready = true;
  }
}
