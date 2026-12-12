// Cell behaviour: wind.js and rothermel.js joined, metric units, compass bearings (SPREAD_MODEL.md, sections 5-7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';
import { surfaceFire } from '../site/js/rothermel.js';
import { midflameWind } from '../site/js/wind.js';
import { cellBehaviour } from '../site/js/behaviour.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const sb = loadFuelModels(read('fuels/scott-burgan-2005.json'));
const pt = loadFuelModels(read('regions/portugal/fuels.json'));
const dry = { h1: 0.08, h10: 0.08, h100: 0.08, herb: 1.0, woody: 1.0 };
const base = { mode: 'reference', model: sb.get('SH5'), moisture: dry, wind10Kmh: 20 };
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

test('same numbers as wind.js and rothermel.js, converted to metric', () => {
  const r = cellBehaviour({ ...base, windFromDeg: 180, slope: 0.2, aspectDeg: 180 });
  const mw = midflameWind({ mode: 'reference', model: base.model, wind10Kmh: 20 });
  const f = surfaceFire({ model: base.model, moisture: dry, wind: mw.midflame, slope: 0.2, windToUpslope: 0, mode: 'reference' });
  close(r.rateHead, f.rateHead * 0.3048, 1e-9);
  close(r.rateBack, f.rateBack * 0.3048, 1e-9);
  close(r.flameLength, f.flameLength * 0.3048, 1e-9);
  close(r.firelineIntensity, f.firelineIntensity * 3.4614, 0.01 * r.firelineIntensity);
  close(r.midflame, mw.midflame * 0.3048 * 60 / 1000, 1e-9);
  assert.equal(r.wafSource, 'farsite');
});

test('flat ground, no wind: a circle, any direction, no division by zero', () => {
  const r = cellBehaviour({ ...base, wind10Kmh: 0 });
  assert.equal(r.eccentricity, 0);
  assert.equal(r.lengthToBreadth, 1);
  close(r.rateHead, r.rateBack, 1e-9);
  assert.ok(r.rateHead > 0);
});

test('flat ground: the fire runs the way the wind blows', () => {
  const west = cellBehaviour({ ...base, windFromDeg: 270 }); // from the west, towards 90
  close(west.bearing, 90, 1e-9);
  const north = cellBehaviour({ ...base, windFromDeg: 0 }); // from the north, towards 180
  close(north.bearing, 180, 1e-9);
  assert.ok(west.eccentricity > 0 && west.eccentricity < 1);
  assert.ok(west.rateHead > west.rateFlank && west.rateFlank > west.rateBack);
});

test('wind blowing upslope: the fire runs uphill, faster than on the flat', () => {
  // slope faces south (downhill is south), uphill is north; wind from the south blows towards the north
  const up = cellBehaviour({ ...base, windFromDeg: 180, slope: 0.3, aspectDeg: 180 });
  close(up.bearing, 0, 1e-9);
  const flat = cellBehaviour({ ...base, windFromDeg: 180 });
  assert.ok(up.rateHead > flat.rateHead);
});

test('no wind on a slope: the fire runs uphill, whatever the aspect', () => {
  for (const aspect of [0, 90, 200, 359]) {
    const r = cellBehaviour({ ...base, wind10Kmh: 0, slope: 0.4, aspectDeg: aspect });
    close(angleDiff(r.bearing, aspect + 180), 0, 1e-9, `aspect ${aspect}`);
    assert.ok(r.eccentricity > 0);
  }
});

test('wind across the slope: the fire runs between uphill and the wind direction', () => {
  // uphill is north (aspect 180); wind from the east blows towards 270 (west)
  const r = cellBehaviour({ ...base, windFromDeg: 90, slope: 0.4, aspectDeg: 180 });
  assert.ok(r.bearing > 270 && r.bearing < 360, `bearing ${r.bearing}`);
});

test('strong wind blowing downslope: the fire runs downhill with the wind', () => {
  // slope faces south (downhill is south); wind from the north blows towards the south
  const down = cellBehaviour({ ...base, wind10Kmh: 40, windFromDeg: 0, slope: 0.1, aspectDeg: 180 });
  close(angleDiff(down.bearing, 180), 0, 1e-6, `bearing ${down.bearing}`);
  // weak wind on a steep slope: the slope wins, the fire runs uphill (north)
  const up = cellBehaviour({ ...base, wind10Kmh: 3, windFromDeg: 0, slope: 0.6, aspectDeg: 180 });
  close(angleDiff(up.bearing, 0), 0, 1e-6, `bearing ${up.bearing}`);
  // wind from the north-east blows towards 225; uphill is 0: the fire runs just past 225 on the uphill side, not towards 0
  const cross = cellBehaviour({ ...base, wind10Kmh: 40, windFromDeg: 45, slope: 0.1, aspectDeg: 180 });
  assert.ok(cross.bearing > 225 && cross.bearing < 270, `bearing ${cross.bearing}`);
});

test('bearings and aspect wrap around north', () => {
  const a = cellBehaviour({ ...base, windFromDeg: 0, slope: 0.3, aspectDeg: 180 });
  const b = cellBehaviour({ ...base, windFromDeg: 360, slope: 0.3, aspectDeg: -180 });
  close(a.bearing, b.bearing, 1e-9);
  assert.ok(a.bearing >= 0 && a.bearing < 360);
});

test('modes: the wind adjustment follows the mode (Portuguese model with its own factor)', () => {
  const model = [...pt.values()].find((m) => m.waf);
  assert.ok(model, 'a Portuguese model with a published factor exists');
  const args = { model, moisture: dry, wind10Kmh: 20, month: 7, noTrees: false };
  const ref = cellBehaviour({ ...args, mode: 'reference' });
  const arg = cellBehaviour({ ...args, mode: 'argus' });
  assert.equal(ref.wafSource, 'farsite');
  assert.equal(arg.wafSource, 'model');
});

test('bad input is refused with a clear message', () => {
  const bad = [
    { mode: 'other' },
    { model: null },
    { moisture: { ...dry, h1: 'x' } },
    { wind10Kmh: -1 },
    { wind10Kmh: 'fast' },
    { wind10Kmh: NaN },
    { windFromDeg: Infinity },
    { windFromDeg: 'north' },
    { aspectDeg: NaN },
    { slope: -0.1 },
    { slope: Infinity },
    { slope: NaN },
    { slope: 'steep' },
  ];
  for (const b of bad) assert.throws(() => cellBehaviour({ ...base, ...b }), /INVALID_INPUT/, JSON.stringify(b));
});
