// The national fuel map as the page reads it, with made-up squares: no network and no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { checkFuelMap, classesOfMap, commonValues, gridFuel, gridFuelMap, loadFuelMap, reasonOf, sameGround, squareNumbers, toUtm29 } from '../site/js/fuel-map.js';
import { gridAround } from '../site/js/geo.js';
import { buildJob, codesByNumber, loadChoices, runNotes } from '../site/js/simulation.js';
import { simulateRothermel } from '../site/js/engine.js';
import { checkRegion } from '../site/js/validate.js';

const COVERS = ['1.1.1.1', '5.1.2.1', '6.1.1.1'], FUELS = [227, 234, 233];
const index = (change = {}) => ({
  format: 'argus-fuel-map', version: 1, date: '2027-01-01', lastFireYear: 2025, crs: 'EPSG:32629',
  west: 560000, north: 4440000, cell: 25, width: 60, height: 40, side: 32, folder: '2027-01-01-ab12cd34',
  values: [null, { cover: '1.1.1.1', fuel: null, step: 1 }, { cover: '5.1.2.1', fuel: 227, step: 1 },
    { cover: '5.1.2.1', fuel: 234, step: 3 }, { cover: '6.1.1.1', fuel: 234, step: 5 }, { cover: '6.1.1.1', fuel: 233, step: 1 }],
  files: ['0-0', '0-1', '1-0'], ...change,
});
const check = (change) => checkFuelMap(index(change), COVERS, FUELS);

