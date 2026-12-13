// Fire behaviour kept by the engine for each burnt cell, and its summary (SPREAD_MODEL.md, sections 8 and 9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';
import { cellBehaviour } from '../site/js/behaviour.js';
import { simulateRothermel } from '../site/js/engine.js';
import { summarise, isRunResult, intensityClass, classAreas, perimeterMetres, edgeSummary, fireShape, highPerHour } from '../site/js/simulation.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const model = loadFuelModels(read('fuels/scott-burgan-2005.json')).get('GR4');
const moisture = { h1: 0.06, h10: 0.07, h100: 0.08, herb: 0.9, woody: 1.0 };
const run = (extra = {}) => simulateRothermel({
  mode: 'reference', models: [model], nx: 121, ny: 3, cs: 30, Z: new Float64Array(363), fuel: new Float64Array(363).fill(1),
  src: [[60, 1]], weather: { wind10Kmh: [15], windFromDeg: [270] }, moisture, month: 7, minutes: 72 * 60, ...extra,
});
const rel = (a, b) => Math.abs(a - b) / b;

test('details: head and back cells carry the point values, arrival times are unchanged', () => {
  const b = cellBehaviour({ mode: 'reference', model, moisture, wind10Kmh: 15, windFromDeg: 270 });
  const out = run({ details: true });
  assert.deepEqual(out.T, run());
  const head = 121 + 90, back = 121 + 30;
  assert.ok(rel(out.rate[head], b.rateHead) < 1e-6);
  assert.ok(rel(out.intensity[head], b.firelineIntensity) < 1e-6);
  assert.ok(rel(out.flame[head], b.flameLength) < 1e-6);
  assert.ok(rel(out.heat[head], b.heatPerArea) < 1e-6);
  assert.ok(rel(out.rate[back], b.rateBack) < 1e-6);
  assert.ok(rel(out.intensity[back], b.firelineIntensity * b.rateBack / b.rateHead) < 1e-6);
  // Byram: intensity = heat per area x rate (rate in m/min, so / 60)
  assert.ok(rel(out.intensity[back], out.heat[back] * out.rate[back] / 60) < 1e-4);
});

test('details: nothing where the fire started or did not arrive; only true or false accepted', () => {
  const out = run({ details: true, minutes: 1 });
  assert.ok(Number.isNaN(out.intensity[121 + 60]), 'start');
  assert.ok(Number.isNaN(out.intensity[0]), 'not reached');
  assert.throws(() => run({ details: 'yes' }), /INVALID_INPUT/);
});

test('summarise: average, high and maximum, leaving out NaN', () => {
  const values = new Float32Array([NaN, ...Array.from({ length: 100 }, (_, i) => i + 1), NaN]);
  assert.deepEqual(summarise(values), { mean: 50.5, high: 95, max: 100 });
  assert.deepEqual(summarise([7]), { mean: 7, high: 7, max: 7 });
  assert.equal(summarise([NaN, Infinity, -1]), null);
  assert.throws(() => summarise(undefined), RangeError);
});

test('a worker answer must hold every value for every cell; an older worker sends arrival times only', () => {
  assert.equal(isRunResult(run({ details: true }), 363), true);
  for (const bad of [run(), null, {}, { ...run({ details: true }), heat: undefined }]) assert.equal(isRunResult(bad, 363), false);
  assert.equal(isRunResult(run({ details: true }), 364), false);
});

