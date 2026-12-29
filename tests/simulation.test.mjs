// Page helpers for a Rothermel run: choices from the data files, the worker job, burnt area, edge check, bad input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadChoices, moisturePercents, buildJob, burntAreaPerHour, burntBounds, pointSlope, heightPlaces, HOURS, FROM_WEATHER, ownDead, ownWind, nearestPoint, deadMoistureMet } from '../site/js/simulation.js';
import { simulateRothermel } from '../site/js/engine.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const files = () => [
  { group: 'portugal', file: read('regions/portugal/fuels.json'), variant: 'simulation-files' },
  { group: 'scott-burgan', file: read('fuels/scott-burgan-2005.json') },
];
const scenarios = () => read('tables/scott-burgan-2005-moisture-scenarios.json');
const choices = loadChoices(files(), scenarios(), undefined, read('fuels/anderson-1982.json'));
const grid = { nx: 31, ny: 31, cs: 30, centreCell: [15, 15] };
const terrain = { Z: new Float64Array(961), noData: new Uint8Array(961) }; // flat, every cell with a height
const T0 = Date.UTC(2026, 6, 15, 10); // 15 July 2026, 10:00 UTC
const weather = { time: Array.from({ length: 48 }, (_, i) => T0 + i * 3600e3), speed: Array(48).fill(15), wdir: Array(48).fill(270) };
const choice = { mode: 'reference', fuelId: 'scott-burgan:GR4', dead: 'D2', live: 'L2', hours: 3, noTrees: false };

test('choices: Portuguese and Scott and Burgan models, ids unique, scenarios checked', () => {
  const ids = choices.fuels.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(choices.fuels.filter((f) => f.group === 'portugal').length, 18);
  assert.equal(choices.fuels.filter((f) => f.group === 'scott-burgan').length, 40);
  assert.ok(ids.includes('portugal:M-ESC') && ids.includes('scott-burgan:GR4'));
  assert.deepEqual(moisturePercents(choices.scenarios, 'D2', 'L2'), { h1: 6, h10: 7, h100: 8, herb: 60, woody: 90 });
});

test('choices: a bad file is refused whole', () => {
  const bad = files(); bad[1].file.models[0].depth = -1;
  assert.throws(() => loadChoices(bad, scenarios()), /refused/);
  assert.throws(() => loadChoices([], scenarios()), /no fuel model files/);
  assert.throws(() => loadChoices([{ group: '', file: read('fuels/scott-burgan-2005.json') }], scenarios()));
  assert.throws(() => loadChoices([files()[1], files()[1]], scenarios()), /twice/);
  const s = scenarios(); s.dead.D1.h1 = 0;
  assert.throws(() => loadChoices(files(), s));
  assert.throws(() => loadChoices(files(), null));
});

test('job: the worker runs it, in both modes, and the ignition burns first', () => {
  for (const mode of ['reference', 'argus']) {
    const job = buildJob({ choice: { ...choice, mode }, choices, grid, terrain, weather, startIndex: 2 });
    assert.equal(job.month, 7);
    assert.equal(job.weather.wind10Kmh.length, 3);
    const T = simulateRothermel(job);
    assert.equal(T[15 * 31 + 15], 0);
    assert.ok(T[15 * 31 + 17] > 0 && T[15 * 31 + 17] < 1e9, mode);
  }
});

test('job: bad input is refused with a clear message', () => {
  const ok = { choice, choices, grid, terrain, weather, startIndex: 0 };
  const cases = [
    { ...ok, choice: { ...choice, mode: 'fast' } }, { ...ok, choice: { ...choice, hours: 5 } }, { ...ok, choice: { ...choice, noTrees: 'no' } }, { ...ok, choice: { ...choice, noTrees: undefined } }, { ...ok, choice: { ...choice, fuelId: 'x' } },
    { ...ok, choice: { ...choice, dead: 'D9' } }, { ...ok, choice: null }, { ...ok, grid: null }, { ...ok, grid: { ...grid, cs: 0 } },
    { ...ok, startIndex: -1 }, { ...ok, startIndex: 46 }, { ...ok, startIndex: 1.5 }, { ...ok, weather: null },
    { ...ok, weather: { ...weather, time: [Number.NaN, 1, 2, 3, 4] } },
    { ...ok, terrain: undefined }, { ...ok, terrain: { Z: new Float64Array(10), noData: terrain.noData } }, { ...ok, terrain: { Z: terrain.Z } },
  ];
  for (const c of cases) assert.throws(() => buildJob(c), (e) => e instanceof Error, JSON.stringify(Object.keys(c)));
  assert.deepEqual(HOURS, [3, 6, 12, 24]);
});

