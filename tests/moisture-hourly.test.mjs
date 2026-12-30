// Dead fuel moisture from the weather, cell by cell (SPREAD_MODEL.md, 4.7.10): MK5, rain term, evening rule, classes, bad input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMoistureTables, fineDeadMoisture, MoistureError } from '../site/js/moisture.js';
import { mk5, rainMemory, rainTerm, airDryness, dampShare, ffmcMoisture, forestSeries, moistureFromWeather, DAMP, RAIN, PERCENT } from '../site/js/moisture-hourly.js';
import { ffmcToMoisture, runFwi } from '../site/js/fwi.js';
import { loadFuelModels } from '../site/js/fuels.js';
import { simulateRothermel, EngineError } from '../site/js/engine.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const T = loadMoistureTables(read('tables/rothermel-1983-fine-dead-moisture.json'));
const sb = loadFuelModels(read('fuels/scott-burgan-2005.json'));
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const place = { latitude: 40, longitude: 0 }; // solar time = UTC
const HOURS = 168, DAY0 = Date.UTC(2025, 7, 1);
// A week of August weather, warm by day and cool at night; rain only where asked for.
const week = (change = {}) => ({
  time: Array.from({ length: HOURS }, (_, i) => DAY0 + i * 3600_000),
  temp: Array.from({ length: HOURS }, (_, i) => 24 - 8 * Math.cos((i % 24 - 3) / 24 * 2 * Math.PI)),
  rh: Array.from({ length: HOURS }, (_, i) => 50 + 25 * Math.cos((i % 24 - 3) / 24 * 2 * Math.PI)),
  rain: new Array(HOURS).fill(0), speed: new Array(HOURS).fill(10), cloud: new Array(HOURS).fill(0), ...change });
const live = { herb: 0.6, woody: 0.9 };
const N = 6, grid = { nx: N, ny: N, cs: 50 };
const flat = (v) => new Float64Array(N * N).fill(v);
const run = (change = {}) => ({ mode: 'argus', tables: T, place, weather: week(), start: 132, hours: 24, grid, Z: flat(200), stationM: 200,
  fuel: flat(1), forest: flat(0), live, ...change });
const bad = (fn, re) => assert.throws(fn, (e) => e instanceof MoistureError && re.test(e.detail), String(re));
const h1 = (r, i) => r.moisture.series[r.moisture.classOf[i]].map((m) => m.h1 * 100);

test('MK5 gives the values worked out by hand from the printed equation, and stays sensible in frost', () => {
  near(mk5(30, 30), (97.7 + 121.8) / 36 - 0.2562);
  near(mk5(40, 10), 138.3 / 46 - 0.0854);
  near(mk5(-6, 50), mk5(0, 50));
  assert.ok(mk5(20, 60) > mk5(20, 40) && mk5(30, 40) < mk5(20, 40));
  for (const v of [NaN, null, '20', Infinity]) { bad(() => mk5(v, 50), /tempC/); bad(() => mk5(20, v), /rh/); }
  bad(() => mk5(20, 101), /rh/);
});

test('rain: the memory falls to 1/e in 24 hours, and the term is the calibrated one', () => {
  const m = rainMemory([10, ...new Array(24).fill(0)]);
  near(m[0], 10); near(m[24], 10 / Math.E);
  near(rainMemory([1, 1])[1], 1 + Math.exp(-1 / 24));
  assert.equal(rainTerm(0), 0);
  near(rainTerm(5), 7.54 * Math.log(6));
  assert.deepEqual({ ...RAIN }, { gain: 7.54, memoryHours: 24, historyHours: 120 });
  for (const r of [[], null, [1, -1], [1, null], [NaN], ['2']]) bad(() => rainMemory(r), /rain/);
});

test('forest without rain is the shaded table by day; rain adds the term, up to the limit', () => {
  const w = week(), cell = { aspect: 180, slopePercent: 0, elevationDiffM: 0 };
  const table = (i) => fineDeadMoisture(T, { ...cell, tempC: w.temp[i], rh: w.rh[i], month: 8, hour: i % 24, shaded: true, latitude: 40 }).percent;
  const s = forestSeries(T, w, place, cell, 132, 140); // 12:00 to 19:00
  s.forEach((v, k) => assert.equal(v, table(132 + k)));
  const wet = week(); wet.rain[130] = 2;
  near(forestSeries(T, wet, place, cell, 132, 133)[0], table(132) + 7.54 * Math.log(1 + 2 * Math.exp(-2 / 24)));
  const flood = week({ rh: new Array(HOURS).fill(99) }); flood.rain[131] = 80;
  assert.equal(forestSeries(T, flood, place, cell, 132, 133)[0], PERCENT.max);
});

