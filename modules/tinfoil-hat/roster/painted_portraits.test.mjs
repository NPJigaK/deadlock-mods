import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build, planCards } from './painted_portraits.mjs';
import { checkFeatures, compose } from './portrait_layers.mjs';

const fits = JSON.parse(readFileSync(new URL('./portrait_fits.json', import.meta.url), 'utf8'));
const solid = (width, height, rgba) => Buffer.alloc(width * height * 4, Buffer.from(rgba));
const red = [255, 0, 0, 255];
const blue = [0, 0, 255, 255];
const clear = [0, 0, 0, 0];
const pixel = (buffer, index) => [...buffer.subarray(index * 4, index * 4 + 4)];

function checkCurve(curve, min = -Infinity) {
  if (Number.isFinite(curve)) return assert.ok(curve >= min);
  assert.ok(Array.isArray(curve) && curve.length >= 2);
  let last = -Infinity;
  for (const [x, y] of curve) {
    assert.ok(Number.isInteger(x) && x > last && Number.isFinite(y) && y >= min);
    last = x;
  }
}

test('all three states cover the roster and keep the protected regions intact', () => {
  assert.equal(Object.keys(fits).length, 44);
  const stems = new Set();
  let regions = 0;
  let small = 0;
  for (const { stem, size, normal, critical, gloat } of Object.values(fits)) {
    assert.match(stem, /^[a-z0-9_]+$/);
    assert.ok(!stems.has(stem));
    stems.add(stem);
    assert.ok(['280x380', '240x320'].includes(size.join('x')));
    const [width, height] = size;
    const stock = solid(width, height, red);
    for (const card of [normal, critical, gloat]) {
      if (width === 240) small++;
      assert.ok(Object.keys(card.locks).length >= 2);
      regions += Object.keys(card.locks).length;
      for (const layer of card.layers) {
        checkCurve(layer.cut);
        checkCurve(layer.top ?? 0);
        checkCurve(layer.shiftY ?? 0);
        checkCurve(layer.transition ?? 3, 0.01);
        const [left, right] = layer.x ?? [0, width];
        assert.ok(Number.isInteger(left) && Number.isInteger(right) && 0 <= left && left < right && right <= width);
        if (layer.fit) {
          assert.equal(layer.fit.length, 4);
          assert.ok(layer.fit.every(Number.isInteger) && layer.fit[0] > 0 && layer.fit[1] > 0);
        }
      }
      const result = compose(stock, size, card, (w, h) => solid(w, h, blue));
      assert.ok(!result.equals(stock));
      for (const [x1, y1, x2, y2] of Object.values(card.locks)) {
        for (let y = y1; y < y2; y++) {
          const start = (y * width + x1) * 4;
          const end = (y * width + x2) * 4;
          assert.ok(result.subarray(start, end).equals(stock.subarray(start, end)));
        }
      }
    }
  }
  assert.equal(regions, 334);
  assert.equal(small, 9);
});

test('a sloped brim feathers into stock and respects a horizontal crop and vertical offset', () => {
  const stock = solid(4, 4, red);
  const layer = { x: [1, 4], cut: [[1, 1], [3, 3]], transition: 1, shiftY: 1 };
  const result = compose(stock, [4, 4], { layers: [layer], locks: {} }, () => solid(4, 4, blue));
  assert.deepEqual(pixel(result, 0), red);
  assert.deepEqual(pixel(result, 1), clear);
  assert.deepEqual(pixel(result, 5), [128, 0, 128, 255]);
  assert.deepEqual(pixel(result, 6), blue);
  assert.deepEqual(pixel(result, 9), red);
  assert.deepEqual(pixel(result, 11), blue);
  assert.deepEqual(pixel(stock, 5), red);
});

test('replacement, alpha compositing, matte cleanup and restored foreground stay distinct', () => {
  const stock = solid(5, 1, red);
  const layers = [
    { cut: 10, x: [0, 2], alphaMin: 0 },
    { cut: 10, x: [2, 5], mode: 'over' },
    { cut: 10, x: [1, 2], mode: 'matte', alphaMin: 128 },
    { cut: 10, x: [3, 5], mode: 'clear' },
    { cut: 10, x: [4, 5], mode: 'stock' },
  ];
  const art = [0, 0, 255, 128];
  const result = compose(stock, [5, 1], { layers, locks: {} }, () => solid(5, 1, art));
  assert.deepEqual(pixel(result, 0), art);
  assert.deepEqual(pixel(result, 1), clear);
  assert.deepEqual(pixel(result, 2), [127, 0, 128, 255]);
  assert.deepEqual(pixel(result, 3), clear);
  assert.deepEqual(pixel(result, 4), red);
});

test('a missing hat cannot pass by erasing stock or painting outside the final crop', () => {
  const stock = solid(5, 5, red);
  const card = { layers: [{ cut: 3, transition: 1 }], locks: {} };
  const draw = () => compose(stock, [5, 5], card, () => solid(5, 5, clear));
  assert.throws(draw, /No visible artwork/);
  card.layers.push({ mode: 'stock', cut: 10 });
  assert.throws(() => compose(stock, [5, 5], card, () => solid(5, 5, blue)), /No visible artwork/);
});

test('feature checks reject background, out-of-range locks and a one-channel change', () => {
  const locks = { eyes: [0, 0, 5, 2] };
  const stock = solid(5, 2, red);
  const result = Buffer.from(stock);
  result[39]--;
  assert.throws(() => checkFeatures(stock, result, [5, 2], locks), /eyes at \(4, 1\)/);
  assert.throws(() => compose(Buffer.alloc(40), [5, 2], { layers: [], locks }), /Too few visible/);
  assert.throws(() => compose(stock, [5, 2], { layers: [], locks: { eyes: [-1, 0, 4, 2] } }), /bounds/);
});

test('a partial build checks the card paths and never reuses an existing output directory', () => {
  const hero = 'hero_krill';
  const cards = {
    normal: 'panorama/images/heroes/digger_card_psd.vtex_c',
    critical: 'panorama/images/heroes/digger_card_critical_psd.vtex_c',
    gloat: 'panorama/images/heroes/digger_card_gloat_psd.vtex_c',
  };
  const rows = [{ hero, cards }];
  assert.equal(planCards(rows, hero).length, 3);
  assert.throws(() => planCards(rows), /roster size/);
  assert.throws(() => planCards(rows, 'hero_unknown'), /Unknown hero/);
  assert.throws(() => planCards([...rows, ...rows], hero), /Duplicate/);
  cards.gloat = cards.normal;
  assert.throws(() => planCards(rows, hero), /hero_krill gloat/);
  assert.throws(() => build('', '', import.meta.dirname, hero), /new directory/);
});
