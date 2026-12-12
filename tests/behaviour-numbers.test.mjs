// Fire behaviour kept by the engine for each burnt cell, and its summary (SPREAD_MODEL.md, sections 8 and 9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';
import { cellBehaviour } from '../site/js/behaviour.js';
import { simulateRothermel } from '../site/js/engine.js';
import { summarise, isRunResult } from '../site/js/simulation.js';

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
