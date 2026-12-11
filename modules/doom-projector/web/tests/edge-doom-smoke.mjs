import assert from "node:assert/strict";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawn } from "node:child_process";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function freePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function waitFor(check, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(250);
  }
  throw new Error(`${label} timed out${lastError ? `: ${lastError.message}` : ""}`);
}

async function waitHttp(url, timeoutMs = 10000) {
  await waitFor(async () => {
    try {
      const response = await fetch(url);
      return response.ok;
    } catch (_) {
      return false;
    }
  }, timeoutMs, `HTTP server ${url}`);
}

function edgeProcessesForProfile(profile) {
  const escaped = profile.replace(/'/g, "''");
  const command = `$needle='${escaped}'; Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($needle) } | ForEach-Object { \"$($_.ProcessId),$($_.ParentProcessId)\" }`;
  try {
    const output = execFileSync("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", ["-NoProfile", "-Command", command], {encoding: "utf8"});
    return output.trim().split(/\r?\n/).filter(Boolean).map((line) => {
      const [pid, parentPid] = line.split(",").map(Number);
      return {pid, parentPid};
    }).filter((entry) => Number.isInteger(entry.pid));
  } catch (_) {
    return [];
  }
}

function startProcess(command, args) {
  const child = spawn(command, args, {
    cwd: webRoot,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += String(chunk); });
  child.stderr.on("data", (chunk) => { stderr += String(chunk); });
  child.debugOutput = () => ({stdout: stdout.slice(-4000), stderr: stderr.slice(-4000)});
  return child;
}

async function stopProcess(child, profile = null) {
  if (!child) return;
  if (profile) {
    const processes = edgeProcessesForProfile(profile);
    const ids = new Set(processes.map((entry) => entry.pid));
    const roots = processes.filter((entry) => !ids.has(entry.parentPid));
    for (const entry of (roots.length ? roots : processes)) {
      try {
        execFileSync("C:\\Windows\\System32\\taskkill.exe", ["/PID", String(entry.pid), "/T", "/F"], {
          windowsHide: true,
          stdio: "ignore",
        });
      } catch (_) {}
    }
  }
  const pid = child.pid;
  if (pid) {
    // Edge starts renderer children. Terminate only the exact process tree
    // created by this isolated smoke, never a pre-existing browser.
    try {
      execFileSync("C:\\Windows\\System32\\taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
    } catch (_) {
      // The process may have exited between the child kill and taskkill.
    }
  }
  if (child.exitCode === null) child.kill();
  await sleep(800);
}

class Cdp {
  constructor(url) {
    this.url = url;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    this.socket = new WebSocket(this.url);
    this.socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id && this.pending.has(message.id)) {
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
      } else if (message.method) {
        this.events.push(message);
      }
    });
    await new Promise((resolve, reject) => {
      this.socket.addEventListener("open", resolve, {once: true});
      this.socket.addEventListener("error", () => reject(new Error("CDP WebSocket error")), {once: true});
    });
  }

  call(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {resolve, reject});
      this.socket.send(JSON.stringify({id, method, params}));
    });
  }

  async evaluate(expression) {
    const result = await this.call("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: false,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || "Runtime.evaluate failed");
    }
    return result.result?.value;
  }

  close() {
    try { this.socket.close(); } catch (_) {}
  }
}

async function cdpPage(port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((entry) => entry.type === "page");
  if (!page?.webSocketDebuggerUrl) throw new Error("Edge did not expose a page target");
  const cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.call("Runtime.enable");
  await cdp.call("Page.enable");
  return cdp;
}

async function cdpBrowser(port) {
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  if (!version.webSocketDebuggerUrl) throw new Error("Edge did not expose a browser target");
  const cdp = new Cdp(version.webSocketDebuggerUrl);
  await cdp.connect();
  return cdp;
}