// A grey PNG of 8 bits. The check sums are left at 0: the reader relies on the one inside the packed data.
function png(side, at) {
  const chunk = (kind, body) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(body.length);
    return Buffer.concat([size, Buffer.from(kind), body, Buffer.alloc(4)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(side, 0); head.writeUInt32BE(side, 4); head[8] = 8;
  const rows = Buffer.alloc((side + 1) * side);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) rows[y * (side + 1) + 1 + x] = at(y, x);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const numberAt = (r, c) => 1 + ((r * 7 + c * 3) % 5); // of the whole map
const answer = (body, type = 'image/png') => new Response(body, { headers: { 'content-type': type } });
const server = (asked = []) => async (url) => {
  asked.push(url);
  const [, r, c] = /(\d+)-(\d+)\.png$/.exec(url).map(Number);
  return answer(png(32, (y, x) => numberAt(r * 32 + y, c * 32 + x)));
};
const BASE = 'https://maps.example/fuel/';
// Longitude and latitude near the corner of the map, by small steps from a first guess.
function lonLat(e, n) {
  let lon = -8.3, lat = 40.1;
  for (let i = 0; i < 20; i++) { const [x, y] = toUtm29(lon, lat); lon += (e - x) / 85000; lat += (n - y) / 111000; }
  return [lon, lat];
}

test('longitude and latitude to UTM zone 29, against values of PROJ', () => {
  for (const [lon, lat, e, n] of [[-9.5, 38.78, 456570.2478, 4292482.0984], [-7.93, 37.02, 595180.9867, 4097626.1879],
    [-6.2, 41.6, 733347.0622, 4609153.3804], [-9, 42.15, 500000, 4666430.7714]]) {
    const [x, y] = toUtm29(lon, lat);
    assert.ok(Math.abs(x - e) < 0.001 && Math.abs(y - n) < 0.001, `${x} ${y}`);
  }
});

test('a good index is accepted, anything unknown or out of place refuses it whole', () => {
  assert.equal(check().values[2].fuel, 227);
  const v = index().values;
  for (const bad of [{ format: 'x' }, { version: 2 }, { crs: 'EPSG:3763' }, { date: 'today' }, { date: '2027-13-01' }, { lastFireYear: '2025' }, { west: null },
    { cell: 0 }, { width: 1.5 }, { side: 9999 }, { folder: '../other' }, { folder: 'a/b' }, { values: v.slice(1) }, { values: [null] },
    { values: Array(257).fill(null).map((_, i) => (i ? v[1] : null)) },
    { values: [null, { cover: '9.9', fuel: 227, step: 1 }] }, { values: [null, { cover: '5.1.2.1', fuel: 999, step: 1 }] },
    { values: [null, { cover: '5.1.2.1', step: 1 }] }, { values: [null, { cover: '5.1.2.1', fuel: 227, step: 0 }] },
    { files: [] }, { files: ['0-2'] }, { files: ['2-0'] }, { files: ['../0-0'] }, { files: [1] }]) {
    assert.throws(() => check(bad), RangeError, JSON.stringify(bad));
  }
  for (const bad of [null, 3, 'text', []]) assert.throws(() => checkFuelMap(bad, COVERS, FUELS), RangeError);
});

test('larger cells take the most common fuel, whatever the reasons for it', () => {
  const { values } = check();
  assert.deepEqual([...commonValues(Uint8Array.from([2, 2, 3, 3, 4, 2, 4, 5, 3]), 1, 1, 3, values)], [3], 'four of fuel 234 for two reasons against three of 227');
  assert.deepEqual([...commonValues(Uint8Array.from([0, 0, 2, 2, 0, 0, 0, 2]), 2, 1, 2, values)], [0, 2], 'less than half known is outside');
  assert.deepEqual([...commonValues(Uint8Array.from([1, 0, 1, 2]), 1, 1, 2, values)], [1], 'land that does not burn counts like a fuel');
  assert.throws(() => commonValues(new Uint8Array(3), 1, 1, 2, values), RangeError);
});

test('a square of the wrong size, colour or number is refused', () => {
  const map = check(), good = new Uint8ClampedArray(32 * 32 * 4).fill(255);
  for (let i = 0; i < good.length; i += 4) good.fill(2, i, i + 3);
  const read = (change) => { const data = good.slice(); change?.(data); return squareNumbers({ width: 32, height: 32, data }, map); };
  assert.ok(read().every((v) => v === 2));
  assert.throws(() => read((d) => d.fill(6, 40, 43)), /no meaning/);
  assert.throws(() => read((d) => { d[41] = 3; }), /grey/);
  assert.throws(() => read((d) => { d[43] = 0; }), /grey/);
  assert.throws(() => squareNumbers({ width: 16, height: 16, data: good.slice(0, 1024) }, map), /not 32/);
});

test('a grid across four squares gives the number of each place, 0 where there is no square', async () => {
  const map = check(), asked = [], [lon, lat] = lonLat(560000 + 32 * 25, 4440000 - 32 * 25);
  const { corners } = gridAround(lon, lat, 20, 12, 25);
  const { value, outside } = await gridFuelMap({ base: BASE, map, corners, nx: 20, ny: 12, cs: 25, fetchImpl: server(asked) });
  assert.deepEqual(asked.sort(), ['0-0', '0-1', '1-0'].map((f) => `${BASE}2027-01-01-ab12cd34/${f}.png`), 'only the squares in the list');
  let empty = 0;
  const [[west, north], , [east, south]] = corners;
  for (let y = 0, i = 0; y < 12; y++) {
    for (let x = 0; x < 20; x++, i++) {
      const [e, n] = toUtm29(west + ((x + 0.5) / 20) * (east - west), north - ((y + 0.5) / 12) * (north - south));
      const c = Math.floor((e - 560000) / 25), r = Math.floor((4440000 - n) / 25), missing = r >= 32 && c >= 32;
      if (missing) empty++;
      assert.equal(value[i], missing ? 0 : numberAt(r, c));
    }
  }
  assert.ok(empty > 0);
  assert.equal(outside, empty);
});

test('a grid away from the map asks for nothing', async () => {
  const asked = [], { corners } = gridAround(-3.7, 40.4, 5, 5, 30);
  const { value, outside } = await gridFuelMap({ base: BASE, map: check(), corners, nx: 5, ny: 5, cs: 30, fetchImpl: server(asked) });
  assert.deepEqual([asked.length, outside, value.length], [0, 25, 25]);
});

test('one square that fails, fails the whole reading', async () => {
  const [lon, lat] = lonLat(560000 + 32 * 25, 4440000 - 32 * 25), { corners } = gridAround(lon, lat, 20, 12, 25);
  const run = (fetchImpl, more) => gridFuelMap({ base: BASE, map: check(), corners, nx: 20, ny: 12, cs: 25, fetchImpl, ...more });
  const but = (other) => (url) => (url.endsWith('1-0.png') ? other() : server()(url));
  await assert.rejects(run(but(() => new Response('', { status: 404 }))), { code: 'HTTP' });
  await assert.rejects(run(but(() => answer('sign in', 'text/html'))), { code: 'NOT_IMAGE' });
  await assert.rejects(run(but(() => answer(png(32, () => 1).subarray(0, 60)))), RangeError);
  await assert.rejects(run(but(() => answer(png(16, () => 1)))), RangeError);
  await assert.rejects(run(but(() => { throw new TypeError('no connection'); })), { code: 'NETWORK' });
  await assert.rejects(run(server(), { signal: AbortSignal.abort() }), { code: 'ABORTED' });
  const damaged = png(32, () => 1);
  damaged[60] ^= 255;
  await assert.rejects(run(but(() => answer(damaged))), RangeError);
  await assert.rejects(gridFuelMap({ base: BASE, map: check(), corners: [], nx: 2, ny: 2, cs: 25 }), RangeError);
});

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const choices = loadChoices([{ group: 'portugal', file: read('regions/portugal/fuels.json'), variant: 'simulation-files' }],
  read('tables/scott-burgan-2005-moisture-scenarios.json'), undefined, read('fuels/anderson-1982.json'));
const crosswalk = read('regions/portugal/crosswalk-cos2025.json'), codes = codesByNumber(choices);

test('the reason of a fuel: nothing where land cover decided, measured apart from estimated, and a text for each', () => {
  const said = [[227, 1, null], [null, 1, null], [null, 2, null], [234, 3, 'open'], [null, 4, 'burnt_0'], [235, 4, 'burnt_1_5'], [null, 5, 'burnt_0'], [233, 5, 'burnt_1_10'],
    [233, 6, 'burnt_2_5'], [4, 7, 'burnt_10'], [233, 70, 'burnt_6_9'], [234, 111, 'shrubs_seen'], [222, 112, 'shrubs_likely'], [232, 111, 'grass_seen'], [232, 112, 'grass_likely'], [232, 3, 'open']];
  for (const [fuel, step, reason] of said) assert.equal(reasonOf({ fuel, step }), reason, `${fuel} ${step}`);
  for (const l of ['en', 'pt']) {
    const { point, sim, details } = read(`site/locales/${l}.json`);
    for (const [, , reason] of said) assert.ok(reason === null || point['why_' + reason], `${l}: ${reason}`);
    assert.ok(sim.fuel_map_failed && details.item_fuel_map && details.item_fuel_cover);
  }
});

test('the values of the map become land cover classes with the fuel of the map', () => {
  const map = checkFuelMap(index({ values: [null, { cover: '5.1.2.1', fuel: 234, step: 3 }, { cover: '2.1.1.1', fuel: null, step: 2 }, { cover: '5.1.2.1', fuel: 4, step: 7 }, { cover: '5.1.2.1', fuel: 233, step: 70, bare: true }] }),
    crosswalk.classes.map((c) => c.code), codes.keys());
  const [open, wet, tall, young] = classesOfMap(map, crosswalk.classes, codes);
  assert.deepEqual([open.fuel, open.trees, open.code, open.reason], ['V-MAb', 'forest', '5.1.2.1', 'open']);
  assert.deepEqual([wet.fuel, wet.irrigated], [null, true]);
  assert.equal(tall.fuel, 'FM4');
  assert.deepEqual([tall.trees, young.trees, young.fuel], ['forest', 'none', 'V-MAa']);
  for (const bare of [false, 1, 'yes', null]) assert.throws(() => checkFuelMap(index({ values: [null, { cover: '5.1.2.1', fuel: 233, step: 70, bare }] }), ['5.1.2.1'], [233]), /burnt trees/);
});

test('model 4 of Anderson: offered by no control, with the wind factor of open ground on the 10 m wind', () => {
  assert.ok(!choices.fuels.some((f) => f.code === 'FM4'));
  const { model } = choices.mapOnly[0];
  assert.ok(Math.abs(model.waf.value - 1.83 / Math.log(22.16 / 0.78) / 1.15) < 1e-12);
  assert.throws(() => loadChoices([{ group: 'portugal', file: read('regions/portugal/fuels.json') }], read('tables/scott-burgan-2005-moisture-scenarios.json'), undefined,
    { ...read('fuels/anderson-1982.json'), models: read('fuels/anderson-1982.json').models.filter((m) => m.number !== 4) }), /FM4/);
});

test('fuel of a grid: from the map; from land cover, said so, where the map fails; the ground of the start is kept', async () => {
  const [lon, lat] = lonLat(560000 + 16 * 25, 4440000 - 16 * 25), { corners } = gridAround(lon, lat, 5, 5, 25);
  const cos = png(5, () => 0), land = { url: 'https://cos.example/wms', crosswalk, getMap: null };
  const at = (what) => async (url) => {
    if (url.startsWith('https://cos.example/')) return answer(cos);
    if (url.endsWith('index.json')) return what === 'no index' ? new Response('', { status: 404 }) : new Response(JSON.stringify(index()), { headers: { 'content-type': 'application/json' } });
    return what === 'no square' ? new Response('', { status: 404 }) : server()(url);
  };
  const classes = crosswalk.classes, black = { ...land, crosswalk: { layer: 'x', classes: [{ ...classes.find((c) => c.code === '5.1.2.1'), colour: '#000000' }] } };
  const get = (what, more) => gridFuel({ getMap: () => loadFuelMap(BASE, classes, codes, { fetchImpl: at(what) }), land: black, corners, nx: 5, ny: 5, cs: 25, fetchImpl: at(what), ...more });
  const good = await get();
  assert.deepEqual([good.from, good.lastFireYear, good.classes.length], ['map', 2025, 5]);
  const values = index().values;
  assert.ok([...good.cls].every((k) => good.classes[k].code === values[k + 1].cover));
  for (const what of ['no index', 'no square']) {
    const r = await get(what);
    assert.deepEqual([r.from, r.mapFailed, [...new Set(r.cls)]], ['cover', true, [0]], what);
  }
  const none = await get('', { getMap: null });
  assert.deepEqual([none.from, none.mapFailed], ['cover', false]);
  await assert.rejects(get('', { signal: AbortSignal.abort() }));
  assert.equal(sameGround(good.classes[2], good.classes), 2);
  assert.equal(black.crosswalk.classes[0].code, black.crosswalk.classes[sameGround(good.classes[2], black.crosswalk.classes)].code);
  assert.equal(sameGround({ code: '9.9.9.9' }, good.classes), -1);
  assert.deepEqual(runNotes({ T: [0, 5], fuelMapFailed: true }, (k) => k), ['sim.fuel_map_failed']);
});

test('a run over the map burns its fuels in both modes, FM4 included', () => {
  const map = checkFuelMap(index({ values: [null, { cover: '5.1.2.1', fuel: 4, step: 7 }, { cover: '5.1.2.1', fuel: null, step: 4 }] }), crosswalk.classes.map((c) => c.code), codes.keys());
  const n = 21, cls = Int16Array.from({ length: n * n }, (_, i) => (i % n < 6 ? 1 : 0)), T0 = Date.UTC(2026, 6, 15, 10);
  const weather = { time: Array.from({ length: 4 }, (_, i) => T0 + i * 36e5), speed: Array(4).fill(15), wdir: Array(4).fill(90) };
  for (const mode of ['reference', 'argus']) {
    const job = buildJob({ choice: { mode, dead: 'D2', live: 'L2', hours: 3 }, choices, grid: { nx: n, ny: n, cs: 30, centreCell: [10, 10] }, weather, startIndex: 0,
      terrain: { Z: new Float64Array(n * n), noData: new Uint8Array(n * n) }, landcover: { cls, classes: classesOfMap(map, crosswalk.classes, codes), group: 'portugal', stands: read('regions/portugal/stands.json').stands } });
    assert.equal(job.models[0].code, 'FM4');
    delete job.moistureNotes; delete job.liveNotes; delete job.weather.own;
    const T = simulateRothermel(job);
    const burnt = [...T.keys()].filter((i) => T[i] < 1e8);
    assert.ok(burnt.length > 50, `${mode}: ${burnt.length} cells`);
    assert.ok(burnt.every((i) => i % n >= 6), `${mode}: fire on land that does not burn`);
  }
});

test('burnt pine without trees: no crown fire and no shelter, in both modes; with its trees both', () => {
  const at = (bare) => classesOfMap(checkFuelMap(index({ values: [null, { cover: '5.1.2.1', fuel: 233, step: 70, ...(bare && { bare }) }] }), ['5.1.2.1'], [233]), crosswalk.classes, codes);
  const weather = { time: [0, 1, 2, 3].map((i) => Date.UTC(2026, 6, 15, 10 + i)), speed: Array(4).fill(30), wdir: Array(4).fill(270) };
  for (const mode of ['reference', 'argus']) {
    const [bare, trees] = [true, false].map((b) => buildJob({ choice: { mode, dead: 'D1', live: 'L1', hours: 3 }, choices, grid: { nx: 5, ny: 5, cs: 30, centreCell: [2, 2] }, weather, startIndex: 0,
      terrain: { Z: new Float64Array(25), noData: new Uint8Array(25) }, landcover: { cls: new Int16Array(25), classes: at(b), group: 'portugal', stands: read('regions/portugal/stands.json').stands } }));
    assert.ok(bare.noTrees.every((v) => v === 1) && trees.noTrees.every((v) => v === 0), mode);
    assert.ok(bare.crown.standOf.every((v) => v === 0) && trees.crown.standOf.every((v) => v > 0), mode);
  }
});

test('the region file may name the folder of the map: https or a relative folder, nothing else', () => {
  const region = read('regions/portugal/region.json'), at = (map) => checkRegion({ ...region, fuel: { ...region.fuel, map } });
  for (const good of [undefined, 'https://maps.example/fuel/', '../../maps/fuel/', 'fuel/']) assert.deepEqual(at(good), [], good);
  for (const bad of ['https://maps.example/fuel', 'http://maps.example/', '/etc/', '//evil.example/', 'javascript:x/', 5, null, '']) assert.equal(at(bad).length, 1, String(bad));
});
