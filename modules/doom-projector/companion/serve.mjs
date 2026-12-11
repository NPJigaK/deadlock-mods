import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, mkdtemp, realpath, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const directory = dirname(fileURLToPath(import.meta.url));
const web = resolve(directory, "../web");
const host = "127.0.0.1";
const port = 18676;
const origin = `http://${host}:${port}`;
const edge = process.env.DOOM_PROJECTOR_EDGE ||
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const renderPath = "/render/" + randomBytes(16).toString("hex");
const assets = new Map([
  ["/renderer.html", [join(directory, "renderer.html"), "text/html; charset=utf-8"]],
  ["/renderer.js", [join(directory, "renderer.js"), "text/javascript; charset=utf-8"]],
  ["/doom-host.js", [join(web, "doom-host.js"), "text/javascript; charset=utf-8"]],
  ["/assets/doom/websockets-doom.js", [join(web, "assets/doom/websockets-doom.js"), "text/javascript; charset=utf-8"]],
  ["/assets/doom/websockets-doom.wasm", [join(web, "assets/doom/websockets-doom.wasm"), "application/wasm"]],
  ["/assets/doom/freedoom1.wad", [join(web, "assets/doom/freedoom1.wad"), "application/octet-stream"]],
  ["/assets/doom/default.cfg", [join(web, "assets/doom/default.cfg"), "text/plain; charset=utf-8"]],
]);
const actions = new Set(["forward", "back", "left", "right", "strafe-left", "strafe-right", "fire", "use", "start"]);

let latest = null;
let frames = 0;
let sequence = 0;
const pending = [];

function send(response, status, type, body = "") {
  response.writeHead(status, {
    "Content-Type": type,
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  response.end(body);
}

async function handle(request, response) {
  if (request.headers.host !== `${host}:${port}` || request.headers["sec-fetch-site"] === "cross-site") {
    return send(response, 403, "text/plain", "Use the loopback origin");
  }
  const url = new URL(request.url, origin);
  if (request.method === "POST" && url.pathname === renderPath) {
    const length = Number(request.headers["content-length"]);
    if (request.headers["content-type"] !== "image/jpeg" || !Number.isSafeInteger(length) || length < 4 || length > 300000) {
      return send(response, 400, "text/plain", "Expected a JPEG under 300000 bytes");
    }
    const pieces = [];
    for await (const chunk of request) pieces.push(chunk);
    const image = Buffer.concat(pieces);
    if (image.length !== length || image.readUInt16BE(0) !== 0xffd8 || image.readUInt16BE(length - 2) !== 0xffd9) {
      return send(response, 400, "text/plain", "Invalid JPEG");
    }
    latest = image;
    frames++;
    return send(response, 200, "application/json", JSON.stringify(pending.splice(0)));
  }
  if (request.method !== "GET") return send(response, 405, "text/plain");

  if (url.pathname === "/frame.jpg") {
    const seq = Number(url.searchParams.get("seq"));
    const action = url.searchParams.get("action");
    if (latest && Number.isSafeInteger(seq) && seq > sequence && actions.has(action)) {
      sequence = seq;
      // Every frame request can repeat the last input. Apply each sequence once.
      if (pending.length < 32 && action !== "start") pending.push(action);
    }
    return latest ? send(response, 200, "image/jpeg", latest) :
      send(response, 503, "text/plain", "Freedoom is starting");
  }
  if (url.pathname === "/status") {
    return send(response, 200, "application/json", JSON.stringify({ready: !!latest, frames, sequence}));
  }
  const asset = assets.get(url.pathname);
  if (!asset) return send(response, 404, "text/plain");
  const body = createReadStream(asset[0]);
  body.once("open", () => {
    response.writeHead(200, {"Content-Type": asset[1], "Cache-Control": "no-store"});
    body.pipe(response);
  });
  body.once("error", () => {
    if (response.headersSent) response.destroy();
    else send(response, 404, "text/plain", "Renderer asset is missing");
  });
  response.once("close", () => body.destroy());
}

await access(edge);
await Promise.all(Array.from(assets.values(), ([path]) => access(path)));
const tempRoot = await realpath(tmpdir());
const profile = await mkdtemp(join(tempRoot, "doom-projector-companion-"));
const server = createServer((req, res) => handle(req, res).catch(() => {
  if (res.headersSent) res.destroy();
  else send(res, 400, "text/plain", "Invalid request");
}));
let browser;
let stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  server.close();
  server.closeAllConnections();
  if (browser?.pid && browser.exitCode === null) {
    if (process.platform === "win32") {
      spawnSync("taskkill.exe", ["/PID", String(browser.pid), "/T", "/F"], {windowsHide: true, stdio: "ignore"});
    } else {
      browser.kill();
    }
  }
  const resolvedProfile = await realpath(profile).catch(() => null);
  if (resolvedProfile && dirname(resolvedProfile) === tempRoot &&
      basename(resolvedProfile).startsWith("doom-projector-companion-")) {
    await rm(resolvedProfile, {recursive: true, force: true, maxRetries: 5, retryDelay: 250})
      .catch(error => console.error(`Could not remove renderer profile: ${error.message}`));
  }
}

process.once("SIGINT", () => void stop(0));
process.once("SIGTERM", () => void stop(0));
server.once("error", error => {
  console.error(error.message);
  void stop(1);
});
server.listen(port, host, () => {
  console.log(`Freedoom companion at ${origin}/frame.jpg (status ${origin}/status)`);
  browser = spawn(edge, [
    "--headless=new",
    "--use-angle=swiftshader",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--window-size=640,480",
    `--user-data-dir=${profile}`,
    `${origin}/renderer.html#${renderPath}`,
  ], {windowsHide: true, stdio: "ignore"});
  browser.once("error", error => {
    console.error(error.message);
    void stop(1);
  });
  browser.once("exit", () => {
    if (!stopping) console.error("The Freedoom renderer exited");
    void stop(1);
  });
});