test('job: real heights reach the engine, and a cell without height cannot burn', () => {
  const Z = Float64Array.from({ length: 961 }, (_, i) => 100 + 10 * (i % 31)); // rising to the east
  const noData = new Uint8Array(961); noData[15 * 31 + 16] = 1;
  const job = buildJob({ choice, choices, grid, terrain: { Z, noData }, weather, startIndex: 0 });
  assert.equal(job.Z[30], 400);
  assert.equal(job.fuel[15 * 31 + 16], 0);
  assert.equal(job.fuel[0], 1);
  const T = simulateRothermel(job);
  assert.equal(T[15 * 31 + 16], 1e9);
  const flat = simulateRothermel(buildJob({ choice, choices, grid, terrain, weather, startIndex: 0 }));
  assert.notDeepEqual(T, flat);
});

test('job: a cell without height takes the nearest height, so no false cliff appears beside it', () => {
  const Z = new Float64Array(961).fill(100), noData = new Uint8Array(961);
  for (let y = 0; y < 31; y++) for (let x = 20; x < 31; x++) { Z[y * 31 + x] = 0; noData[y * 31 + x] = 1; }
  const job = buildJob({ choice, choices, grid, terrain: { Z, noData }, weather, startIndex: 0 });
  assert.ok(job.Z.every((h) => h === 100));
  assert.equal(job.fuel[20], 0);
  assert.equal(Z[20], 0); // the caller's heights are left as they were
});

test('slope at a point: how steep, and the way the ground faces', () => {
  const plane = (east, north) => Float64Array.from({ length: 9 }, (_, i) => 500 + east * ((i % 3) - 1) - north * (Math.floor(i / 3) - 1));
  const up = pointSlope(plane(10, 0), 100); // rises 10 m every 100 m to the east, so it faces west
  assert.ok(Math.abs(up.percent - 10) < 1e-4);
  assert.ok(Math.abs(up.degrees - 5.7106) < 1e-3);
  assert.ok(Math.abs(up.faces - 270) < 1e-3);
  assert.ok(Math.abs(pointSlope(plane(0, 10), 100).faces - 180) < 1e-3); // rises to the north, faces south
  assert.equal(pointSlope(plane(0, 0), 100).faces, null);
  assert.throws(() => pointSlope([1, 2, 3], 100), /3 x 3/);
  assert.throws(() => pointSlope(plane(1, 1), 0));
});

test('burnt area: cumulative hectares from arrival times; never-reached and bad values are not counted', () => {
  const T = Float64Array.from([0, 30, 60, 61, 119, 120, 121, 1e9, NaN, -5]);
  const a = burntAreaPerHour(T, 3, 100); // 1 ha per cell
  assert.deepEqual(Array.from(a), [3, 6, 7]); // 0, 30, 60 in hour 1; 61, 119, 120 in hour 2; 121 in hour 3
  assert.throws(() => burntAreaPerHour(null, 3, 100));
  assert.throws(() => burntAreaPerHour(T, 0, 100));
  assert.throws(() => burntAreaPerHour(T, 3, 0));
});

test('a Portuguese model with a second wind adjustment for no trees runs in both modes, and the choice changes the fire', () => {
  const run = (mode, noTrees) => simulateRothermel(buildJob({ choice: { ...choice, mode, fuelId: 'portugal:V-MMa', noTrees }, choices, grid, terrain, weather, startIndex: 0 }));
  for (const mode of ['reference', 'argus']) {
    const withTrees = run(mode, false), without = run(mode, true);
    assert.equal(withTrees[15 * 31 + 15], 0);
    if (mode === 'argus') assert.notEqual(withTrees[15 * 31 + 20], without[15 * 31 + 20]);
  }
});

test('burnt bounds: the box around reached cells; null when nothing burnt', () => {
  const n = 6, T = new Float64Array(n * n).fill(1e9);
  assert.equal(burntBounds(T, n, n), null);
  T[2 * n + 1] = 0; T[4 * n + 3] = 90; T[3 * n + 5] = 200;
  assert.deepEqual(burntBounds(T, n, n), { x0: 1, x1: 5, y0: 2, y1: 4 });
  assert.throws(() => burntBounds(T, 5, 5));
  assert.throws(() => burntBounds(null, 6, 6));
});

