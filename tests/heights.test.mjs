// Weather at several heights (SPREAD_MODEL.md, 4.5 and 4.8): which places are asked for, the request, and the weather between two heights.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placesAtHeights, orderByHeight, weatherAtHeight, HEIGHTS } from '../site/js/heights.js';
import { parsePlaces, getForecasts, MAX_PLACES } from '../site/js/weather.js';

const n = 51, corners = [[-8, 41], [-7, 41], [-7, 40], [-8, 40]];
// Ground that rises evenly from north (row 0) to south.
const slope = (top) => Float64Array.from({ length: n * n }, (_, i) => top * Math.floor(i / n) / (n - 1));
const ask = (over = {}) => placesAtHeights({ Z: slope(1500), fuel: new Float64Array(n * n).fill(1), nx: n, ny: n, centreCell: [25, 25], corners, pointM: 750, ...over });

test('places: about 300 m apart, up to the lowest and highest ground, near the fire and inside the square', () => {
  const p = ask();
  assert.ok(p.length <= HEIGHTS.MAX);
  const all = [...p.map((x) => x.height), 750].sort((a, b) => a - b);
  assert.ok(all[0] <= HEIGHTS.CLOSE_M && all.at(-1) >= 1500 - HEIGHTS.CLOSE_M);
  for (let i = 1; i < all.length; i++) assert.ok(all[i] - all[i - 1] <= 475, String(all));
  for (const x of p) {
    assert.ok(Math.abs(x.longitude + 7.5) < 0.011, 'straight up or down the slope from the fire');
    assert.ok(Math.abs((41 - x.latitude) * 1500 - x.height) < 40, 'the place is where that height is');
  }
});

test('places: never more than the limit; almost level ground asks for nothing; ground that cannot burn is not used', () => {
  assert.equal(ask({ Z: slope(5000), pointM: 0 }).length, HEIGHTS.MAX);
  assert.equal(HEIGHTS.MAX + 1, MAX_PLACES);
  assert.deepEqual(ask({ Z: slope(90), pointM: 45 }), []);
  const fuel = Float64Array.from({ length: n * n }, (_, i) => +(Math.floor(i / n) <= 25));
  assert.ok(ask({ fuel }).every((p) => p.height <= 750));
  assert.deepEqual(ask({ fuel: new Float64Array(n * n) }), []);
  const cliff = Float64Array.from({ length: n * n }, (_, i) => (i < n ? 1500 : 750)); // nothing between the two heights
  assert.deepEqual(ask({ Z: cliff }).map((p) => p.height), [1500]);
  assert.throws(() => ask({ pointM: NaN }), /height/);
  assert.throws(() => ask({ Z: new Float64Array(3) }), /one value per cell/);
});

const at = (elevation, temp, rh, rain) => ({ time: [0, 1], elevation, temp, rh, rain });

test('weather between two heights is on the straight line; beyond them it stays; missing rain stays missing', () => {
  const list = orderByHeight([at(1000, [10, 8], [80, 90], [4, null]), at(200, [20, 18], [40, 50], [0, 0]), at(230, [1, 1], [1, 1], [1, 1]), at(null, [0, 0], [0, 0], [0, 0])]);
  assert.deepEqual(list.map((w) => w.elevation), [200, 1000], 'too close to the first ones, or of unknown height: left out');
  const mid = weatherAtHeight(list, 600);
  assert.deepEqual([mid.temp, mid.rh, mid.rain], [[15, 13], [60, 70], [2, null]]);
  assert.equal(weatherAtHeight(list, 200), list[0]);
  assert.equal(weatherAtHeight(list, 50), list[0]);
  assert.equal(weatherAtHeight(list, 1800), list[1]);
  assert.equal(weatherAtHeight([at(0, [1], [1]), at(100, [2], [2])], 50).rain, undefined);
  assert.throws(() => weatherAtHeight([], 5), /missing/);
  assert.throws(() => weatherAtHeight(list, NaN), /missing/);
});

const answer = (t0 = 0, over = {}) => ({ elevation: 300, hourly: { time: [t0, t0 + 3600], wind_speed_10m: [1, 1], wind_direction_10m: [1, 1], relative_humidity_2m: [50, 50], temperature_2m: [20, 20], ...over } });

test('several places in one request: every place with the same hours, or nothing', async (t) => {
  assert.equal(parsePlaces([answer(), answer()], 2).length, 2);
  assert.equal(parsePlaces(answer(), 1).length, 1);
  assert.throws(() => parsePlaces([answer()], 2), /every place/);
  assert.throws(() => parsePlaces({ error: true }, 2), /every place/);
  assert.throws(() => parsePlaces([answer(), answer(3600)], 2), /different hours/);
  assert.throws(() => parsePlaces([answer(), answer(0, { temperature_2m: null })], 2), /missing/);
  let asked;
  t.mock.method(globalThis, 'fetch', async (u) => { asked = new URL(u); return new Response(JSON.stringify([answer(), answer()]), { headers: { 'content-type': 'application/json' } }); });
  assert.equal((await getForecasts([{ latitude: 40, longitude: -8 }, { latitude: 40.1, longitude: -7.9 }], { model: 'ecmwf_ifs025' })).length, 2);
  assert.equal(asked.searchParams.get('latitude'), '40.0000,40.1000');
  assert.equal(asked.searchParams.get('longitude'), '-8.0000,-7.9000');
  assert.equal(asked.searchParams.get('models'), 'ecmwf_ifs025');
  await assert.rejects(getForecasts([]), /places/);
  await assert.rejects(getForecasts(new Array(MAX_PLACES + 1).fill({ latitude: 40, longitude: -8 })), /places/);
  await assert.rejects(getForecasts([{ latitude: 95, longitude: 0 }]), /outside/);
});
