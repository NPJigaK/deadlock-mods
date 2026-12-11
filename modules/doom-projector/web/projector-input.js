const KEYS = Object.freeze({
  forward: ["w", "KeyW", 87],
  back: ["s", "KeyS", 83],
  left: ["ArrowLeft", "ArrowLeft", 37],
  right: ["ArrowRight", "ArrowRight", 39],
  "strafe-left": ["a", "KeyA", 65],
  "strafe-right": ["d", "KeyD", 68],
  fire: [" ", "Space", 32],
  use: ["e", "KeyE", 69],
});

export function parseProjectorInput(hash) {
  const match = /^#dp=([1-9]\d{0,15}),([a-z-]+)$/.exec(hash);
  if (!match) return null;
  const sequence = Number(match[1]);
  const action = match[2];
  if (!Number.isSafeInteger(sequence)) return null;
  if (action !== "start" && action !== "exit" && !Object.hasOwn(KEYS, action)) return null;
  return { sequence, action };
}

function dispatchKey(canvas, type, [key, code, keyCode]) {
  const event = new KeyboardEvent(type, { key, code, bubbles: true, cancelable: true });
  // SDL's Emscripten port consumes both the physical DOM code and the legacy
  // virtual-key fields. Synthetic KeyboardEvents otherwise report code 0.
  Object.defineProperties(event, {
    keyCode: { value: keyCode },
    which: { value: keyCode },
  });
  canvas.dispatchEvent(event);
}

export class ProjectorInput {
  constructor(canvas, { start, exit, isPlaying }) {
    this.canvas = canvas;
    this.start = start;
    this.exit = exit;
    this.isPlaying = isPlaying;
    this.lastSequence = 0;
    this.held = new Map();
  }

  accept(hash) {
    const command = parseProjectorInput(hash);
    if (!command || command.sequence <= this.lastSequence) return;
    this.lastSequence = command.sequence;
    if (command.action === "start") {
      this.start();
      return;
    }
    if (command.action === "exit") {
      this.releaseAll();
      this.exit();
      return;
    }
    if (!this.isPlaying()) return;
    this.pulse(command.action);
  }

  pulse(action) {
    const key = KEYS[action];
    const alreadyHeld = this.held.has(action);
    clearTimeout(this.held.get(action));
    // The native input callback supplies keydown only. Hold long enough for
    // multiple 35 Hz Doom tics and extend the hold when the callback repeats.
    const durationMs = action === "fire" || action === "use" ? 110 : 180;
    this.held.set(action, setTimeout(() => this.release(action), durationMs));
    if (!alreadyHeld) dispatchKey(this.canvas, "keydown", key);
  }

  release(action) {
    clearTimeout(this.held.get(action));
    this.held.delete(action);
    dispatchKey(this.canvas, "keyup", KEYS[action]);
  }

  releaseAll() {
    for (const action of this.held.keys()) this.release(action);
  }
}