const { classes } = read('regions/portugal/crosswalk-cos2025.json');
const cl = (code) => classes.findIndex((c) => c.code === code);
// 31 x 31 cells of one class, changed where paint(x, y) returns another code (or -1: nothing on the map).
const cover = (code, paint = () => null) => ({
  classes, group: 'portugal',
  cls: Int16Array.from({ length: 961 }, (_, i) => {
    const other = paint(i % 31, Math.floor(i / 31));
    return other === -1 ? -1 : cl(other || code);
  }),
});
const mapped = (landcover, over = {}) => buildJob({ choice, choices, grid, terrain, weather, startIndex: 0, landcover, ...over });

test('land cover: each cell takes the model and tree mark of its class', () => {
  const job = mapped(cover('6.1.1.1', (x) => (x > 20 ? '5.1.2.1' : null)));
  assert.deepEqual(job.models.map((m) => m.code), ['V-MAa', 'M-PIN']);
  assert.deepEqual([job.fuel[0], job.fuel[30]], [1, 2]);
  assert.deepEqual([job.noTrees[0], job.noTrees[30]], [1, 0]); // shrubland: scattered trees at most; pine forest
  const T = simulateRothermel(job);
  assert.equal(T[15 * 31 + 15], 0);
  assert.ok(T[15 * 31 + 17] < 1e9);
});

test('land cover: the fuel menu is not used', () => {
  const job = mapped(cover('6.1.1.1'), { choice: { ...choice, fuelId: undefined, noTrees: undefined } });
  assert.deepEqual(job.models.map((m) => m.code), ['V-MAa']);
});

test('land cover: water, ground outside the map and cells without height do not burn', () => {
  const noData = new Uint8Array(961); noData[15 * 31 + 14] = 1;
  // A river north to south east of the start, and nothing mapped along the northern rows.
  const job = mapped(cover('6.1.1.1', (x, y) => (y < 3 ? -1 : x === 18 ? '9.1.1.1' : null)), { terrain: { Z: terrain.Z, noData } });
  assert.deepEqual([job.fuel[0], job.fuel[15 * 31 + 18], job.fuel[15 * 31 + 14]], [0, 0, 0]);
  const T = simulateRothermel(job);
  for (let y = 3; y < 31; y++) assert.equal(T[y * 31 + 25], 1e9, `row ${y}: across the river`);
  assert.equal(T[1 * 31 + 15], 1e9);
});

test('land cover: a fire cannot start where nothing burns, and bad input is refused', () => {
  const start = (other) => cover('6.1.1.1', (x, y) => (x === 15 && y === 15 ? other : null));
  assert.throws(() => mapped(start('7.1.2.1')), (e) => e.code === 'NO_FUEL');
  assert.throws(() => mapped(start(-1)), (e) => e.code === 'OUTSIDE_MAP');
  assert.throws(() => mapped(cover('9.3.4.1')), (e) => e.code === 'NO_FUEL');
  const ok = cover('6.1.1.1');
  assert.throws(() => mapped({ ...ok, cls: new Int16Array(10) }), /match the grid/);
  assert.throws(() => mapped({ ...ok, cls: undefined }), /match the grid/);
  assert.throws(() => mapped({ ...ok, classes: null }), /missing/);
  assert.throws(() => mapped({ ...ok, cls: new Int16Array(961).fill(500) }), /unknown land cover class/);
  assert.throws(() => mapped({ ...ok, group: 'nowhere' }), /not loaded/);
});

test('land cover: every burnable class of the COS2025 crosswalk has a loaded model', () => {
  for (const c of classes.filter((k) => k.fuel !== null)) assert.equal(mapped(cover(c.code)).models[0].code, c.fuel, c.code);
});

