// The summary strip numbers of the results page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';
import { simulateRothermel } from '../site/js/engine.js';
import { resultSummary } from '../site/js/results-summary.js';

const model = loadFuelModels(JSON.parse(readFileSync(new URL('../fuels/scott-burgan-2005.json', import.meta.url)))).get('GR4');
const moisture = { h1: 0.06, h10: 0.07, h100: 0.08, herb: 0.9, woody: 1.0 };
const nx = 61, ny = 61, cs = 30;
const run = (mode) => ({
  ...simulateRothermel({
    mode, models: [model], nx, ny, cs, Z: new Float64Array(nx * ny), fuel: new Float64Array(nx * ny).fill(1),
    src: [[30, 30]], weather: { wind10Kmh: [10, 20, 30], windFromDeg: [270, 270, 270] }, moisture, month: 7,
    minutes: 180, details: true,
  }),
  nx, ny, cs, hours: 3, mode, wind: { wind10Kmh: [10, 20, 30], windFromDeg: [270, 270, 270] },
});

test('the summary holds area, edge, behaviour, classes and the wind of the hours that drove the run', () => {
  const s = resultSummary(run('argus'));
  assert.ok(s.areaHa > 0 && s.edgeKm > 0);
  assert.ok(s.rate.max >= s.rate.high && s.rate.high >= s.rate.mean);
  assert.ok(Number.isInteger(s.intensityClass.high) && s.intensityClass.high >= s.intensityClass.average);
  assert.deepEqual(s.wind, { min: 10, max: 30 });
  assert.equal(s.fwi, null);
});

test('Reference mode shows the first hour of wind, which is what it used', () => {
  assert.deepEqual(resultSummary(run('reference')).wind, { min: 10, max: 10 });
});

test('the Fire Weather Index part follows the state of the download', () => {
  const r = run('argus');
  assert.deepEqual(resultSummary(r, { status: 'loading', run: null }).fwi, { status: 'loading', peak: null });
  assert.deepEqual(resultSummary(r, { status: 'failed', run: null }).fwi, { status: 'failed', peak: null });
  assert.deepEqual(resultSummary(r, { status: 'ok', run: null }).fwi, { status: 'ok', peak: null });
  const ok = { status: 'ok', run: { peak: { fwi: 12.5, cls: 1, time: 5 }, noon: null } };
  assert.deepEqual(resultSummary(r, ok).fwi, { status: 'ok', peak: { fwi: 12.5, cls: 1 } });
});

test('a bad result is refused, not drawn', () => {
  for (const bad of [null, undefined, {}, 5, { ...run('argus'), hours: 0 }, { ...run('argus'), wind: null }, { ...run('argus'), T: null }]) {
    assert.throws(() => resultSummary(bad), TypeError);
  }
});