async function pageSnapshot(cdp) {
  return cdp.evaluate(`(() => {
    const canvas = document.querySelector('[data-projector-canvas="projected-screen"]');
    const ctx = canvas && canvas.getContext('2d');
    let nonBlack = 0;
    let colored = 0;
    if (ctx && canvas.width && canvas.height) {
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < pixels.length; i += 16) {
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2], a = pixels[i + 3];
        if (a && (r || g || b)) nonBlack += 1;
        if (a && (r > 100 || g > 100 || b > 100)) colored += 1;
      }
    }
    return {
      title: document.title,
      engineTitle: window.DeadlockDoomProjector?.engineTitle || "",
      readyState: document.readyState,
      mode: window.DeadlockDoomProjector?.mode || null,
      calledRun: Boolean(window.Module?.calledRun),
      canvas: canvas ? {width: canvas.width, height: canvas.height, nonBlack, colored} : null,
      boot: document.querySelector('#boot-message')?.textContent || '',
      fs: window.Module?.FS ? window.Module.FS.readdir('/').filter((name) => /wad|cfg/i.test(name)) : [],
    };
  })()`);
}

async function navigate(cdp, url) {
  await cdp.call("Page.navigate", {url});
  await waitFor(async () => (await cdp.evaluate("document.readyState")) === "complete", 15000, "page load");
}