test('land cover: forest gets the canopy of its typical stand; Reference mode slows down under it, in Argus mode the crowns can burn', () => {
  const { stands } = read('regions/portugal/stands.json');
  const land = cover('5.1.2.1', (x) => (x > 25 ? '6.1.1.1' : null));
  const job = (mode, trees) => mapped({ ...land, stands: trees }, { choice: { ...choice, mode } });
  const withTrees = job('reference', stands), without = job('reference');
  assert.deepEqual([withTrees.canopy.coverPercent[0], withTrees.canopy.heightM[0]], [38, 11.1]);
  assert.deepEqual([withTrees.canopy.coverPercent[30], withTrees.canopy.heightM[30]], [0, 0], 'scattered trees count as open');
  assert.equal(without.canopy, null);
  const at = 15 * 31 + 18;
  assert.ok(simulateRothermel(withTrees)[at] > 2 * simulateRothermel(without)[at]);
  const argus = job('argus', stands), noCrowns = simulateRothermel({ ...argus, crown: null });
  assert.deepEqual(noCrowns, simulateRothermel(job('argus')), 'the published wind factors already count the trees');
  assert.ok(simulateRothermel(argus).every((t, i) => t <= noCrowns[i]), 'crowns never slow a fire down');
  assert.deepEqual([argus.crown.standOf[30], argus.crown.stands[argus.crown.standOf[0] - 1].canopyDensity], [0, 0.073]);
  assert.equal(without.crown, null);
  assert.throws(() => mapped({ ...land, stands }, { choices: loadChoices(files(), scenarios()) }), /FM10/);
  assert.throws(() => job('reference', []), /no typical stand/);
});

// Moisture from the weather: eight days of forecast, the run starting at 13:00 of the sixth day.
const withTables = loadChoices(files(), scenarios(), read('tables/rothermel-1983-fine-dead-moisture.json'));
const D0 = Date.UTC(2026, 6, 10);
const eight = (over = {}) => ({ time: Array.from({ length: 192 }, (_, i) => D0 + i * 3600e3), speed: Array(192).fill(15), wdir: Array(192).fill(270),
  temp: Array(192).fill(30), rh: Array(192).fill(30), rain: Array(192).fill(0), cloud: Array(192).fill(0), elevation: 0, ...over });
const fromWeather = (over = {}, c = {}) => buildJob({ choice: { ...choice, mode: 'argus', dead: FROM_WEATHER, ...c }, choices: withTables, grid, terrain, weather: eight(),
  startIndex: 133, place: { latitude: 40, longitude: -8 }, ...over });
const dead1 = (job, i = 0) => job.moisture.series[job.moisture.classOf[i]][0].h1 * 100;

test('job: moisture from the weather, open ground and forest, runs in both modes and keeps the live scenario', () => {
  const open = fromWeather({}, { noTrees: true }), forest = fromWeather({}, { noTrees: false });
  assert.ok(Math.abs(dead1(open) - ((97.7 + 4.06 * 30) / 36 - 0.00854 * 30)) < 1e-9);
  assert.ok(dead1(forest) > dead1(open));
  assert.equal(open.moisture.series[0].length, 3);
  assert.deepEqual([open.moisture.series[0][0].herb, open.moisture.series[0][0].woody], [0.6, 0.9]);
  assert.deepEqual(open.moistureNotes, { noStation: false, heights: null, classes: [{ wet: false, far: false, atLeast: false }] });
  const reference = fromWeather({}, { mode: 'reference' });
  assert.equal(reference.moisture.series[0].length, 1);
  for (const job of [open, forest, reference]) assert.ok(simulateRothermel(job).some((t) => t > 0 && t < 1e9));
  const scenario = buildJob({ choice, choices, grid, terrain, weather, startIndex: 0 });
  assert.equal(scenario.moistureNotes, null);
  assert.equal(scenario.moisture.h1, 0.06);
});

test('job: rain in the days before moistens the forest and gives a warning for shrubs and grass', () => {
  const rain = Array(192).fill(0); rain[110] = 4;
  const wet = eight({ rain });
  assert.ok(dead1(fromWeather({ weather: wet })) > dead1(fromWeather()) + 5);
  assert.equal(fromWeather({ weather: wet }).moistureNotes.classes[0].wet, false, 'no open ground');
  assert.equal(fromWeather({ weather: wet }, { noTrees: true }).moistureNotes.classes[0].wet, true);
  const old = Array(192).fill(0); old[60] = 4; // more than 48 hours before
  assert.equal(fromWeather({ weather: eight({ rain: old }) }, { noTrees: true }).moistureNotes.classes[0].wet, false);
  const during = Array(192).fill(0); during[135] = 1; // in the last hour of the run
  assert.equal(fromWeather({ weather: eight({ rain: during }) }, { noTrees: true }).moistureNotes.classes[0].wet, true);
  assert.equal(fromWeather({ weather: eight({ rain: undefined }) }, { noTrees: true }).moistureNotes.classes[0].wet, null, 'unknown is said, not guessed');
});