test('damp air: the forest value gives way to the FFMC, which remembers the days before; dry air is left as it was', () => {
  const cell = { aspect: 180, slopePercent: 0, elevationDiffM: 0 };
  assert.deepEqual({ ...DAMP }, { begins: 1, full: 0.5 });
  assert.deepEqual([3, 1, 0.75, 0.5, 0].map(dampShare), [0, 0, 0.5, 1, 1]);
  for (const v of [NaN, null, -1, '1']) bad(() => dampShare(v), /deficit/);
  // A damp winter evening like 12 degrees and 88 %: the tables alone stay near 17 %.
  const damp = week({ time: week().time.map((t) => t + 150 * 24 * 3600_000), temp: new Array(HOURS).fill(12), rh: new Array(HOURS).fill(88) });
  const rows = runFwi(damp.time.map((time) => ({ time, temp: 12, rh: 88, ws: 10, prec: 0 })), { lat: 40, lon: 0 }).rows;
  const s = forestSeries(T, damp, place, cell, 132, 140);
  s.forEach((v, k) => near(v, ffmcToMoisture(rows[132 + k].ffmc), 0.05));
  assert.ok(s[0] > fineDeadMoisture(T, { ...cell, tempC: 12, rh: 88, month: 12, hour: 12, shaded: true, latitude: 40 }).percent + 3);
  // Half way, the mean of the two.
  const kPa = airDryness(15, 56), half = week({ temp: new Array(HOURS).fill(15), rh: new Array(HOURS).fill(56) }), k = dampShare(kPa);
  assert.ok(k > 0.4 && k < 0.6);
  const table = fineDeadMoisture(T, { ...cell, tempC: 15, rh: 56, month: 8, hour: 12, shaded: true, latitude: 40 }).percent;
  near(forestSeries(T, half, place, cell, 132, 133)[0], table + k * (ffmcMoisture(half, place, 132, 133)[0] - table));
  const calm = week({ speed: new Array(HOURS).fill(null) });
  bad(() => forestSeries(T, calm, place, cell, 132, 133), /FFMC/);
  bad(() => moistureFromWeather(run({ forest: flat(1), weather: week({ speed: undefined }) })), /speed/);
});

test('evening rule: no fall at the change of table while the air gets moister; the table stands when the air gets drier', () => {
  const cell = { aspect: 180, slopePercent: 0, elevationDiffM: 0 };
  // 30 degrees and 27 % until 19:00, then slightly moister air: the night table alone would fall.
  const w = week({ temp: new Array(HOURS).fill(30), rh: Array.from({ length: HOURS }, (_, i) => (i >= 140 ? 29 : 27)) });
  const table = (hour, rh) => fineDeadMoisture(T, { ...cell, tempC: 30, rh, month: 8, hour, shaded: true, latitude: 40 }).percent;
  assert.ok(table(20, 29) < table(19, 27), 'the case has a false fall to remove');
  const s = forestSeries(T, w, place, cell, 139, 144); // 19:00 to 23:00
  for (const v of s) assert.equal(v, table(19, 27));
  // The same evening when the run starts after dark: the hours before the run are looked at too.
  assert.equal(forestSeries(T, w, place, cell, 142, 143)[0], table(19, 27));
  const dry = week({ temp: w.temp, rh: Array.from({ length: HOURS }, (_, i) => (i >= 140 ? 12 : 27)) });
  assert.equal(forestSeries(T, dry, place, cell, 140, 141)[0], table(20, 12));
  assert.ok(airDryness(30, 12) > airDryness(30, 27));
});

test('Argus mode: shrubs and grass take MK5, forest takes the tables, each hour, with the live moisture chosen', () => {
  const forest = flat(0); forest[7] = 1;
  const r = moistureFromWeather(run({ forest })), w = week();
  h1(r, 0).forEach((v, k) => near(v, mk5(w.temp[132 + k], w.rh[132 + k])));
  const trees = forestSeries(T, w, place, { aspect: 0, slopePercent: 0, elevationDiffM: 0 }, 132, 156);
  h1(r, 7).forEach((v, k) => near(v, trees[k]));
  assert.equal(r.moisture.series.length, 2);
  for (const list of r.moisture.series) {
    assert.equal(list.length, 24);
    for (const m of list) { near(m.h10 - m.h1, 0.01); near(m.h100 - m.h1, 0.02); assert.equal(m.herb, 0.6); assert.equal(m.woody, 0.9); }
  }
  assert.deepEqual(r.notes, { noStation: false, heights: null, classes: [{ wet: false, far: false, atLeast: false }, { wet: false, far: false, atLeast: false }] });
  // Rain changes forest only.
  const w2 = week(); w2.rain[125] = 6;
  const wet = moistureFromWeather(run({ forest, weather: w2 }));
  assert.deepEqual(h1(wet, 0), h1(r, 0));
  assert.ok(h1(wet, 7)[0] > h1(r, 7)[0] + 5);
});