async function sendKey(cdp, key, code, windowsVirtualKeyCode, holdMs = 30) {
  const event = { key, code, windowsVirtualKeyCode };
  await cdp.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
  await sleep(holdMs);
  await cdp.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

async function sendProjectorInput(cdp, url, sequence, action) {
  // Navigate exactly as Panorama's HTML control does. A fragment update
  // should preserve the document and end up on its hashchange listener.
  await cdp.call("Page.navigate", { url: `${url}#dp=${sequence},${action}` });
}

async function gameplayPixels(cdp) {
  return cdp.evaluate(`(() => {
    const canvas = document.querySelector('#canvas');
    const context = canvas.getContext('2d');
    const upperView = context.getImageData(40, 35, 703, 191);
    const signature = (x, y, width, height) => {
      const pixels = context.getImageData(x, y, width, height).data;
      return pixels.reduce((hash, channel) => Math.imul(hash ^ channel, 16777619), 2166136261);
    };
    return {
      // Sample across the upper view, which excludes the weapon bob.
      // Animated textures may change a few samples even while stationary.
      world: Array.from({ length: 40 * 20 }, (_, index) => {
        const x = index % 40 * 18;
        const y = Math.floor(index / 40) * 10;
        const offset = (y * upperView.width + x) * 4;
        const pixels = upperView.data;
        return pixels[offset] << 16 | pixels[offset + 1] << 8 | pixels[offset + 2];
      }),
      // The lower-left ammo rectangle excludes the animated face.
      ammo: signature(64, 509, 52, 62),
    };
  })()`);
}

function frameDifference(before, after) {
  return before.world.filter((pixel, index) => pixel !== after.world[index]).length / before.world.length;
}

const httpPort = await freePort();
const cdpPort = await freePort();
const profile = await mkdtemp(join(tmpdir(), "doom-projector-edge-"));
const server = startProcess("python", ["-m", "http.server", String(httpPort), "--bind", "127.0.0.1", "--directory", webRoot]);
let browser = null;
let cdp = null;
let browserCdp = null;

try {
  const base = `http://127.0.0.1:${httpPort}/index.html`;
  await waitHttp(`${base}?mode=probe&view=screen`);
  browser = startProcess(edge, [
    "--headless=new",
    "--use-angle=swiftshader",
    "--no-sandbox",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--remote-allow-origins=*",
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${profile}`,
    "--window-size=640,400",
    `${base}?mode=probe&view=screen`,
  ]);
  await waitHttp(`http://127.0.0.1:${cdpPort}/json/version`, 20000);
  browserCdp = await cdpBrowser(cdpPort);
  cdp = await cdpPage(cdpPort);

  const ready = await waitFor(async () => {
    const snapshot = await pageSnapshot(cdp);
    return snapshot.mode === "probe" && (snapshot.title === "DOOM_PROJECTOR|READY" || snapshot.title.startsWith("DOOM_PROJECTOR|")) ? snapshot : false;
  }, 15000, "probe title protocol");
  await sleep(600);
  const probe = await pageSnapshot(cdp);
  assert.equal(ready.mode, "probe");
  assert.equal(probe.mode, "probe");
  assert.ok(probe.canvas.width === 320 && probe.canvas.height === 200, `probe canvas size unexpected: ${JSON.stringify(probe.canvas)}`);
  assert.ok(probe.canvas.nonBlack > 100, `probe canvas is blank: ${JSON.stringify(probe.canvas)}`);
  await cdp.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', {code:'KeyW', key:'w', bubbles:true})); 'keydown'");
  const keyDown = await cdp.evaluate("document.title");
  assert.equal(keyDown, "DOOM_PROJECTOR|KEYDOWN|KeyW");
  await cdp.evaluate("window.dispatchEvent(new KeyboardEvent('keyup', {code:'KeyW', key:'w', bubbles:true})); 'keyup'");
  assert.equal(await cdp.evaluate("document.title"), "DOOM_PROJECTOR|KEYUP|KeyW");
  console.log(JSON.stringify({probeReady: ready, probeFrame: probe, keyDown, keyUp: await cdp.evaluate("document.title")}, null, 2));

  await navigate(cdp, `${base}?mode=doom&view=screen`);
  const doomReady = await waitFor(async () => {
    const snapshot = await pageSnapshot(cdp);
    return snapshot.title === "DOOM_PROJECTOR|DOOM_READY" ? snapshot : false;
  }, 45000, "Doom runtime ready");
  assert.ok(doomReady.fs.includes("freedoom1.wad"), `Freedoom was not mounted: ${JSON.stringify(doomReady)}`);
  await cdp.evaluate("setTimeout(() => document.querySelector('[data-projector-canvas=\\\"projected-screen\\\"]').click(), 0); 'scheduled'");
  let doomTitle;
  try {
    doomTitle = await waitFor(async () => {
      const snapshot = await pageSnapshot(cdp);
      return snapshot.title === "DOOM_PROJECTOR|DOOM_TITLE" && snapshot.calledRun ? snapshot : false;
    }, 30000, "Doom title screen");
  } catch (error) {
    console.error("Doom title snapshot", JSON.stringify(await pageSnapshot(cdp), null, 2));
    throw error;
  }
  await sleep(1200);
  const titleScreen = await pageSnapshot(cdp);
  assert.ok(titleScreen.canvas?.width > 0 && titleScreen.canvas?.height > 0, `Doom canvas did not initialize: ${JSON.stringify(titleScreen)}`);
  assert.ok(titleScreen.canvas.nonBlack > 100, `Doom title screen is blank: ${JSON.stringify(titleScreen)}`);
  console.log(JSON.stringify({doomReady, doomTitle, titleScreen}, null, 2));

  const bridgePage = `${base}?mode=doom&view=screen&warp=1,1&bridge=1`;
  await navigate(cdp, bridgePage);
  const levelReady = await waitFor(async () => {
    const snapshot = await pageSnapshot(cdp);
    return snapshot.title === "DOOM_PROJECTOR|DOOM_READY" ? snapshot : false;
  }, 45000, "Doom level runtime ready");
  assert.ok(levelReady.fs.includes("freedoom1.wad"), `Freedoom level WAD was not mounted: ${JSON.stringify(levelReady)}`);
  const documentTimeOrigin = await cdp.evaluate("performance.timeOrigin");
  assert.equal(await cdp.evaluate("navigator.userActivation.hasBeenActive"), false);
  await sendProjectorInput(cdp, bridgePage, 1, "start");
  let level;
  try {
    level = await waitFor(async () => {
      const snapshot = await pageSnapshot(cdp);
      return snapshot.title === "DOOM_PROJECTOR|DOOM_LEVEL|E1M1" && snapshot.calledRun ? snapshot : false;
    }, 30000, "Doom E1M1 launch");
  } catch (error) {
    console.error("Doom level snapshot", JSON.stringify(await pageSnapshot(cdp), null, 2));
    throw error;
  }
  await sleep(1500);
  const levelScreen = await pageSnapshot(cdp);
  assert.ok(levelScreen.canvas.nonBlack > 100, `Doom E1M1 canvas is blank: ${JSON.stringify(levelScreen)}`);
  assert.equal(await cdp.evaluate("navigator.userActivation.hasBeenActive"), false, "fragment start used a browser gesture");
  assert.equal(await cdp.evaluate("performance.timeOrigin"), documentTimeOrigin, "start replaced the document");
  console.log(JSON.stringify({levelReady, level, levelScreen}, null, 2));

  const fillsViewport = await cdp.evaluate(`(() => {
    const bounds = document.querySelector('#canvas').getBoundingClientRect();
    return bounds.x === 0 && bounds.y === 0 &&
      bounds.width === innerWidth && bounds.height === innerHeight;
  })()`);
  assert.ok(fillsViewport, "the Doom canvas must fill the in-world HTML viewport");

  const baseline = await gameplayPixels(cdp);
  await sleep(300);
  const still = await gameplayPixels(cdp);
  const idleDifference = frameDifference(baseline, still);
  assert.ok(idleDifference < 0.1, `the world changed substantially before gameplay input (${idleDifference})`);
  await sendProjectorInput(cdp, bridgePage, 2, "forward");
  await sleep(1000);
  const afterMove = await gameplayPixels(cdp);
  assert.ok(frameDifference(still, afterMove) > 0.2, "W did not move the rendered world");
  assert.equal(afterMove.ammo, baseline.ammo, "moving changed the ammo rectangle");
  assert.equal(await cdp.evaluate("document.querySelector('#keys-value').textContent"), "-", "the release did not reach the page");
  await sendProjectorInput(cdp, bridgePage, 3, "right");
  await sleep(300);
  const afterTurn = await gameplayPixels(cdp);
  assert.ok(frameDifference(afterTurn, afterMove) > 0.2, "Right Arrow did not turn the rendered world");
  await sendProjectorInput(cdp, bridgePage, 4, "fire");
  await sleep(500);
  const afterFire = await gameplayPixels(cdp);
  assert.notEqual(afterFire.ammo, afterTurn.ammo, "Space did not change the rendered ammo count");
  await sendProjectorInput(cdp, bridgePage, 3, "fire");
  await sleep(500);
  assert.equal((await gameplayPixels(cdp)).ammo, afterFire.ammo, "an older sequence fired another shot");
  assert.equal(await cdp.evaluate("performance.timeOrigin"), documentTimeOrigin, "a gameplay input replaced the document");
  console.log(JSON.stringify({
    gameplay: {
      idlePixelDifference: idleDifference,
      movementPixelDifference: frameDifference(still, afterMove),
      turningPixelDifference: frameDifference(afterMove, afterTurn),
      ammoChanged: afterFire.ammo !== afterTurn.ammo,
    },
  }, null, 2));

  await sendKey(cdp, "F10", "F10", 121);
  await sendKey(cdp, "y", "KeyY", 89);
  await waitFor(async () => (await cdp.evaluate("document.title")) === "DOOM_PROJECTOR|EXIT", 6000, "Doom quit");
  console.log("Doom quit emitted DOOM_PROJECTOR|EXIT");
} catch (error) {
  console.error(error.stack || error);
  console.error("browser debug", browser?.debugOutput?.());
  throw error;
} finally {
  try { await browserCdp?.call("Browser.close"); } catch (_) {}
  browserCdp?.close();
  cdp?.close();
  await stopProcess(browser, profile);
  await stopProcess(server);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      await rm(profile, {recursive: true, force: true});
      break;
    } catch (error) {
      if (attempt === 7) throw error;
      await sleep(500);
    }
  }
}