test('job: land cover decides which cells take the forest reading', () => {
  const classes = [{ fuel: 'M-PIN', trees: 'forest' }, { fuel: 'V-MAa', trees: 'sparse' }];
  const cls = Int16Array.from({ length: 961 }, (_, i) => (i % 31 < 16 ? 0 : 1));
  const job = fromWeather({ landcover: { cls, classes, group: 'portugal' } });
  assert.equal(job.moisture.series.length, 2);
  assert.ok(dead1(job, 0) > dead1(job, 30));
});

test('job: weather without the rain or cloud it needs is refused with its own code, never guessed', () => {
  const refused = (over, c) => assert.throws(() => fromWeather(over, c), (e) => e.code === 'NO_MOISTURE_WEATHER');
  const hole = Array(192).fill(0); hole[90] = null;
  refused({ weather: eight({ rain: hole }) });
  refused({ weather: eight({ rain: undefined }) });
  refused({ startIndex: 100 });
  refused({ weather: eight({ cloud: Array(192).fill(null) }) }, { mode: 'reference' });
  assert.doesNotThrow(() => fromWeather({ weather: eight({ rain: hole }) }, { noTrees: true }), 'open ground does not use the rain');
  assert.throws(() => fromWeather({ choices }), /tables are not loaded/);
  assert.throws(() => fromWeather({ place: undefined }), /place/);
  assert.throws(() => fromWeather({}, { live: 'L9' }), /live/);
  assert.throws(() => loadChoices(files(), scenarios(), { format: 'other' }));
});

test('own wind: 0 to 150 km/h and a direction, held for the whole run in both modes; anything else is refused', () => {
  assert.deepEqual(ownWind({ speed: '42,5', from: '337.5' }), { speed: 42.5, from: 337.5 });
  assert.deepEqual(ownWind({ speed: 0, from: 0 }), { speed: 0, from: 0 });
  for (const v of ['', ' ', '-1', '151', 'x', null, undefined, NaN, Infinity]) assert.equal(ownWind({ speed: v, from: 0 }), null, String(v));
  for (const v of ['', '360', '-1', 'N', null, undefined]) assert.equal(ownWind({ speed: 10, from: v }), null, String(v));
  for (const v of [null, undefined, 40]) assert.equal(ownWind(v), null);
  assert.deepEqual([0, 11, 12, 180, 349, 359].map(nearestPoint), [0, 0, 22.5, 180, 0, 0]);
  for (const mode of ['reference', 'argus']) {
    const job = (wind) => buildJob({ choice: { ...choice, mode, wind }, choices, grid, terrain, weather, startIndex: 0 });
    const own = job({ speed: 40, from: 270 }), forecast = job(null);
    assert.deepEqual(own.weather, { wind10Kmh: Array(choice.hours).fill(40), windFromDeg: Array(choice.hours).fill(270), own: true });
    assert.equal(forecast.weather.own, false);
    assert.deepEqual(forecast.weather.wind10Kmh, weather.speed.slice(0, choice.hours));
    assert.deepEqual(own.moisture, forecast.moisture, 'the moisture does not depend on it');
    const T = simulateRothermel(own);
    assert.ok(T[15 * 31 + 17] < T[15 * 31 + 13], 'runs east with a west wind');
    assert.throws(() => job({ speed: 200, from: 0 }), /0 to 150/);
  }
});

test('own dead fuel moisture: three values from 1 to 60 %, a decimal comma is read, anything else is refused', () => {
  assert.deepEqual(ownDead({ h1: '6', h10: '7,5', h100: 8 }), { h1: 6, h10: 7.5, h100: 8 });
  for (const v of ['', ' ', '0', '61', '-3', 'x', null, undefined, NaN, Infinity]) assert.equal(ownDead({ h1: v, h10: 7, h100: 8 }), null, String(v));
  for (const v of [null, undefined, 'D2', 5]) assert.equal(ownDead(v), null);
  const job = buildJob({ choice: { ...choice, dead: { h1: 6, h10: 7, h100: 8 } }, choices, grid, terrain, weather, startIndex: 0 });
  const same = buildJob({ choice, choices, grid, terrain, weather, startIndex: 0 });
  assert.deepEqual(job.moisture, same.moisture);
  assert.equal(job.moistureNotes, null);
  assert.throws(() => buildJob({ choice: { ...choice, dead: { h1: 0, h10: 7, h100: 8 } }, choices, grid, terrain, weather, startIndex: 0 }), /from 1 to 60/);
});

