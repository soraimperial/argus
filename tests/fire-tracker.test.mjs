import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TRACK, cleanHotspots, newState, trackStep, trackAll, fireOutline, fireFront, fireProperties } from '../site/js/fire-tracker.js';
import { metresPerDegree } from '../site/js/geo.js';

const LAT0 = 39.5, LON0 = -8;
const m = metresPerDegree(LAT0);
const STEP = TRACK.stepMs;
const T0 = Date.UTC(2026, 7, 10, 0);
// A hotspot x metres east and y metres north of the origin, in the 12 h window number `k` after T0.
const hs = (x, y, k = 0, extra = {}) => ({ lon: LON0 + x / m.lon, lat: LAT0 + y / m.lat, time: T0 + k * STEP + 3600000, ...extra });
const step = (k) => T0 + k * STEP;
const TRI = [[0, 0], [375, 0], [0, 375]];
const valid = (state) => state.fires.filter((f) => f.valid);
const toMetres = ([lon, lat]) => [(lon - LON0) * m.lon, (lat - LAT0) * m.lat];

test('the numbers of the paper', () => {
  assert.equal(TRACK.activeMs, 5 * 86400000);
  assert.equal(TRACK.frontM, 500);
  assert.equal(TRACK.stepMs, 12 * 3600000);
  assert.equal(TRACK.staticAreaM2, 20e6);
  assert.equal(TRACK.staticPerKm2, 20);
  assert.equal(TRACK.joinM, 1000, 'one joining distance for every fire (a decision for Portugal, not the paper)');
});

test('hotspots: low confidence is left out, nominal and high are kept, bad values are refused', () => {
  const rows = [hs(0, 0, 0, { confidence: 'h' }), hs(1, 0, 0, { confidence: 'n' }), hs(2, 0, 0, { confidence: 'l' }), hs(3, 0, 0), hs(4, 0, 0, { frp: 12.5 })];
  const out = cleanHotspots(rows);
  assert.equal(out.length, 4);
  assert.deepEqual(Object.keys(out[0]).sort(), ['frp', 'lat', 'lon', 't']);
  assert.equal(out[3].frp, 12.5);
  assert.throws(() => cleanHotspots(null), TypeError);
  assert.throws(() => cleanHotspots([null]), TypeError);
  assert.throws(() => cleanHotspots([{ lon: 0, lat: 91, time: 1 }]), RangeError);
  assert.throws(() => cleanHotspots([{ lon: 181, lat: 0, time: 1 }]), RangeError);
  assert.throws(() => cleanHotspots([{ lon: 'x', lat: 0, time: 1 }]), RangeError);
  assert.throws(() => cleanHotspots([{ lon: 0, lat: 0, time: NaN }]), TypeError);
  assert.throws(() => cleanHotspots([{ lon: 0, lat: 0, time: 1, frp: -3 }]), RangeError);
  assert.throws(() => cleanHotspots([{ lon: 0, lat: 0, time: 1, confidence: 7 }]), TypeError);
  assert.throws(() => cleanHotspots(new Array(TRACK.maxHotspots + 1).fill(hs(0, 0))), RangeError);
});

test('a new hotspot starts a fire of one pixel; hotspots far apart start separate fires; a step with none changes nothing', () => {
  const s = trackStep(newState(), [hs(0, 0), hs(10000, 0)], step(0));
  assert.equal(valid(s).length, 2);
  assert.deepEqual(s.fires.map((f) => f.id), [1, 2]);
  const p = fireProperties(s.fires[0], step(0));
  assert.ok(Math.abs(p.areaKm2 - 0.1104) < 0.01, `one pixel is about 0.11 km2, got ${p.areaKm2}`);
  assert.equal(p.pixels, 1);
  assert.equal(p.active, true);
  assert.equal(trackStep(s, [], step(1)).fires.length, 2);
});

test('hotspots of one step within 1 km of each other (also through others) are one fire', () => {
  const s = trackStep(newState(), [hs(0, 0), hs(900, 0), hs(1800, 0), hs(8000, 0)], step(0));
  assert.equal(valid(s).length, 2);
  assert.equal(s.fires[0].pixels.length, 3);
});

test('a later step grows the fire it is close to and starts a new fire where it is far', () => {
  let s = trackStep(newState(), TRI.map(([x, y]) => hs(x, y, 0)), step(0));
  s = trackStep(s, [hs(1000, 0, 1), hs(6000, 0, 1)], step(1));
  assert.equal(valid(s).length, 2);
  assert.equal(s.fires[0].pixels.length, 4);
  assert.equal(s.fires[0].tEnd, step(1));
  assert.equal(s.fires[1].pixels.length, 1);
});

test('the old state is not changed by a step', () => {
  const s0 = trackStep(newState(), TRI.map(([x, y]) => hs(x, y, 0)), step(0));
  const before = JSON.stringify(s0);
  trackStep(s0, [hs(900, 0, 1)], step(1));
  assert.equal(JSON.stringify(s0), before);
});

