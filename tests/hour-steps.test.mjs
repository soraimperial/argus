// Argus mode: a step of the fire goes on hour by hour, each hour at its own speed, and waits where it is too damp to burn (SPREAD_MODEL.md, 9.4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUILD_UP } from '../site/js/build-up.js';
import { loadFuelModels } from '../site/js/fuels.js';
import { simulateRothermel } from '../site/js/engine.js';

const fuel = loadFuelModels(JSON.parse(readFileSync(new URL('../fuels/scott-burgan-2005.json', import.meta.url), 'utf8'))).get('GR4');
const DRY = { h1: 0.1, h10: 0.11, h100: 0.12, herb: 0.9, woody: 0.9 }, DAMP = { ...DRY, h1: 0.3, h10: 0.3, h100: 0.3 };
const n = 61, mid = 30;
/** pattern: one letter per hour, d = dry, w = too damp to burn. */
const run = (pattern, { wind = 5, nx = n, ny = n, cs = 30, src = [[mid, mid]], ...more } = {}) => simulateRothermel({ mode: 'argus', models: [fuel], nx, ny, cs, Z: new Float64Array(nx * ny), fuel: new Float64Array(nx * ny).fill(1), src,
  weather: { wind10Kmh: Array.isArray(wind) ? wind : Array(pattern.length).fill(wind), windFromDeg: Array(pattern.length).fill(270) }, moisture: [...pattern].map((c) => (c === 'w' ? DAMP : DRY)), month: 8, minutes: pattern.length * 60, ...more });
const same = (A, B, what, within = 1e-6) => A.forEach((v, i) => assert.ok(Math.abs(v - B[i]) < within, `${what}, cell ${i}: ${v} and ${B[i]}`));
const burning = (T, from, to) => T.reduce((c, v) => c + (v > from + 1e-6 && v < to - 1e-6 ? 1 : 0), 0);

test('steady weather: cutting the steps at the hours changes nothing', () => {
  for (const buildUp of [null, BUILD_UP]) same(run('dddddd', { buildUp }), run('d', { buildUp, minutes: 360 }), `build-up ${buildUp}`);
});

test('a step that crosses into another hour takes the speed of each hour', () => {
  const pair = { nx: 2, ny: 1, src: [[0, 0]], cs: 120 }, calm = run('dddddddd', { ...pair, wind: 3 })[1], windy = run('dddddddd', { ...pair, wind: 15 })[1];
  assert.ok(calm > 90 && calm < 480 && windy < calm / 2, `${calm} and ${windy} minutes`);
  const mixed = run('dddddddd', { ...pair, wind: [3, 15, 15, 15, 15, 15, 15, 15] })[1];
  assert.ok(Math.abs(mixed - (60 + (1 - 60 / calm) * windy)) < 1e-6, `${mixed}`);
});

test('nothing burns in hours that are too damp, and the fire goes on when it dries, as after quiet hours', () => {
  for (const buildUp of [null, BUILD_UP]) {
    const T = run('ddwwwddd', { buildUp });
    assert.ok(burning(T, 0, 120) > 3 && burning(T, 300, 480) > 10);
    assert.equal(burning(T, 120, 300), 0);
    same(T, run('dddddddd', { buildUp, quiet: [false, false, true, true, true, false, false, false] }), `build-up ${buildUp}`, buildUp === null ? 1e-6 : 1e-4); // damp hours count for the build-up, quiet hours do not
  }
});

test('a fire that starts in a damp hour waits; where it never dries it does not spread', () => {
  const T = run('wwddd'), dry = run('ddd');
  assert.equal(burning(T, 0, 120), 0);
  dry.forEach((v, i) => { if (v > 0 && v <= 180) assert.ok(Math.abs(T[i] - 120 - v) < 1e-6, `cell ${i}`); });
  assert.equal(run('wwww').filter((v) => v <= 240).length, 1);
});

test('the fire behaviour kept for a cell is that of the hour in which the fire arrives', () => {
  const pair = { nx: 2, ny: 1, src: [[0, 0]], cs: 120, details: true }, windy = run('dddddddd', { ...pair, wind: 15 }), late = run('dddddddd', { ...pair, wind: [0, 15, 15, 15, 15, 15, 15, 15] });
  assert.ok(late.T[1] > 60);
  for (const k of ['rate', 'flame', 'intensity', 'heading']) assert.equal(late[k][1], windy[k][1], k);
});
