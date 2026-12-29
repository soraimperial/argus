// A new fire builds up to its full speed (SPREAD_MODEL.md, 9.6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUILD_UP, speedShare, fullSpeedMinutes, realMinutes, minutesToShare } from '../site/js/build-up.js';
import { loadFuelModels } from '../site/js/fuels.js';
import { simulateRothermel, CROWN_TYPES } from '../site/js/engine.js';
import { crownFire, criticalIntensity } from '../site/js/crown.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const near = (a, b, rel, what) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${what ?? ''} ${a} is not ${b}`);
const fuel = loadFuelModels(read('fuels/scott-burgan-2005.json')).get('GR4');
const needles = loadFuelModels(read('fuels/scott-burgan-2005.json')).get('TU5');
const model10 = loadFuelModels(read('fuels/anderson-1982.json')).get('FM10');
const n = 121, cs = 30, mid = 60;
const run = (more = {}) => simulateRothermel({ mode: 'argus', models: [fuel], nx: n, ny: n, cs, Z: new Float64Array(n * n), fuel: new Float64Array(n * n).fill(1), src: [[mid, mid]],
  weather: { wind10Kmh: Array(6).fill(12), windFromDeg: Array(6).fill(270) }, moisture: { h1: 0.07, h10: 0.08, h100: 0.09, herb: 0.7, woody: 0.9 }, month: 8, minutes: 90, details: true, ...more });

test('the published values: 90 % of full speed after 20 minutes, about 8 for a line (Finney 1998, p. 12)', () => {
  near(speedShare(20), 0.9, 0.001);
  assert.ok(minutesToShare(0.9, 0.3) < 8 && minutesToShare(0.9, 0.3) > 7.5);
  near(minutesToShare(0.9), 20.02, 0.001);
  assert.equal(minutesToShare(1), Infinity);
  assert.equal(minutesToShare(0), 0);
});

test('the distance is the sum of the speed over time, and the inverse gives the time back', () => {
  let sum = 0;
  for (let k = 0; k < 60000; k++) sum += speedShare((k + 0.5) / 1000) / 1000;
  near(fullSpeedMinutes(60), sum, 1e-6);
  for (const t of [0.01, 0.5, 3, 8, 20, 60, 360, 1440]) near(realMinutes(fullSpeedMinutes(t)), t, 1e-6, `${t} min`);
  near(1440 - fullSpeedMinutes(1440), 1 / BUILD_UP, 1e-9); // never more than 8.7 minutes behind
  for (const none of [0, -1, NaN]) assert.equal(realMinutes(none), 0);
  let before = 0;
  for (let s = 1e-10; s < 1e4; s *= 1.7) { const t = realMinutes(s); assert.ok(t > before && t >= s); before = t; }
});

test('steady conditions: every cell burns later by the build-up and by nothing else', () => {
  const steady = run(), slow = run({ buildUp: BUILD_UP });
  let seen = 0, same = 0;
  for (let i = 0; i < n * n; i++) {
    if (slow.T[i] >= 1e8 || slow.T[i] === 0) continue;
    seen++;
    near(slow.T[i], realMinutes(steady.T[i]), 1e-6, `cell ${i}`);
    // Two routes can take the same time on uniform ground; the behaviour is compared where both runs took the same one.
    if (slow.from[i] !== steady.from[i]) continue;
    same++;
    near(slow.rate[i], steady.rate[i] * speedShare(slow.T[i]), 1e-4, `rate of cell ${i}`);
    near(slow.intensity[i], steady.intensity[i] * speedShare(slow.T[i]), 1e-4, `intensity of cell ${i}`);
    near(slow.flame[i], steady.flame[i] * speedShare(slow.T[i]) ** 0.46, 1e-4, `flame of cell ${i}`);
  }
  assert.ok(seen > 200 && same > 0.7 * seen, `${same} of ${seen}`);
});

test('crown fire waits until the surface fire is strong enough, at the minute the limits give', () => {
  const stand = { height: 14, crownBase: 2, canopyDensity: 0.2, conifer: true }, cells = n * n;
  const forest = (more) => run({ models: [needles], weather: { wind10Kmh: Array(6).fill(40), windFromDeg: Array(6).fill(270) }, moisture: { h1: 0.05, h10: 0.06, h100: 0.07, herb: 0.6, woody: 0.9 },
    crown: { standOf: new Float64Array(cells).fill(1), stands: [stand], model10 }, ...more });
  const steady = forest(), slow = forest({ buildUp: BUILD_UP }), east = (r, k) => mid * n + mid + k;
  const active = CROWN_TYPES.indexOf('active');
  assert.equal(steady.crown[east(steady, 1)], active, 'at full speed the first cell already burns in the crowns');
  // The first cell: on the surface until the share of the speed where both limits are met, then in the crowns.
  const lone = run({ models: [needles], weather: { wind10Kmh: Array(6).fill(40), windFromDeg: Array(6).fill(270) }, moisture: { h1: 0.05, h10: 0.06, h100: 0.07, herb: 0.6, woody: 0.9 } });
  const Rs = lone.rate[east(lone, 1)], heat = lone.heat[east(lone, 1)], Rc = steady.rate[east(steady, 1)];
  const all = crownFire({ mode: 'argus', stand, surfaceRate: Rs, heatPerArea: heat, crownRate: Rc });
  const at = minutesToShare(Math.max(criticalIntensity(2) / all.surfaceIntensity, all.criticalRate / Rc));
  assert.ok(at > 1);
  const far = (k) => k * cs, inCrowns = (d) => { const s = fullSpeedMinutes(at); return d <= s * Rs ? realMinutes(d / Rs) : realMinutes(s + (d - s * Rs) / Rc); };
  const types = new Set();
  for (let k = 1; k <= 55; k++) {
    const i = east(slow, k);
    near(slow.T[i], inCrowns(far(k)), 1e-3, `cell ${k}`);
    assert.equal(slow.crown[i] === active, slow.T[i] >= at, `type of cell ${k}`);
    types.add(slow.crown[i]);
    assert.ok(slow.T[i] >= steady.T[i]);
  }
  assert.ok(types.has(active));
});

test('only Argus mode has a build-up, and bad values are refused', () => {
  assert.throws(() => run({ mode: 'reference', weather: { wind10Kmh: [12], windFromDeg: [270] }, buildUp: BUILD_UP }), { code: 'INVALID_INPUT' });
  for (const bad of [0, -1, NaN, Infinity, 11, '0.115']) assert.throws(() => run({ buildUp: bad }), { code: 'INVALID_INPUT' }, String(bad));
  assert.deepEqual(run({ buildUp: null }).T, run().T);
});