test('height: the class of the tables follows the height above the weather point; too far is read with the nearest class and counted', () => {
  const Z = flat(200); for (let i = 0; i < N * N; i++) Z[i] = i < N ? 1000 : i >= N * (N - 1) ? 600 : 200;
  const fuel = flat(1); fuel[1] = 0; // cannot burn: not counted
  const far = (x) => fuel.reduce((s, f, i) => s + (f > 0 && x.notes.classes[x.moisture.classOf[i]].far ? 1 : 0), 0);
  const r = moistureFromWeather(run({ forest: flat(1), Z, fuel }));
  assert.equal(far(r), N - 1);
  const top = h1(r, 0)[0], level = h1(r, 2 * N)[0], middle = h1(r, N * N - 1)[0];
  assert.ok(top > level && middle > level);
  const none = moistureFromWeather(run({ forest: flat(1), Z, stationM: null }));
  assert.equal(none.notes.noStation, true); assert.equal(far(none), 0);
});

test('Reference mode: the published tables at the first hour, with nothing of Argus in them', () => {
  const Z = flat(0); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) Z[y * N + x] = 200 - 25 * y; // 50 % slope to the south
  const w = week(); w.rain[131] = 20;
  const r = moistureFromWeather(run({ mode: 'reference', Z, weather: w, start: 133 }));
  const want = (shaded) => fineDeadMoisture(T, { tempC: w.temp[133], rh: w.rh[133], month: 8, hour: 13, aspect: 180, slopePercent: 50, shaded, elevationDiffM: 0, latitude: 40 }).percent;
  assert.equal(r.moisture.series[0].length, 1);
  near(h1(r, 14)[0], want(false));
  near(h1(moistureFromWeather(run({ mode: 'reference', Z, start: 133, weather: week({ cloud: new Array(HOURS).fill(80) }) })), 14)[0], want(true));
  near(h1(moistureFromWeather(run({ mode: 'reference', Z, start: 133, forest: flat(1) })), 14)[0], want(true));
  assert.notEqual(want(true), want(false));
  assert.doesNotThrow(() => moistureFromWeather(run({ mode: 'reference', start: 3 })), 'no rain history needed');
});

test('bad input is refused with a clear message', () => {
  bad(() => moistureFromWeather(run({ mode: 'other' })), /mode/);
  bad(() => moistureFromWeather(run({ forest: flat(1), start: 100 })), /120 hours before/);
  assert.doesNotThrow(() => moistureFromWeather(run({ start: 100 })), 'no forest: no rain needed');
  bad(() => moistureFromWeather(run({ start: 150 })), /cover the run/);
  bad(() => moistureFromWeather(run({ start: 1.5 })), /cover the run/);
  bad(() => moistureFromWeather(run({ hours: 0 })), /cover the run/);
  bad(() => moistureFromWeather(run({ Z: new Float64Array(3) })), /heights/);
  bad(() => moistureFromWeather(run({ forest: flat(0.5) })), /forest/);
  bad(() => moistureFromWeather(run({ fuel: flat(0) })), /can burn/);
  bad(() => moistureFromWeather(run({ live: { herb: 60, woody: 0.9 } })), /live/);
  bad(() => moistureFromWeather(run({ stationM: NaN })), /height of the weather point/);
  bad(() => moistureFromWeather(run({ place: { latitude: 40 } })), /longitude/);
  bad(() => moistureFromWeather(run({ forest: flat(1), place: { latitude: -30, longitude: 0 } })), /southern/);
  bad(() => moistureFromWeather(run({ weather: null })), /weather/);
  bad(() => moistureFromWeather(run({ forest: flat(1), weather: week({ rain: undefined }) })), /rain/);
  bad(() => moistureFromWeather(run({ mode: 'reference', weather: week({ cloud: undefined }) })), /cloud/);
  const gap = week(); gap.time[50] += 3600_000;
  bad(() => moistureFromWeather(run({ weather: gap })), /hour by hour/);
  const hole = week(); hole.rh[140] = null;
  bad(() => moistureFromWeather(run({ weather: hole })), /rh/);
});

const n = 31;
const fire = (change = {}) => ({ mode: 'argus', models: [sb.get('SH5')], Z: new Float64Array(n * n), fuel: new Float64Array(n * n).fill(1), nx: n, ny: n, cs: 50,
  src: [[15, 15]], weather: { wind10Kmh: new Array(6).fill(10), windFromDeg: new Array(6).fill(270) }, month: 8, minutes: 120, ...change });
const set = (h) => ({ h1: h, h10: h + 0.01, h100: h + 0.02, ...live });
const refused = (moisture, re, change) => assert.throws(() => simulateRothermel(fire({ moisture, ...change })), (e) => e instanceof EngineError && e.code === 'INVALID_INPUT' && re.test(e.detail), String(re));

