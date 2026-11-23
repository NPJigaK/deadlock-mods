const WIDTH = 320;
const HEIGHT = 200;

const PALETTE = {
  bg: "#090b10",
  grid: "#1c2430",
  red: "#d8343e",
  brightRed: "#ff6262",
  gold: "#ffb347",
  pale: "#edf2ff",
  muted: "#78869a",
  good: "#62e6a4",
};

function finiteNow() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function drawText(ctx, text, x, y, color = PALETTE.pale, size = 8) {
  ctx.fillStyle = color;
  ctx.font = `${size}px monospace`;
  ctx.fillText(text, x, y);
}

export class ProbeRenderer {
  constructor(canvas, onFrame = () => {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    if (!this.ctx) throw new Error("2D canvas context is unavailable");
    this.onFrame = onFrame;
    this.frame = 0;
    this.startedAt = finiteNow();
    this.pressed = new Set();
    this.running = false;
    this.raf = null;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.startedAt = finiteNow();
    this.schedule();
  }

  stop() {
    this.running = false;
    if (this.raf !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.raf);
    }
    this.raf = null;
  }

  reset() {
    this.frame = 0;
    this.startedAt = finiteNow();
    this.pressed.clear();
    this.render();
    return this.snapshot();
  }

  setKey(code, pressed) {
    if (pressed) this.pressed.add(code);
    else this.pressed.delete(code);
    this.render();
  }

  snapshot() {
    return {
      frame: this.frame,
      elapsedMs: Math.max(0, finiteNow() - this.startedAt),
      pressed: [...this.pressed].sort(),
      width: this.canvas.width,
      height: this.canvas.height,
    };
  }

  schedule() {
    const tick = () => {
      if (!this.running) return;
      this.frame += 1;
      this.render();
      this.raf = typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(tick)
        : setTimeout(tick, 1000 / 35);
    };
    this.raf = typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(tick)
      : setTimeout(tick, 1000 / 35);
  }

  render() {
    const ctx = this.ctx;
    const t = this.frame;
    ctx.fillStyle = PALETTE.bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.strokeStyle = PALETTE.grid;
    ctx.lineWidth = 1;
    for (let x = 0; x <= WIDTH; x += 16) {
      ctx.beginPath(); ctx.moveTo(x + .5, 28); ctx.lineTo(x + .5, HEIGHT - 18); ctx.stroke();
    }
    for (let y = 28; y <= HEIGHT - 18; y += 16) {
      ctx.beginPath(); ctx.moveTo(0, y + .5); ctx.lineTo(WIDTH, y + .5); ctx.stroke();
    }

    ctx.fillStyle = PALETTE.red;
    ctx.fillRect(0, 0, WIDTH, 4);
    drawText(ctx, "DEADLOCK // DOOM PROJECTOR", 9, 20, PALETTE.pale, 10);
    drawText(ctx, "SOURCE 2 HTML PANEL CANARY", 205, 20, PALETTE.gold, 6);

    const sweep = (t * 3) % (HEIGHT - 54) + 30;
    ctx.fillStyle = `${PALETTE.red}55`;
    ctx.fillRect(0, sweep, WIDTH, 2);

    const cx = 160 + Math.sin(t / 18) * 52;
    const cy = 103 + Math.cos(t / 27) * 21;
    ctx.strokeStyle = PALETTE.brightRed;
    ctx.beginPath(); ctx.moveTo(cx - 14, cy); ctx.lineTo(cx + 14, cy); ctx.moveTo(cx, cy - 14); ctx.lineTo(cx, cy + 14); ctx.stroke();
    ctx.fillStyle = PALETTE.gold;
    ctx.fillRect(cx - 2, cy - 2, 4, 4);

    const keyText = this.pressed.size ? [...this.pressed].sort().join(" ") : "NONE";
    drawText(ctx, `INPUT: ${keyText}`, 9, 187, this.pressed.size ? PALETTE.good : PALETTE.muted, 8);
    drawText(ctx, `FRAME ${String(t).padStart(6, "0")}`, 236, 187, PALETTE.muted, 8);

    // The callback is deliberately after painting: a title/status bridge can
    // observe a frame that is already visible to the HTML panel compositor.
    this.onFrame(this.snapshot());
  }
}

export { WIDTH as PROBE_WIDTH, HEIGHT as PROBE_HEIGHT };
