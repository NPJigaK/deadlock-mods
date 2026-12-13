// Build optional painted top-bar cards from a local stock export and RGBA art.
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { compose } from './portrait_layers.mjs';

const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const fits = readJson(new URL('./portrait_fits.json', import.meta.url));
const states = ['normal', 'critical', 'gloat'];
const images = 'panorama/images/heroes';

export function planCards(inventory, hero) {
  const rows = new Map(inventory.map(row => [row.hero, row.cards]));
  if (rows.size !== inventory.length) throw new Error('Duplicate inventory hero');
  if (hero && !Object.hasOwn(fits, hero)) throw new Error('Unknown hero ' + hero);
  if (!hero && rows.size !== Object.keys(fits).length) throw new Error('Unexpected roster size');

  const plan = [];
  for (const [key, fit] of Object.entries(fits)) {
    if (hero && key !== hero) continue;
    for (const state of states) {
      const suffix = state === 'normal' ? '' : '_' + state;
      const stem = fit.stem + '_card' + suffix + '_psd';
      if (rows.get(key)?.[state] !== images + '/' + stem + '.vtex_c') {
        throw new Error(`Unexpected or missing card for ${key} ${state}`);
      }
      plan.push({ name: stem + '.png', size: fit.size, placement: fit[state] });
    }
  }
  return plan;
}

function ffmpeg(args, input) {
  const result = spawnSync('ffmpeg', [
    '-nostdin', '-v', 'error', '-filter_threads', '1', ...args, 'pipe:1',
  ], { input, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('FFmpeg failed. ' + result.stderr.toString().trim());
  return result.stdout;
}

function decode(path, width, height, allowResize) {
  const png = readFileSync(path);
  if (png.length < 26 || png.toString('hex', 0, 8) !== '89504e470d0a1a0a' || png[25] !== 6) {
    throw new Error('Expected RGBA PNG at ' + path);
  }
  const resize = png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height;
  if (resize && !allowResize) throw new Error('Wrong stock dimensions at ' + path);
  // Premultiply before scaling to avoid dark fringes along the foil silhouette.
  const scale = 'format=gbrap16le,premultiply=inplace=1,' +
    `scale=${width}:${height}:flags=lanczos+accurate_rnd,unpremultiply=inplace=1,format=rgba`;
  const pixels = ffmpeg([
    '-f', 'png_pipe', '-i', 'pipe:0', ...(resize ? ['-vf', scale] : []),
    '-pix_fmt', 'rgba', '-frames:v', '1', '-threads', '1', '-f', 'rawvideo',
  ], png);
  if (pixels.length !== width * height * 4) throw new Error('Invalid decoded size at ' + path);
  return pixels;
}

function render({ name, size, placement }, root, art) {
  const stock = decode(join(root, 'stock', images, name), ...size, false);
  const cache = new Map();
  const pixels = compose(stock, size, placement, (width, height) => {
    const key = width + 'x' + height;
    if (!cache.has(key)) cache.set(key, decode(join(art, name), width, height, true));
    return cache.get(key);
  });
  return ffmpeg([
    '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', size.join('x'), '-i', 'pipe:0',
    '-frames:v', '1', '-threads', '1', '-c:v', 'png', '-f', 'image2pipe',
  ], pixels);
}

export function build(root, art, output, hero) {
  if (lstatSync(output, { throwIfNoEntry: false })) throw new Error('Output must be a new directory');
  const plan = planCards(readJson(join(root, 'inventory.json')), hero);

  // All cards must pass the feature checks before creating a package input tree.
  const cards = new Map();
  for (const card of plan) {
    try {
      cards.set(card.name, render(card, root, art));
    } catch (error) {
      throw new Error(card.name + ' — ' + error.message, { cause: error });
    }
  }
  mkdirSync(dirname(output), { recursive: true });
  mkdirSync(output);
  mkdirSync(join(output, images), { recursive: true });
  for (const [name, png] of cards) writeFileSync(join(output, images, name), png, { flag: 'wx' });
  return cards.size;
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      options: {
        'inventory-root': { type: 'string' }, art: { type: 'string' },
        output: { type: 'string' }, hero: { type: 'string' },
      },
    });
    if (!values['inventory-root'] || !values.art || !values.output || values.hero === '') {
      throw new Error('Usage: node roster/painted_portraits.mjs --inventory-root DIR --art DIR --output DIR [--hero KEY]');
    }
    const count = build(values['inventory-root'], values.art, resolve(values.output), values.hero);
    console.log(`Wrote ${count} checked portraits to ${values.output}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