test('engine: one class gives exactly the run of the same hourly list, and of one set in Reference mode', () => {
  const list = [0.05, 0.08, 0.11, 0.12, 0.13, 0.14].map(set), classOf = new Uint8Array(n * n);
  assert.deepEqual(simulateRothermel(fire({ moisture: { classOf, series: [list] } })), simulateRothermel(fire({ moisture: list })));
  assert.deepEqual(simulateRothermel(fire({ mode: 'reference', moisture: { classOf, series: [[list[0]]] } })), simulateRothermel(fire({ mode: 'reference', moisture: list[0] })));
});

test('engine: the fire is slower on the moister half of the map', () => {
  const classOf = Uint8Array.from({ length: n * n }, (_, i) => (i % n < 15 ? 1 : 0));
  const T2 = simulateRothermel(fire({ moisture: { classOf, series: [[set(0.05)], [set(0.12)]] }, weather: { wind10Kmh: [0], windFromDeg: [0] }, minutes: 1440 }));
  assert.ok(T2[15 * n + 20] < 1e8, 'reached');
  assert.ok(T2[15 * n + 20] < T2[15 * n + 10], `${T2[15 * n + 20]} vs ${T2[15 * n + 10]}`);
});

test('engine: bad moisture classes are refused', () => {
  const classOf = new Uint8Array(n * n);
  refused({ classOf, series: [] }, /classes/);
  refused({ classOf: new Uint8Array(4), series: [[set(0.05)]] }, /classOf/);
  refused({ classOf: new Uint8Array(n * n).fill(1), series: [[set(0.05)]] }, /does not exist/);
  refused({ classOf, series: [[]] }, /hours/);
  refused({ classOf, series: [[{ ...set(0.05), h1: NaN }]] }, /h1/);
  refused({ classOf, series: [[set(0.05), set(0.06)]] }, /Reference/, { mode: 'reference' });
});

test('a run with moisture from the weather goes through the engine in both modes', () => {
  const fuel = new Float64Array(n * n).fill(1), forest = Float64Array.from({ length: n * n }, (_, i) => +(i % n > 15));
  for (const mode of ['argus', 'reference']) {
    const { moisture } = moistureFromWeather(run({ mode, grid: { nx: n, ny: n, cs: 50 }, Z: new Float64Array(n * n), stationM: 0, fuel, forest, hours: 6 }));
    assert.ok(simulateRothermel(fire({ mode, moisture })).some((t) => t > 0 && t < 1e8), mode);
  }
});

test('weather by height: each cell takes the weather at its own height, and the height classes serve only what is not covered', () => {
  const w = week(), low = { ...week(), elevation: 200 }, high = { ...week({ temp: w.temp.map((t) => t - 6), rh: w.rh.map((h) => h - 20) }), elevation: 1200 };
  const Z = flat(200); Z[1] = 700; Z[2] = 1200; Z[3] = 1300; Z[4] = 2000; Z[5] = 100;
  const byHeight = [low, high], open = moistureFromWeather(run({ Z, byHeight }));
  near(h1(open, 0)[0], mk5(w.temp[132], w.rh[132]));
  near(h1(open, 1)[0], mk5(w.temp[132] - 3, w.rh[132] - 10));
  for (const i of [2, 3, 4]) near(h1(open, i)[0], mk5(w.temp[132] - 6, w.rh[132] - 20));
  near(h1(open, 5)[0], h1(open, 0)[0]);
  assert.deepEqual(open.notes.heights, { count: 2, low: 200, high: 1200 });
  const trees = moistureFromWeather(run({ Z, byHeight, forest: flat(1) })), farAt = (i) => trees.notes.classes[trees.moisture.classOf[i]].far;
  assert.equal(h1(trees, 2)[0], forestSeries(T, high, place, { aspect: 0, slopePercent: 0, elevationDiffM: 0 }, 132, 133)[0]);
  assert.deepEqual([0, 1, 2, 3, 4].map(farAt), [false, false, false, false, true], 'only the cell 800 m above the highest forecast');
  bad(() => moistureFromWeather(run({ byHeight: [low] })), /two heights/);
  bad(() => moistureFromWeather(run({ byHeight: [high, low] })), /lowest to the highest/);
  bad(() => moistureFromWeather(run({ byHeight, mode: 'reference' })), /argus/);
  bad(() => moistureFromWeather(run({ byHeight: [low, { ...high, time: high.time.map((t) => t + 3600_000) }] })), /hours of the run/);
  bad(() => moistureFromWeather(run({ byHeight: [low, { ...high, elevation: NaN }] })), /height of a forecast/);
  bad(() => moistureFromWeather(run({ forest: flat(1), byHeight: [low, { ...high, rain: undefined }] })), /rain/);
});