test('moisture the fire met: range and average per hour, by class and hour; null where nothing burnt', () => {
  const set = (p) => ({ h1: p / 100 });
  const moisture = { classOf: [0, 0, 1, 1, 1], series: [[set(5), set(9), set(12)], [set(7), set(11), set(30)]] };
  const r = deadMoistureMet([0, 30, 60, 61, 1e9], moisture, 3);
  assert.ok(Math.abs(r.min - 5) < 1e-9 && Math.abs(r.max - 11) < 1e-9);
  assert.ok(Math.abs(r.perHour[0] - 6) < 1e-9 && Math.abs(r.perHour[1] - 11) < 1e-9);
  assert.equal(r.perHour[2], null);
  assert.ok(Math.abs(deadMoistureMet([0, 30, 150], { h1: 0.06 }, 3).perHour[2] - 6) < 1e-9);
  assert.equal(deadMoistureMet([0, 1e9], { h1: 0.06 }, 3), null);
  assert.ok(Math.abs(deadMoistureMet([0, 150], { classOf: [0, 0], series: [[set(8)]] }, 3).max - 8) < 1e-9, 'Reference: one value held');
  assert.throws(() => deadMoistureMet([0, 1], moisture, 3), /match/);
  assert.throws(() => deadMoistureMet([0, 1], null, 3), /missing/);
});

test('job: weather at several heights moves the moisture of high ground; a poor set of forecasts falls back to one point', () => {
  const Z = Float64Array.from({ length: 961 }, (_, i) => 40 * Math.floor(i / 31)), hill = { Z, noData: new Uint8Array(961) };
  const heights = [eight(), eight({ elevation: 1200, temp: Array(192).fill(18), rh: Array(192).fill(60) })];
  const job = fromWeather({ terrain: hill, heights }, { noTrees: true }), one = fromWeather({ terrain: hill }, { noTrees: true });
  assert.ok(dead1(job, 960) > dead1(job, 0) + 3);
  assert.equal(dead1(one, 960), dead1(one, 0));
  assert.equal(job.moistureNotes.heights.count, 2);
  assert.ok(simulateRothermel(job).some((t) => t > 0 && t < 1e9));
  // Forecasts that begin a day later than the page's own: the hour of the fire is found by its time.
  const later = heights.map((w) => ({ ...w, time: w.time.map((t) => t - 10 * 3600e3) }));
  assert.equal(fromWeather({ terrain: hill, heights: later }, { noTrees: true }).moistureNotes.heights.count, 2);
  const hole = Array(192).fill(0); hole[90] = null;
  for (const poor of [null, [], [eight()], [eight(), eight({ elevation: 20 })], [eight(), eight({ elevation: null })], heights.map((w) => ({ ...w, time: w.time.map((t) => t + 9e9) }))]) {
    assert.equal(fromWeather({ terrain: hill, heights: poor }, { noTrees: true }).moistureNotes.heights, null);
  }
  assert.equal(fromWeather({ terrain: hill, heights: [eight(), eight({ elevation: 1200, rain: hole })] }, { noTrees: false }).moistureNotes.heights, null);
  assert.equal(fromWeather({ terrain: hill, heights }, { mode: 'reference' }).moistureNotes.heights, null, 'Reference mode stays as published');
});

test('job: places at other heights are asked for only in Argus mode with moisture from the weather, on ground where the fire can start', () => {
  const Z = Float64Array.from({ length: 961 }, (_, i) => 40 * Math.floor(i / 31)), corners = [[-8, 40], [-7.9, 40], [-7.9, 39.9], [-8, 39.9]];
  const ask = (c = {}, over = {}) => heightPlaces({ choice: { ...choice, mode: 'argus', dead: FROM_WEATHER, ...c }, choices: withTables, grid: { ...grid, corners }, terrain: { Z, noData: new Uint8Array(961) },
    landcover: { cls: new Int16Array(961), classes: [{ fuel: 'M-PIN', trees: 'forest' }], group: 'portugal' }, pointM: 600, ...over });
  assert.deepEqual(ask().map((p) => Math.round(p.height / 100)), [0, 3, 9, 12]);
  assert.deepEqual(ask({ mode: 'reference' }), []);
  assert.deepEqual(ask({ dead: { h1: 6, h10: 7, h100: 8 } }), []);
  assert.deepEqual(ask({}, { pointM: null }), []);
  assert.deepEqual(ask({}, { landcover: { cls: new Int16Array(961).fill(-1), classes: [], group: 'portugal' } }), []);
});