test('intensity classes: limits belong to the class above them, bad input refused', () => {
  const values = [0, 499.9, 500, 1999, 2000, 3999, 4000, 9999, 10000, 1e6];
  assert.deepEqual(values.map(intensityClass), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  for (const bad of [-1, NaN, '500', undefined]) assert.throws(() => intensityClass(bad), RangeError);
});

test('area by intensity class: hectares and percent of the cells with a value', () => {
  const areas = classAreas(new Float32Array([NaN, 100, 200, 600, 12000]), 100);
  assert.deepEqual(areas.map((a) => a.ha), [2, 1, 0, 0, 1]);
  assert.deepEqual(areas.map((a) => a.percent), [50, 25, 0, 0, 25]);
  assert.equal(classAreas([NaN], 30), null);
  assert.throws(() => classAreas([1], 0), RangeError);
});

const square = (burns, n = 121) => simulateRothermel({
  mode: 'reference', models: [model], nx: n, ny: n, cs: 30, Z: new Float64Array(n * n), fuel: new Float64Array(n * n).fill(1),
  src: [[30, 60]], weather: { wind10Kmh: [15], windFromDeg: [270] }, moisture, month: 7, minutes: burns, details: true,
});

test('heading: the bearing of fastest spread, east with a wind from the west', () => {
  const out = run({ details: true });
  assert.ok(Math.abs(out.heading[121 + 90] - 90) < 1e-4);
});

test('edge summary: head strongest and back weakest on a uniform wind-driven fire, lengths add up', () => {
  const out = square(120);
  const s = edgeSummary(out, 121, 121, 30);
  assert.ok(Math.abs(s.metres - perimeterMetres(out.T, 121, 121, 30)) < 1e-6);
  assert.ok(s.parts.head.intensity > s.parts.flank.intensity && s.parts.flank.intensity > s.parts.back.intensity, JSON.stringify(s.parts));
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum(s.byClass) - sum(Object.values(s.parts).map((p) => p.metres))) < 1e-6);
  assert.ok(sum(s.byClass) <= s.metres + 1e-6 && sum(s.byClass) > 0.99 * s.metres);
  assert.throws(() => edgeSummary({}, 121, 121, 30), RangeError);
  assert.throws(() => edgeSummary(out, 120, 121, 30), RangeError);
});

test('shape: distance run, length and width; a later time has a longer edge', () => {
  const nx = 20, ny = 10;
  const T = Float64Array.from({ length: nx * ny }, (_, i) => {
    const x = i % nx, y = Math.floor(i / nx);
    return x >= 2 && x <= 11 && y >= 4 && y <= 5 ? (x - 2) * 10 : 1e9;
  });
  const s = fireShape(T, nx, ny, 10, [2, 4]);
  assert.ok(Math.abs(s.run - Math.hypot(9, 1) * 10) < 1e-9);
  assert.ok(s.length >= 100 && s.length < 103, String(s.length));
  assert.ok(s.width >= 20 && s.width < 32, String(s.width));
  assert.equal(s.ratio, s.length / s.width);
  assert.ok(perimeterMetres(T, nx, ny, 10, 30) < perimeterMetres(T, nx, ny, 10, 90));
  assert.equal(fireShape(new Float64Array(4).fill(1e9), 2, 2, 10, [0, 0]), null);
  assert.throws(() => fireShape(T, nx, ny, 10), RangeError);
});

test('high value per hour: only the cells first reached in that hour', () => {
  assert.deepEqual(highPerHour([0, 30, 70, 100, 1e9], [NaN, 2, 3, 5, 9], 3), [2, 5, null]);
  assert.throws(() => highPerHour([0], [1, 2], 3), RangeError);
});

test('perimeter: outer edge of the burnt cells, without the holes', () => {
  const grid = (n, burns) => Float64Array.from({ length: n * n }, (_, i) => (burns(i % n, Math.floor(i / n)) ? 1 : 1e9));
  const one = grid(5, (x, y) => x === 2 && y === 2);
  assert.ok(Math.abs(perimeterMetres(one, 5, 5, 10) - 4 * Math.SQRT1_2 * 10) < 1e-9);
  const block = grid(7, (x, y) => x >= 2 && x <= 4 && y >= 2 && y <= 4);
  const want = (8 + 4 * Math.SQRT1_2) * 10;
  assert.ok(Math.abs(perimeterMetres(block, 7, 7, 10) - want) < 1e-9);
  const ring = grid(7, (x, y) => x >= 2 && x <= 4 && y >= 2 && y <= 4 && !(x === 3 && y === 3));
  assert.ok(Math.abs(perimeterMetres(ring, 7, 7, 10) - want) < 1e-9);
  assert.ok(perimeterMetres(grid(3, () => true), 3, 3, 10) > 0, 'a fire filling the grid still has an edge');
  assert.equal(perimeterMetres(grid(3, () => false), 3, 3, 10), 0);
  assert.throws(() => perimeterMetres(one, 4, 4, 10), RangeError);
  assert.throws(() => perimeterMetres(one, 5, 5, 0), RangeError);
});

test('from: every reached cell leads back to the start, earlier at each step', () => {
  const out = run({ details: true });
  out.T.forEach((t, i) => {
    if (!(t > 0 && t < 1e8)) return assert.equal(out.from[i], -1);
    assert.ok(out.T[out.from[i]] < t);
  });
});
