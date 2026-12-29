// The ground a run covers grows until the whole fire fits: no result is cut (SPREAD_MODEL.md, 9.5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIDES, firstArea, gridOf, sideTimes, grownArea, coarserArea } from '../site/js/area.js';
import { gridAround } from '../site/js/geo.js';
import { loadFuelModels } from '../site/js/fuels.js';
import { simulateRothermel } from '../site/js/engine.js';

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const model = loadFuelModels(JSON.parse(text('fuels/scott-burgan-2005.json'))).get('GR4');
const place = { lon: -8, lat: 40, bbox: [-9.6, 36.9, -6.1, 42.2], maxCells: 700_000, maxSide: 1199 };
const never = (g) => new Float64Array(g.nx * g.ny).fill(1e9);

test('the first area is the square around the start', () => {
  const area = firstArea({ nx: 299, cs: 40 }), g = gridOf(-8, 40, area), square = gridAround(-8, 40, 299, 299, 40);
  assert.deepEqual([g.nx, g.ny, g.centreCell], [299, 299, [149, 149]]);
  g.corners.flat().forEach((v, i) => assert.ok(Math.abs(v - square.corners.flat()[i]) < 1e-12));
  for (const bad of [{ nx: 300, cs: 40 }, { nx: 1, cs: 40 }, { nx: 299, cs: 0 }, {}]) assert.throws(() => firstArea(bad), RangeError);
  assert.throws(() => gridOf(0, 88, area), RangeError);
});

test('sides: the first time the fire is on each', () => {
  const T = new Float64Array(20).fill(1e9); // 5 x 4
  T[7] = 0; T[5] = 30; T[10] = 20; T[19] = 90;
  assert.deepEqual(sideTimes(T, 5, 4), { west: 20, east: 90, north: null, south: 90 });
  assert.throws(() => sideTimes(T, 4, 4), RangeError);
  assert.throws(() => sideTimes(null, 5, 4), RangeError);
});

test('only the side the fire reached moves out, the more the sooner it got there; a fire inside changes nothing', () => {
  const area = firstArea({ nx: 101, cs: 40 }), g = gridOf(place.lon, place.lat, area), grow = (T) => grownArea({ ...place, area, T, minutes: 360 });
  assert.equal(grow(never(g)), null);
  const at = (t) => { const T = never(g); T[100 * 101 + 50] = t; return grow(T); };
  assert.deepEqual(at(180), { west: 50, east: 50, north: 50, south: 130, cs: 40 });
  assert.equal(at(359).south, 75);
  assert.equal(at(5).south, 200);
  assert.throws(() => grownArea({ ...place, area, T: never(g), minutes: 0 }), RangeError);
});

test('no side goes beyond the region, and one that is already there does not grow', () => {
  const near = { ...place, lon: -9.59 }, area = firstArea({ nx: 101, cs: 40 }), T = never(gridOf(near.lon, near.lat, area));
  T[50 * 101] = 10;
  assert.equal(grownArea({ ...near, area, T, minutes: 360 }), null, 'the box ends 850 m to the west');
  const wide = { west: 22, east: 50, north: 50, south: 50, cs: 40 }, g = gridOf(near.lon, near.lat, wide), all = new Float64Array(g.nx * g.ny);
  assert.equal(grownArea({ ...near, area: wide, T: all, minutes: 360 }).west, 24, 'two cells past the box, no more');
});

test('a very large area takes larger cells, covers the same ground and keeps the start in a cell centre', () => {
  const area = { west: 400, east: 400, north: 300, south: 300, cs: 40 }, g = gridOf(place.lon, place.lat, area);
  const big = grownArea({ ...place, area, T: new Float64Array(g.nx * g.ny).fill(10), minutes: 1440 }), h = gridOf(place.lon, place.lat, big);
  assert.ok(big.cs > 40 && h.nx * h.ny <= place.maxCells && Math.max(h.nx, h.ny) <= place.maxSide);
  for (const s of SIDES) assert.ok(big[s] * big.cs >= 4 * area[s] * 40 - 1, s);
  const coarse = coarserArea(area);
  assert.equal(coarse.cs, 60);
  for (const s of SIDES) assert.ok(coarse[s] * 60 >= area[s] * 40, s);
});

test('a fast fire: the area grows until it fits, and the result is that of a large area from the start', () => {
  const fire = (area) => {
    const g = gridOf(place.lon, place.lat, area), n = g.nx * g.ny;
    return { ...g, T: simulateRothermel({ mode: 'reference', models: [model], nx: g.nx, ny: g.ny, cs: g.cs, Z: new Float64Array(n), fuel: new Float64Array(n).fill(1), src: [g.centreCell],
      weather: { wind10Kmh: [35], windFromDeg: [300] }, moisture: { h1: 0.05, h10: 0.06, h100: 0.07, herb: 0.6, woody: 0.9 }, month: 8, minutes: 180 }) };
  };
  let area = firstArea({ nx: 41, cs: 60 }), r = fire(area), rounds = 0;
  for (let next; (next = grownArea({ ...place, area, T: r.T, minutes: 180 })); rounds++) { area = next; r = fire(area); assert.ok(rounds < 10); }
  assert.ok(rounds >= 1);
  assert.deepEqual(Object.values(sideTimes(r.T, r.nx, r.ny)), [null, null, null, null], 'the whole fire is inside');
  const half = Math.max(...SIDES.map((s) => area[s])) + 5, whole = fire({ west: half, east: half, north: half, south: half, cs: 60 });
  const burnt = (T) => T.reduce((sum, t) => sum + (t < 1e8), 0);
  assert.equal(burnt(r.T), burnt(whole.T));
  for (let y = 0; y < r.ny; y += 3) for (let x = 0; x < r.nx; x += 3) assert.equal(r.T[y * r.nx + x], whole.T[(y - area.north + half) * whole.nx + x - area.west + half]);
});

test('the page never shows a cut fire: it grows before a result is kept, and has no words for a cut one', () => {
  const app = text('site/js/app.js');
  assert.ok(app.indexOf('const larger = grownArea(') > 0 && app.indexOf('const larger = grownArea(') < app.indexOf('done.push({ ...run'));
  for (const l of ['en', 'pt']) assert.equal(JSON.parse(text(`site/locales/${l}.json`)).sim.edge, undefined);
});
