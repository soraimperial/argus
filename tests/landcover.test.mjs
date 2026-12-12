// Land cover reading, with made-up pictures: no network and no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  pixelsPerCell, mapUrl, classifyPixels, cellClasses, gridLandcover, MAX_PICTURE_BYTES,
} from '../site/js/landcover.js';
import { gridAround } from '../site/js/geo.js';

const classes = [{ colour: '#FF0000' }, { colour: '#00ff00' }, { colour: '#0000FF' }];
const COLOURS = { a: [255, 0, 0, 255], b: [0, 255, 0, 255], c: [0, 0, 255, 255], '.': [0, 0, 0, 0], '?': [9, 9, 9, 255] };
// A picture written as rows of letters.
const picture = (...rows) => new Uint8ClampedArray(rows.join('').split('').flatMap((ch) => COLOURS[ch]));
const letters = (cls, nx) => Array.from({ length: cls.length / nx }, (_, y) =>
  Array.from(cls.slice(y * nx, (y + 1) * nx), (k) => 'abc'[k] || '.').join(''));

test('pixels per cell: about 30 m, never more than 1200 a side', () => {
  assert.deepEqual([[240, 25], [300, 40], [300, 70], [300, 120]].map(([n, cs]) => pixelsPerCell(n, n, cs)), [1, 2, 3, 4]);
  assert.equal(pixelsPerCell(600, 600, 120), 2);
  for (const bad of [[0, 3, 30], [3, 1.5, 30], [3, 3, 0], [3, 3, NaN], [1201, 3, 30]]) {
    assert.throws(() => pixelsPerCell(...bad), RangeError, String(bad));
  }
});

test('the map address covers the grid exactly', () => {
  const { corners } = gridAround(-7.5, 40.4, 100, 80, 30);
  const u = new URL(mapUrl('https://maps.example/wms', 'layer-x', corners, 100, 80));
  const q = Object.fromEntries(u.searchParams);
  assert.equal(q.layers, 'layer-x');
  assert.equal(q.crs, 'CRS:84');
  assert.equal(q.width, '100');
  assert.equal(q.height, '80');
  assert.equal(q.format_options, 'antialias:none');
  assert.deepEqual(q.bbox.split(',').map(Number), [corners[0][0], corners[2][1], corners[2][0], corners[0][1]]);
  assert.throws(() => mapUrl('http://maps.example/wms', 'x', corners, 1, 1), /https/);
  assert.throws(() => mapUrl('https://maps.example/wms', 'x', [], 1, 1), /corners/);
});

test('colours become classes, see-through pixels none', () => {
  assert.deepEqual(Array.from(classifyPixels(picture('ab', 'c.'), 2, 2, classes)), [0, 1, 2, -1]);
});

test('unknown colours: a few count as holes, many are refused', () => {
  const rows = Array(20).fill('a'.repeat(10));
  rows[0] = '?' + 'a'.repeat(9);
  assert.equal(classifyPixels(picture(...rows), 10, 20, classes)[0], -1);
  assert.throws(() => classifyPixels(picture('a?', 'aa'), 2, 2, classes), /unknown colours/);
  const faded = picture('a');
  faded[3] = 128; // half see-through: not an exact legend colour
  assert.throws(() => classifyPixels(faded, 1, 1, classes), /unknown colours/);
  assert.throws(() => classifyPixels(picture('a'), 2, 2, classes), /must be 2 x 2/);
  assert.throws(() => classifyPixels(picture('a'), 1, 1, []), /classes/);
});

test('each cell takes its most common class; a tie goes to the one nearest the centre', () => {
  assert.deepEqual(letters(cellClasses(picture('aabc', 'abcc'), 2, 1, 2, classes).cls, 2), ['ac']);
  // 3 x 3 pixels in one cell: four a, four b and nothing else wins at the centre, which is b.
  assert.deepEqual(letters(cellClasses(picture('aaa', 'abb', 'bb.'), 1, 1, 3, classes).cls, 1), ['b']);
});

test('narrow gaps are filled, the edge of the mapped land does not move', () => {
  const inside = cellClasses(picture('aaaaa', 'aa.bb', 'aa.bb'), 5, 3, 1, classes);
  assert.deepEqual(letters(inside.cls, 5), ['aaaaa', 'aabbb', 'aabbb']); // equally near on both sides: the one to the east
  assert.equal(inside.filled, 2);
  assert.equal(inside.outside, 0);
  const border = cellClasses(picture('aa...', 'aa...', 'aa...'), 5, 3, 1, classes);
  assert.deepEqual(letters(border.cls, 5), ['aa...', 'aa...', 'aa...']);
  assert.equal(border.outside, 9);
  const wide = cellClasses(picture('a.....b'), 7, 1, 1, classes);
  assert.deepEqual(letters(wide.cls, 7), ['a.....b']);
  assert.equal(cellClasses(picture('..'), 2, 1, 1, classes).outside, 2);
});

const png = (body, init = {}) => new Response(body, { headers: { 'content-type': 'image/png' }, ...init });
const request = (over) => {
  const nx = 4, ny = 2, cs = 30;
  return gridLandcover({
    url: 'https://maps.example/wms', crosswalk: { layer: 'l', classes }, corners: gridAround(-7.5, 40.4, nx, ny, cs).corners,
    nx, ny, cs, fetchImpl: async () => png('x'), readPixels: async () => picture('abca', 'abca'), ...over,
  });
};

test('a grid is read from the service', async () => {
  let asked;
  const got = await request({ fetchImpl: async (url) => { asked = new URL(url); return png('x'); } });
  assert.deepEqual(letters(got.cls, 4), ['abca', 'abca']);
  assert.equal(asked.searchParams.get('width'), '4');
  assert.equal(asked.searchParams.get('height'), '2');
});

test('a bad answer is an error, never a map', async () => {
  const code = (c) => (e) => e.code === c;
  await assert.rejects(request({ fetchImpl: async () => new Response('<ServiceException/>', { headers: { 'content-type': 'text/xml' } }) }), code('NOT_IMAGE'));
  await assert.rejects(request({ fetchImpl: async () => png('x', { status: 500 }) }), code('HTTP'));
  await assert.rejects(request({ fetchImpl: async () => png(new Uint8Array(MAX_PICTURE_BYTES + 1)) }), code('TOO_LARGE'));
  await assert.rejects(request({ fetchImpl: async () => { throw new TypeError('offline'); } }), code('NETWORK'));
  await assert.rejects(request({ signal: AbortSignal.abort(), fetchImpl: async (u, o) => { o.signal.throwIfAborted(); return png('x'); } }), code('ABORTED'));
  await assert.rejects(request({ timeoutMs: 5, fetchImpl: (u, o) => new Promise((_, no) => { o.signal.addEventListener('abort', () => no(new Error('stop'))); }) }), code('TIMEOUT'));
  await assert.rejects(request({ readPixels: async () => picture('ab') }), /must be 4 x 2/);
});

test('the COS2025 crosswalk colours are read back as their classes', () => {
  const file = JSON.parse(readFileSync(new URL('../regions/portugal/crosswalk-cos2025.json', import.meta.url), 'utf8'));
  const rgba = new Uint8ClampedArray(file.classes.flatMap((c) => [1, 3, 5].map((i) => parseInt(c.colour.slice(i, i + 2), 16)).concat(255)));
  assert.deepEqual(Array.from(classifyPixels(rgba, file.classes.length, 1, file.classes)), file.classes.map((_, k) => k));
});