test('two fires that grow together merge: the younger goes into the older and is marked invalid', () => {
  let s = trackStep(newState(), [...TRI.map(([x, y]) => hs(x, y, 0)), ...TRI.map(([x, y]) => hs(x + 2600, y, 0))], step(0));
  assert.equal(valid(s).length, 2, 'the outlines are 1.8 km apart: two fires');
  s = trackStep(s, [hs(1500, 0, 1), hs(1500, 375, 1)], step(1));
  assert.equal(valid(s).length, 1);
  assert.equal(s.fires[0].valid, true);
  assert.equal(s.fires[0].pixels.length, 8);
  assert.equal(s.fires[1].valid, false);
  assert.equal(s.fires[1].reason, 'merged');
  assert.equal(s.fires[1].mergedInto, 1);
  assert.equal(s.fires[0].tStart, step(0));
  assert.equal(fireOutline(s.fires[1]), null);
});

test('a fire is closed after 5 days without a new hotspot: a hotspot on day 5 still joins it, one later starts a new fire', () => {
  const s0 = trackStep(newState(), [hs(0, 0, 0)], step(0));
  const on5 = trackStep(s0, [hs(300, 0, 10)], step(10)); // 10 steps of 12 h = 5 days
  assert.equal(valid(on5).length, 1);
  const after5 = trackStep(s0, [hs(300, 0, 11)], step(11));
  assert.equal(valid(after5).length, 2);
  assert.equal(fireProperties(after5.fires[0], step(11)).active, false);
  assert.equal(fireProperties(after5.fires[1], step(11)).active, true);
});

test('a small fire with more than 20 hotspots per km2 is a static source (a flare) and is dropped; a growing fire is not', () => {
  let s = newState();
  for (let k = 0; k < 3; k++) s = trackStep(s, [hs(k * 4, 0, k)], step(k));
  assert.equal(s.fires[0].valid, false);
  assert.equal(s.fires[0].reason, 'static');
  let g = newState();
  const spots = [[0, 0], [375, 0], [750, 0], [0, 375], [375, 375], [750, 375]];
  for (let k = 0; k < 3; k++) g = trackStep(g, spots.slice(k * 2, k * 2 + 2).map(([x, y]) => hs(x, y, k)), step(k));
  assert.equal(g.fires[0].valid, true);
});

test('the active front is the outline within 500 m of the newest hotspots', () => {
  let s = trackStep(newState(), [[0, 0], [375, 0], [0, 375], [375, 375]].map(([x, y]) => hs(x, y, 0)), step(0));
  s = trackStep(s, [hs(1100, 190, 1)], step(1));
  const fire = s.fires[0];
  assert.equal(valid(s).length, 1);
  const front = fireFront(fire);
  assert.equal(front.type, 'MultiLineString');
  const outlineLength = fireProperties(fire, step(1)).perimeterKm * 1000;
  let frontLength = 0;
  for (const line of front.coordinates) {
    for (let i = 0; i < line.length; i++) {
      const [x, y] = toMetres(line[i]);
      assert.ok(Math.hypot(x - 1100, y - 190) <= 500 + 2, 'every point of the front is within 500 m of the newest hotspot');
      if (i) { const [px, py] = toMetres(line[i - 1]); frontLength += Math.hypot(x - px, y - py); }
    }
  }
  assert.ok(frontLength > 300 && frontLength < outlineLength * 0.6, `front ${frontLength} m of an outline of ${outlineLength} m`);
  assert.equal(fireFront({ ...fire, valid: false }), null);
});

test('the outline is GeoJSON in longitude and latitude and holds the hotspots', () => {
  const s = trackStep(newState(), TRI.map(([x, y]) => hs(x, y, 0)), step(0));
  const g = fireOutline(s.fires[0]);
  assert.equal(g.type, 'MultiPolygon');
  const ring = g.coordinates[0][0];
  assert.deepEqual(ring[0], ring[ring.length - 1]);
  for (const [lon, lat] of ring) assert.ok(lon > -8.02 && lon < -7.98 && lat > 39.49 && lat < 39.51);
});

test('trackAll cuts hotspots into 12 h windows and runs them in order, whatever the order given', () => {
  const rows = [hs(1000, 0, 1), ...TRI.map(([x, y]) => hs(x, y, 0))];
  const s = trackAll(rows);
  assert.equal(valid(s).length, 1);
  assert.equal(s.fires[0].tStart, step(0));
  assert.equal(s.fires[0].tEnd, step(1));
  assert.equal(s.fires[0].pixels.length, 4);
  assert.throws(() => trackAll(null), TypeError);
  assert.throws(() => trackAll([{ lon: 0, lat: 0 }]), TypeError);
});

test('bad calls are refused', () => {
  assert.throws(() => trackStep(null, [], 0), TypeError);
  assert.throws(() => trackStep({ fires: [], nextId: 0 }, [], 0), TypeError);
  assert.throws(() => trackStep(newState(), [], NaN), TypeError);
  const s = trackStep(newState(), [hs(0, 0, 1)], step(1));
  assert.throws(() => trackStep(s, [hs(0, 0, 0)], step(0)), RangeError, 'steps in time order');
  assert.throws(() => trackStep(newState(), [{ lon: 0, lat: 99, time: 1 }], 0), RangeError);
  assert.throws(() => fireProperties({ valid: false }, 0), TypeError);
});
