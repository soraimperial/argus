// Rothermel engine: uniform landscapes against the point calculation, slope and ground distance, firebreak,
// hourly weather in Argus mode, mode guard, bad input (SPREAD_MODEL.md, sections 3-9 and 10).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';
import { cellBehaviour } from '../site/js/behaviour.js';
import { simulateRothermel } from '../site/js/engine.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const sb = loadFuelModels(read('fuels/scott-burgan-2005.json'));
const model = sb.get('GR4');
const dry = { h1: 0.06, h10: 0.07, h100: 0.08, herb: 0.9, woody: 1.0 };
const CS = 30;

function setup(nx, ny, extra = {}) {
  return {
    mode: 'reference', models: [model], nx, ny, cs: CS,
    Z: new Float64Array(nx * ny), fuel: new Float64Array(nx * ny).fill(1),
    src: [[Math.floor(nx / 2), Math.floor(ny / 2)]],
    weather: { wind10Kmh: [15], windFromDeg: [270] }, moisture: dry, month: 7, minutes: 72 * 60,
    ...extra,
  };
}
const rel = (a, b) => Math.abs(a - b) / b;

test('flat uniform grid: arrival time along the wind is distance over head rate, against the wind distance over back rate', () => {
  const a = setup(121, 3, { src: [[60, 1]] });
  const T = simulateRothermel(a);
  const b = cellBehaviour({ mode: 'reference', model, moisture: dry, wind10Kmh: 15, windFromDeg: 270 });
  assert.ok(b.rateHead > b.rateBack && b.rateBack > 0);
  assert.ok(rel(T[1 * 121 + 90], 30 * CS / b.rateHead) < 1e-9, `east ${T[121 + 90]}`);
  assert.ok(rel(T[1 * 121 + 30], 30 * CS / b.rateBack) < 1e-9, `west ${T[121 + 30]}`);
  assert.equal(T[1 * 121 + 60], 0);
});

test('slope: the step is as long as the ground, and uphill is faster than downhill', () => {
  const nx = 41, ny = 3, rise = 12; // metres of height per cell, plane rising to the east: downhill is west (aspect 270)
  const Z = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) Z[j * nx + i] = rise * i;
  const T = simulateRothermel(setup(nx, ny, { Z, src: [[20, 1]], weather: { wind10Kmh: [0], windFromDeg: [0] } }));
  const b = cellBehaviour({ mode: 'reference', model, moisture: dry, wind10Kmh: 0, slope: rise / CS, aspectDeg: 270 });
  const ground = Math.hypot(CS, rise);
  assert.ok(rel(T[1 * nx + 21], ground / b.rateHead) < 1e-6, // slope is kept as 32-bit numbers
     `uphill ${T[nx + 21]}`);
  assert.ok(T[1 * nx + 19] > T[1 * nx + 21], 'downhill is slower');
});

test('a step is the sum over the cells it crosses, each with its own fuel (SPREAD_MODEL 9.1, 9.2)', () => {
  const nx = 41, ny = 3, wind = { wind10Kmh: [15], windFromDeg: [270] };
  const fuel = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) fuel[j * nx + i] = i <= 20 ? 1 : 2; // fuel 1 up to x = 20, fuel 2 from x = 21
  const m2 = sb.get('SH5');
  const T = simulateRothermel(setup(nx, ny, { models: [model, m2], fuel, src: [[20, 1]], weather: wind }));
  const rate = (m) => cellBehaviour({ mode: 'reference', model: m, moisture: dry, wind10Kmh: 15, windFromDeg: 270 }).rateHead;
  // from x = 20 (fuel 1) to x = 21 (fuel 2): half the step at each head rate; then x = 21 to 22: both in fuel 2
  assert.ok(rel(T[1 * nx + 21], CS * (0.5 / rate(model) + 0.5 / rate(m2))) < 1e-9, `boundary step ${T[nx + 21]}`);
  assert.ok(rel(T[1 * nx + 22] - T[1 * nx + 21], CS / rate(m2)) < 1e-9);
});

test('diagonal and one-by-two steps beat two axis steps; a step is blocked if a cell it crosses cannot burn', () => {
  const nx = 25, ny = 25, w0 = { wind10Kmh: [0], windFromDeg: [0] };
  const R0 = cellBehaviour({ mode: 'reference', model, moisture: dry, wind10Kmh: 0 }).rateHead;
  const T = simulateRothermel(setup(nx, ny, { src: [[10, 10]], weather: w0 }));
  assert.ok(rel(T[11 * nx + 11], CS * Math.SQRT2 / R0) < 1e-9, 'diagonal');
  assert.ok(rel(T[11 * nx + 12], CS * Math.sqrt(5) / R0) < 1e-9, 'one-by-two');
  // a cell that cannot burn on the line of the one-by-two step: (11, 10) is crossed by the step to (12, 11)
  const fuel = new Float64Array(nx * ny).fill(1);
  fuel[10 * nx + 11] = 0;
  const B = simulateRothermel(setup(nx, ny, { fuel, src: [[10, 10]], weather: w0 }));
  assert.ok(B[11 * nx + 12] > CS * Math.sqrt(5) / R0 * 1.0001, 'the blocked step is not used');
  assert.equal(B[10 * nx + 11], 1e9);
});

