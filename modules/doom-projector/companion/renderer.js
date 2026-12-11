import { DoomHost } from "/doom-host.js";

const canvas = document.querySelector("#canvas");
const out = document.createElement("canvas");
out.width = 400;
out.height = 300;
const ctx = out.getContext("2d", {alpha: false, willReadFrequently: true});
const surface = canvas.getContext("2d", {willReadFrequently: true});
const renderPath = location.hash.slice(1);
const controls = {
  forward: ["w", "KeyW", 87],
  back: ["s", "KeyS", 83],
  left: ["ArrowLeft", "ArrowLeft", 37],
  right: ["ArrowRight", "ArrowRight", 39],
  "strafe-left": ["a", "KeyA", 65],
  "strafe-right": ["d", "KeyD", 68],
  fire: [" ", "Space", 32],
  use: ["e", "KeyE", 69],
};
const held = new Map();
let copiedAt = -Infinity;

// Capture directly as SDL presents a software frame. Reading the canvas
// out of phase can otherwise see a blank intermediate surface.
const putImageData = surface.putImageData.bind(surface);
surface.putImageData = (pixels, x, y) => {
  putImageData(pixels, x, y);
  const now = performance.now();
  if (now - copiedAt < 100) return;
  const data = pixels.data;
  for (let i = 0; i < data.length; i += 3136) {
    if (data[i] || data[i + 1] || data[i + 2]) {
      ctx.drawImage(canvas, 0, 0, out.width, out.height);
      copiedAt = now;
      break;
    }
  }
};

function event(type, [key, code, keyCode]) {
  const keyboard = new KeyboardEvent(type, {key, code, keyCode, which: keyCode, bubbles: true});
  canvas.dispatchEvent(keyboard);
}

function press(action) {
  const key = controls[action];
  if (!key) return;
  if (held.has(action)) clearTimeout(held.get(action));
  else event("keydown", key);
  held.set(action, setTimeout(() => {
    event("keyup", key);
    held.delete(action);
  }, 115));
}

async function frame() {
  try {
    if (!Number.isFinite(copiedAt)) return;
    const jpeg = await new Promise(resolve => out.toBlob(resolve, "image/jpeg", 0.85));
    const response = await fetch(renderPath, {method: "POST", body: jpeg});
    if (response.ok) {
      const inputs = await response.json();
      for (const action of inputs) press(action);
    }
  } finally {
    setTimeout(frame, 105);
  }
}

const doom = new DoomHost({canvas, warp: ["1", "1"], sound: false, onStatus: (message, kind) => {
  if (kind === "error") console.error(message);
}});
await doom.loadEngine();
await doom.start();
// SDL's first paint is scheduled after callMain() hands control back to the browser.
requestAnimationFrame(() => requestAnimationFrame(frame));
