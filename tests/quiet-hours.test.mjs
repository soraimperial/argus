// Quiet hours: the fire waits in the hours the user chose and goes on afterwards (SPREAD_MODEL.md, 9.7).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ownQuiet, quietList, portugalHour, clockHour, burningClock } from '../site/js/quiet-hours.js';
import { BUILD_UP } from '../site/js/build-up.js';
import { loadFuelModels } from '../site/js/fuels.js';
import { simulateRothermel } from '../site/js/engine.js';
import { modelDetails } from '../site/js/model-details.js';
import { runNotes } from '../site/js/simulation.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const fuel = loadFuelModels(read('fuels/scott-burgan-2005.json')).get('GR4');
const n = 81, cs = 15, mid = 40, H = 6;
const run = (more = {}) => simulateRothermel({ mode: 'argus', models: [fuel], nx: n, ny: n, cs, Z: new Float64Array(n * n), fuel: new Float64Array(n * n).fill(1), src: [[mid, mid]],
  weather: { wind10Kmh: Array(H).fill(8), windFromDeg: Array(H).fill(270) }, moisture: { h1: 0.1, h10: 0.11, h100: 0.12, herb: 0.9, woody: 0.9 }, month: 8, minutes: H * 60, buildUp: BUILD_UP, details: true, ...more });
const Q = [false, true, true, false, false, false];

test('typed hours: two different whole hours, or nothing', () => {
  assert.deepEqual(ownQuiet({ from: '22', to: '8' }), { from: 22, to: 8 });
  assert.deepEqual(ownQuiet({ from: 0, to: 23 }), { from: 0, to: 23 });
  for (const bad of [null, undefined, 5, {}, { from: '', to: '8' }, { from: '8', to: '8' }, { from: 24, to: 8 }, { from: -1, to: 8 }, { from: 1.5, to: 8 }, { from: 'x', to: 8 }]) assert.equal(ownQuiet(bad), null, JSON.stringify(bad));
  assert.deepEqual([clockHour(0), clockHour(22)], ['00:00', '22:00']);
});

test('the hours are those of Portugal, in summer and in winter, and can go past midnight', () => {
  assert.equal(portugalHour(Date.UTC(2025, 7, 14, 21)), 22);
  assert.equal(portugalHour(Date.UTC(2025, 11, 14, 21)), 21);
  assert.equal(portugalHour(Date.UTC(2025, 7, 14, 23)), 0);
  const day = Array.from({ length: 24 }, (_, h) => Date.UTC(2025, 11, 14, h)), on = (q) => quietList(q, day).flatMap((v, h) => (v ? [h] : []));
  assert.deepEqual(on({ from: 22, to: 2 }), [0, 1, 22, 23]);
  assert.deepEqual(on({ from: 3, to: 6 }), [3, 4, 5]);
  assert.deepEqual(on({ from: 20, to: 0 }), [20, 21, 22, 23]);
});

test('the clock of the fire: stands still in quiet hours, and its inverse gives the time back', () => {
  const c = burningClock(Q);
  assert.deepEqual([0, 30, 60, 100, 180, 190, 360].map(c.burnt), [0, 30, 60, 60, 60, 70, 240]);
  assert.deepEqual([0, 30, 60, 70, 240, 241].map(c.real), [0, 30, 60, 190, 360, Infinity]);
  assert.deepEqual([0, 59, 60, 179, 180, 359, 360].map(c.nextHour), [0, 0, 3, 3, 3, 5, -1]);
  assert.equal(burningClock([true, true]).nextHour(5), -1);
});

test('steady weather: the same fire, two hours later beyond the pause, and nothing burns during it', () => {
  const plain = run(), quiet = run({ quiet: Q });
  let later = 0;
  plain.T.forEach((t, i) => {
    const expected = t <= 60 ? t : t + 120;
    if (expected > H * 60 - 1e-6) assert.ok(quiet.T[i] > 1e8 || t < 1e8, `cell ${i}`);
    else { assert.ok(Math.abs(quiet.T[i] - expected) < 1e-6, `cell ${i}: ${quiet.T[i]} is not ${expected}`); if (t > 60) later++; }
    assert.ok(!(quiet.T[i] > 60 + 1e-6 && quiet.T[i] < 180), `cell ${i} burns in a quiet hour`);
    // two routes can take the same time: the speed is compared where both runs took the same one
    if (quiet.T[i] < 1e8 && quiet.T[i] > 0 && quiet.from[i] === plain.from[i]) assert.ok(Math.abs(quiet.rate[i] - plain.rate[i]) < 1e-6 * plain.rate[i]);
  });
  assert.ok(later > 50);
});

