// Argus and Reference side by side: ground in common, numbers, differences and notes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';
import { simulateRothermel } from '../site/js/engine.js';
import { perimeterMetres, burntAreaPerHour } from '../site/js/simulation.js';
import { COMPARED, MODE_COLOURS, BOTH_COLOUR, sameGround, groundPixels, finalEdge, joinSegments, boundsOfBoth, compareRows, joinNotes } from '../site/js/compare.js';

const model = loadFuelModels(JSON.parse(readFileSync(new URL('../fuels/scott-burgan-2005.json', import.meta.url)))).get('GR4');
const nx = 61, ny = 61, cs = 30, hours = 3;
const run = (mode, wind = [10, 20, 30]) => ({
  ...simulateRothermel({
    mode, models: [model], nx, ny, cs, Z: new Float64Array(nx * ny), fuel: new Float64Array(nx * ny).fill(1), src: [[30, 30]],
    weather: { wind10Kmh: wind, windFromDeg: [270, 270, 270] }, moisture: { h1: 0.06, h10: 0.07, h100: 0.08, herb: 0.9, woody: 1.0 }, month: 7,
    minutes: 180, details: true,
  }),
  nx, ny, cs, hours, mode, grid: { centreCell: [30, 30] },
});
const small = (T) => ({ T: Float64Array.from(T), nx: 4, ny: 1, cs: 100, hours: 1 });
const four = { argus: small([0, 10, 20, 1e9]), reference: small([0, 10, 1e9, 30]) };

test('ground burnt in both and in only one', () => {
  assert.deepEqual(sameGround(four), { both: 2, argus: 1, reference: 1, share: 0.5 });
  const none = small([1e9, 1e9, 1e9, 1e9]);
  assert.equal(sameGround({ argus: none, reference: none }).share, null);
});

test('pixels: one colour for both, one for each alone, nothing where nothing burnt', () => {
  const px = groundPixels({ argus: small([0, 10, 1e9, 1e9]), reference: small([0, 1e9, 30, 1e9]) });
  const at = (i) => [...px.slice(4 * i, 4 * i + 3)];
  assert.deepEqual([at(0), at(1), at(2)], [[...BOTH_COLOUR], [...MODE_COLOURS.argus], [...MODE_COLOURS.reference]]);
  assert.equal(px[15], 0);
  assert.ok(px[3] > 0);
});

test('the box on the map holds both fires, and the final edge is the measured one', () => {
  assert.deepEqual(boundsOfBoth(four), { x0: 0, x1: 3, y0: 0, y1: 0 });
  const r = run('argus');
  const length = finalEdge(r).reduce((sum, [p, q]) => sum + Math.hypot(p[0] - q[0], p[1] - q[1]), 0) * cs;
  assert.ok(Math.abs(length - perimeterMetres(r.T, nx, ny, cs)) < 1e-6);
});

test('the pieces of an edge are joined into whole lines, with nothing lost', () => {
  const pieces = finalEdge(run('argus'));
  const lines = joinSegments(pieces);
  assert.equal(lines.reduce((sum, line) => sum + line.length - 1, 0), pieces.length);
  assert.equal(lines.length, 1, 'one fire without holes has one edge');
  assert.deepEqual(lines[0][0], lines[0].at(-1), 'and it closes');
  assert.deepEqual(joinSegments([[[2, 0], [1, 0]], [[0, 0], [1, 0]], [[5, 5], [6, 5]]]).map((l) => l.length), [3, 2]);
  assert.deepEqual(joinSegments([]), []);
});

test('rows: the numbers of each run, and Argus against Reference in percent', () => {
  const runs = { argus: run('argus'), reference: run('reference') };
  const rows = compareRows(runs);
  const [area] = rows.size;
  assert.equal(area.argus, burntAreaPerHour(runs.argus.T, hours, cs)[2]);
  assert.equal(area.reference, burntAreaPerHour(runs.reference.T, hours, cs)[2]);
  assert.ok(Math.abs(area.percent - 100 * (area.argus / area.reference - 1)) < 1e-9);
  assert.ok(area.argus > area.reference, 'the wind rises, and only Argus follows it');
  const classes = rows.classes.reduce((sum, r) => sum + r.argus, 0);
  assert.ok(Math.abs(classes - area.argus) <= 2 * cs * cs / 1e4, 'only the starting cell has no class');
  const same = compareRows({ argus: runs.argus, reference: runs.argus });
  for (const r of Object.values(same).flat()) assert.ok(r.percent === 0 || r.percent === null, r.label.join());
});

test('no percentage where Reference has nothing, and a missing part of the edge is null', () => {
  const still = run('reference');
  still.T = still.T.map((t) => (t === 0 ? 0 : 1e9));
  for (const key of ['rate', 'flame', 'intensity', 'heat', 'heading']) still[key] = still[key].map(() => NaN);
  const rows = compareRows({ argus: run('argus'), reference: still });
  assert.equal(rows.behaviour[0].reference, null);
  assert.equal(rows.behaviour[0].percent, null);
  assert.equal(rows.edge[0].reference, null);
  assert.equal(rows.classes[1].percent, null);
});

test('every text of a row exists in both languages', () => {
  const rows = Object.values(compareRows({ argus: run('argus'), reference: run('reference') })).flat();
  for (const lang of ['en', 'pt']) {
    const texts = JSON.parse(readFileSync(new URL(`../site/locales/${lang}.json`, import.meta.url)));
    for (const key of new Set(rows.flatMap((r) => [...r.label, ...(r.short ? [r.short] : [])]))) {
      const text = key.split('.').reduce((o, k) => o?.[k], texts);
      assert.equal(typeof text, 'string', `${lang} ${key}`);
      if (key.startsWith('compare.short_')) assert.ok(text.length <= 19, `${lang} ${key} does not fit on one line of the box`);
    }
  }
});

test('notes: a shared one once, the others with the name of their mode', () => {
  const notes = { argus: ['edge', 'rain'], reference: ['edge', 'table'] };
  assert.deepEqual(joinNotes(notes, (mode) => mode.toUpperCase()), ['edge', 'ARGUS: rain', 'REFERENCE: table']);
});

test('runs that do not match are refused', () => {
  assert.deepEqual(COMPARED, ['argus', 'reference']);
  assert.throws(() => sameGround({ argus: four.argus }), /two runs/);
  assert.throws(() => sameGround(null), /two runs/);
  assert.throws(() => sameGround({ argus: four.argus, reference: { ...four.reference, hours: 2 } }), /same grid and hours/);
  assert.throws(() => groundPixels({ argus: four.argus, reference: { ...small([0, 1]), nx: 2 } }), /same grid/);
});