test('cliff: a very steep wall does not crash and the fire still crosses it', () => {
  const nx = 31, ny = 3;
  const Z = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 15; i < nx; i++) Z[j * nx + i] = 400; // 400 m wall between two cells (tan about 13)
  const T = simulateRothermel(setup(nx, ny, { Z, src: [[5, 1]], weather: { wind10Kmh: [10], windFromDeg: [270] } }));
  for (const v of T) assert.ok(Number.isFinite(v));
  assert.ok(T[1 * nx + 25] < 1e9, 'fire reaches the top of the wall');
  const up = simulateRothermel(setup(nx, ny, { mode: 'argus', Z, src: [[5, 1]], weather: { wind10Kmh: [10], windFromDeg: [270] } }));
  assert.ok(up[1 * nx + 25] < 1e9);
});

test('a column of ground that cannot burn stops the fire; an ignition on it is refused', () => {
  const nx = 41, ny = 5;
  const fuel = new Float64Array(nx * ny).fill(1);
  for (let j = 0; j < ny; j++) fuel[j * nx + 25] = 0;
  const T = simulateRothermel(setup(nx, ny, { fuel, src: [[20, 2]] }));
  assert.ok(T[2 * nx + 24] < 1e9);
  assert.equal(T[2 * nx + 26], 1e9);
  assert.throws(() => simulateRothermel(setup(nx, ny, { fuel, src: [[25, 2]] })), /INVALID_INPUT/);
});

test('Argus mode follows the hourly weather; Reference uses the first hour only', () => {
  const nx = 201, ny = 3, hourly = { wind10Kmh: [0, 40, 40, 40, 40, 40], windFromDeg: [270, 270, 270, 270, 270, 270] };
  const base = setup(nx, ny, { src: [[100, 1]], weather: hourly, minutes: 72 * 60 });
  const ref = simulateRothermel(base);
  const arg = simulateRothermel({ ...base, mode: 'argus' });
  const b0 = cellBehaviour({ mode: 'reference', model, moisture: dry, wind10Kmh: 0 });
  assert.ok(rel(ref[1 * nx + 140], 40 * CS / b0.rateHead) < 1e-9, 'reference: no wind all the time');
  assert.ok(arg[1 * nx + 140] < ref[1 * nx + 140], 'argus: the wind of the later hours speeds the fire up');
  // The next cell downwind: the first hour without wind, the rest of the way with the wind of the hours after it.
  const b40 = cellBehaviour({ mode: 'argus', model, moisture: dry, wind10Kmh: 40, windFromDeg: 270 });
  assert.ok(ref[1 * nx + 101] > 60, 'without wind it is reached after the first hour');
  assert.ok(rel(arg[1 * nx + 101], 60 + (CS - 60 * b0.rateHead) / b40.rateHead) < 1e-9, 'argus: each hour at its own speed');
});

test('moisture series per hour is Argus only: Reference refuses it', () => {
  const series = [dry, dry];
  assert.throws(() => simulateRothermel(setup(21, 3, { moisture: series })), /INVALID_INPUT.*Reference/);
  const T = simulateRothermel(setup(21, 3, { mode: 'argus', moisture: series, weather: { wind10Kmh: [10, 10], windFromDeg: [270, 270] } }));
  assert.ok(T[1 * 21 + 12] < 1e9);
});

test('minutes: cells the fire does not reach in time stay at 1e9', () => {
  const T = simulateRothermel(setup(121, 3, { src: [[60, 1]], minutes: 20 }));
  assert.ok(T[1 * 121 + 61] < 1e9);
  assert.equal(T[1 * 121 + 120], 1e9);
});

test('bad input is refused with INVALID_INPUT or TOO_LARGE', () => {
  const ok = () => setup(21, 3, { src: [[10, 1]] });
  const bad = [
    { mode: 'fast' }, { models: [] }, { models: 'x' }, { fuel: new Float64Array(62).fill(1) },
    { fuel: new Float64Array(63).fill(2) }, { fuel: new Float64Array(63).fill(0.5) }, { fuel: new Float64Array(63).fill(-1) },
    { weather: null }, { weather: { wind10Kmh: [], windFromDeg: [] } }, { weather: { wind10Kmh: [10], windFromDeg: [] } },
    { weather: { wind10Kmh: [-1], windFromDeg: [0] } }, { weather: { wind10Kmh: [NaN], windFromDeg: [0] } },
    { moisture: null }, { moisture: { ...dry, h1: 0 } }, { moisture: { ...dry, herb: 'x' } },
    { month: 13 }, { month: 1.5 }, { minutes: 0 }, { minutes: 1e9 }, { src: [] }, { src: [[100, 1]] },
    { canopy: { coverPercent: [1], heightM: [1] } }, { canopy: { coverPercent: new Float64Array(63).fill(150), heightM: new Float64Array(63) } },
    { noTrees: [1, 0] }, { cs: 0 }, { Z: new Float64Array(63).fill(NaN) },
  ];
  for (const b of bad) assert.throws(() => simulateRothermel({ ...ok(), ...b }), /INVALID_INPUT|TOO_LARGE/, JSON.stringify(b).slice(0, 80));
  assert.throws(() => simulateRothermel({ ...ok(), nx: 2000, ny: 2000 }), /TOO_LARGE/);
});

test('time budget: a run that takes too long stops with TIMEOUT', () => {
  assert.throws(() => simulateRothermel(setup(150, 150, { budgetMs: 1e-6 })), /TIMEOUT/);
});