test('after the pause the fire takes the weather of that hour', () => {
  const windy = { wind10Kmh: [8, 60, 60, 25, 25, 25], windFromDeg: Array(H).fill(270) }, calm = { ...windy, wind10Kmh: [8, 0, 0, 25, 25, 25] };
  assert.deepEqual(run({ quiet: Q, weather: windy }).T, run({ quiet: Q, weather: calm }).T); // quiet hours do not count
  assert.notDeepEqual(run({ weather: windy }).T, run({ weather: calm }).T);
});

test('a fire that starts in a quiet hour waits for its end; one with no other hour stays at its start', () => {
  const late = run({ quiet: [true, true, false, false, false, false] }), plain = run();
  const i = mid * n + mid + 1;
  assert.ok(Math.abs(late.T[i] - plain.T[i] - 120) < 1e-6);
  assert.equal(run({ quiet: Array(H).fill(true) }).T.filter((t) => t < 1e8).length, 1);
});

test('no quiet hours change nothing', () => {
  const plain = run();
  assert.deepEqual(run({ quiet: null }).T, plain.T);
  run({ quiet: Array(H).fill(false) }).T.forEach((t, i) => assert.ok(Math.abs(t - plain.T[i]) < 1e-6));
  assert.deepEqual(run({ quiet: Array(H).fill(false), buildUp: null }).T.map((t) => Math.round(t * 1e6)), run({ buildUp: null }).T.map((t) => Math.round(t * 1e6)));
});

test('bad lists are refused, and Reference mode has no quiet hours', () => {
  for (const bad of [[], Q.slice(1), 'x', {}, Q.map(Number), [...Q, true]]) assert.throws(() => run({ quiet: bad }), { code: 'INVALID_INPUT' }, JSON.stringify(bad));
  assert.throws(() => run({ quiet: Q, minutes: H * 60 + 1 }), { code: 'INVALID_INPUT' });
  assert.throws(() => run({ mode: 'reference', buildUp: null, quiet: Q }), { code: 'INVALID_INPUT' });
});

test('the results say when quiet hours were used, and that Reference mode does not use them', () => {
  const ids = (mode, quiet) => modelDetails(mode, false, false, false, false, quiet).changes.map((i) => i.id).includes('quiet_hours');
  assert.deepEqual([ids('argus', true), ids('argus', false), ids('reference', true)], [true, false, false]);
  const notes = (mode, quietHours) => runNotes({ mode, quietHours, T: Float64Array.of(0, 5) }, (key, v) => (v?.from ? `${key} ${v.from} ${v.to}` : key));
  assert.deepEqual(notes('argus', { from: 22, to: 8 }), ['sim.quiet_used 22:00 08:00']);
  assert.match(notes('reference', { from: 22, to: 8 })[0], /quiet_not_used/);
  assert.deepEqual(notes('argus', null), []);
});

test('the job holds one value for each hour of the run, and a run wholly in quiet hours is refused with its own code', async () => {
  const { buildJob, loadChoices } = await import('../site/js/simulation.js');
  const choices = loadChoices([{ group: 'scott-burgan', file: read('fuels/scott-burgan-2005.json') }], read('tables/scott-burgan-2005-moisture-scenarios.json'));
  const time = Array.from({ length: 48 }, (_, h) => Date.UTC(2026, 0, 10, h)), flat = (v) => Array(48).fill(v);
  const job = (quiet, mode = 'argus', startIndex = 18, hours = 6) => buildJob({ choice: { mode, fuelId: 'scott-burgan:GR2', dead: 'D2', live: 'L2', hours, noTrees: false, quiet }, choices,
    grid: { nx: 5, ny: 5, cs: 25, centreCell: [2, 2] }, terrain: { Z: new Float64Array(25), noData: new Uint8Array(25) }, weather: { time, speed: flat(10), wdir: flat(0) }, startIndex });
  assert.deepEqual(job({ from: 22, to: 8 }).quiet, [false, false, false, false, true, true]);
  assert.equal(job(null).quiet, null);
  assert.equal(job(undefined).quiet, null);
  assert.equal(job({ from: 22, to: 8 }, 'reference').quiet, null);
  assert.equal(simulateRothermel(job({ from: 22, to: 8 })).length, 25);
  assert.throws(() => job({ from: 17, to: 8 }), { code: 'ALL_QUIET' });
  assert.doesNotThrow(() => job({ from: 17, to: 8 }, 'reference'));
  for (const bad of [{ from: 8, to: 8 }, { from: 25, to: 8 }, 'x']) assert.throws(() => job(bad), RangeError);
});
