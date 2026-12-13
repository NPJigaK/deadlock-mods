// Composite headwear at native resolution. Coordinates refer to output pixels.
// A boundary can be a constant or a polyline with horizontal ends.
function sample(line, x) {
  if (typeof line === 'number') return line;
  if (x <= line[0][0]) return line[0][1];
  for (let i = 1; i < line.length; i++) {
    const [left, a] = line[i - 1];
    const [right, b] = line[i];
    if (x <= right) return a + (b - a) * (x - left) / (right - left);
  }
  return line.at(-1)[1];
}

function smooth(t) {
  return t >= 1 ? 1 : t <= 0 ? 0 : t * t * (3 - 2 * t);
}

// Interpolate in premultiplied RGBA. Only "over" preserves the underlying
// portrait through transparent artwork. "replace" can remove an old hat.
function blend(dst, i, src, j, amount, over = false) {
  if (amount <= 0) return;
  if (!over && amount >= 1) {
    dst.writeUInt32LE(src.readUInt32LE(j), i);
    return;
  }
  const a = src[j + 3] * amount;
  if (over && !a) return;
  const b = dst[i + 3] * (1 - (over ? a / 255 : amount));
  for (let c = 0; c < 3; c++) {
    dst[i + c] = a + b ? Math.round((a * src[j + c] + b * dst[i + c]) / (a + b)) : 0;
  }
  dst[i + 3] = Math.min(255, Math.round(a + b));
}

const empty = Buffer.alloc(4);

function applyLayer(stock, output, [width, height], layer, readArt, reserved) {
  const {
    mode = 'replace', fit = [width, height, 0, 0], x: [left, right] = [0, width],
    top = -64, cut, shiftY = 0, transition = 3, edge = 0, alphaMin = 7,
  } = layer;
  if (!['replace', 'over', 'clear', 'stock', 'matte'].includes(mode)) {
    throw new Error('Unknown layer mode ' + mode);
  }
  const [w, h, dx, dy] = fit;
  const art = mode === 'replace' || mode === 'over' ? readArt(w, h) : null;
  for (let x = left; x < right; x++) {
    const lower = sample(cut, x);
    const upper = sample(top, x);
    const feather = sample(transition, x);
    const side = edge ? smooth((x - left + 0.5) / edge) * smooth((right - 0.5 - x) / edge) : 1;
    const sx = x - dx;
    const offset = dy + Math.round(sample(shiftY, x));
    const start = Math.max(0, Math.floor(upper - feather));
    for (let y = start; y < Math.min(height, lower + feather); y++) {
      if (reserved[y * width + x]) continue;
      const amount = side * smooth(0.5 + 0.5 * (lower - y) / feather)
                          * smooth(0.5 + 0.5 * (y - upper) / feather);
      const i = (y * width + x) * 4;
      const sy = y - offset;
      if (mode === 'matte') {
        if (output[i + 3] <= alphaMin) blend(output, i, empty, 0, amount);
      } else if (mode === 'stock') {
        blend(output, i, stock, i, amount);
      } else if (mode === 'clear' || sx < 0 || sx >= w || sy < 0 || sy >= h) {
        if (mode !== 'over') blend(output, i, empty, 0, amount);
      } else {
        const j = (sy * w + sx) * 4;
        if (alphaMin && art[j + 3] <= alphaMin) {
          if (mode !== 'over') blend(output, i, empty, 0, amount);
        } else {
          blend(output, i, art, j, amount, mode === 'over');
        }
      }
    }
  }
}

// Keep even the soft edge of a brim out of the original face. A lock over
// empty background can indicate that a stock portrait has been reframed.
function featureMask(stock, [width, height], locks) {
  const mask = new Uint8Array(width * height);
  for (const [name, [x1, y1, x2, y2]] of Object.entries(locks)) {
    if (![x1, y1, x2, y2].every(Number.isInteger) ||
        !(0 <= x1 && x1 < x2 && x2 <= width && 0 <= y1 && y1 < y2 && y2 <= height)) {
      throw new Error('Invalid feature bounds for ' + name);
    }
    let visible = 0;
    for (let y = y1; y < y2; y++) {
      mask.fill(1, y * width + x1, y * width + x2);
      for (let x = x1; x < x2; x++) {
        const i = (y * width + x) * 4;
        if (stock[i + 3] > 128) visible++;
      }
    }
    if (visible < 10) throw new Error('Too few visible pixels in ' + name);
  }
  return mask;
}

export function checkFeatures(stock, output, [width], locks) {
  for (const [name, [x1, y1, x2, y2]] of Object.entries(locks)) {
    for (let y = y1; y < y2; y++) {
      for (let x = x1; x < x2; x++) {
        const i = (y * width + x) * 4;
        if (stock.readUInt32LE(i) !== output.readUInt32LE(i)) {
          throw new Error(`Changed protected feature ${name} at (${x}, ${y})`);
        }
      }
    }
  }
}

export function compose(stock, size, { layers, locks }, readArt) {
  const output = Buffer.from(stock);
  const reserved = featureMask(stock, size, locks);
  for (const layer of layers) applyLayer(stock, output, size, layer, readArt, reserved);
  checkFeatures(stock, output, size, locks);

  // A transparent painting can erase the original hat and still differ from
  // stock. Require visible new color or increased coverage after all layers.
  for (let i = 0; i < output.length; i += 4) {
    if (output[i + 3] <= 128) continue;
    if (output[i + 3] > stock[i + 3] || output.readUIntLE(i, 3) !== stock.readUIntLE(i, 3)) {
      return output;
    }
  }
  throw new Error('No visible artwork remains on the card');
}
