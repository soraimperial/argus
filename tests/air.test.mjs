import { test } from 'node:test';
import assert from 'node:assert/strict';
import { airUrl, parseAir, alignAir, getAir } from '../site/js/air.js';

const H = 3600000;
const T0 = Date.UTC(2026, 11, 20);
const answer = (n = 6) => ({ hourly: { time: Array.from({ length: n }, (_, i) => T0 / 1000 + i * 3600), pm10: Array.from({ length: n }, (_, i) => 10 + i), pm2_5: Array.from({ length: n }, (_, i) => 5 + i), carbon_monoxide: Array.from({ length: n }, (_, i) => 150 + i) } });

test('url asks for the three variables, past and forecast days, GMT unix times', () => {
  const u = new URL(airUrl(38.7, -9.1, 14, 3));
  assert.equal(u.host, 'air-quality-api.open-meteo.com');
  assert.equal(u.searchParams.get('hourly'), 'pm10,pm2_5,carbon_monoxide');
  assert.equal(u.searchParams.get('past_days'), '14');
  assert.equal(u.searchParams.get('forecast_days'), '3');
  assert.equal(u.searchParams.get('timeformat'), 'unixtime');
});

test('url refuses bad points and day counts', () => {
  assert.throws(() => airUrl(91, 0), RangeError);
  assert.throws(() => airUrl(0, NaN), RangeError);
  assert.throws(() => airUrl(0, 0, -1), RangeError);
  assert.throws(() => airUrl(0, 0, 93), RangeError);
  assert.throws(() => airUrl(0, 0, 1, 0), RangeError);
  assert.throws(() => airUrl(0, 0, 1, 8), RangeError);
  assert.throws(() => airUrl(0, 0, 1.5), RangeError);
});

test('parse gives times in ms and nulls for missing or impossible values', () => {
  const a = answer(4);
  a.hourly.pm10[1] = null; a.hourly.pm2_5[2] = -3; a.hourly.carbon_monoxide[3] = 'x';
  const r = parseAir(a);
  assert.equal(r.time[0], T0);
  assert.deepEqual([r.pm10[1], r.pm2_5[2], r.carbon_monoxide[3]], [null, null, null]);
  assert.equal(r.pm10[0], 10);
});

test('parse refuses bad answers', () => {
  assert.throws(() => parseAir(null));
  assert.throws(() => parseAir({ hourly: { time: [] } }));
  const noVar = answer(3); delete noVar.hourly.pm10;
  assert.throws(() => parseAir(noVar), /pm10/);
  const short = answer(3); short.hourly.pm2_5.pop();
  assert.throws(() => parseAir(short), /pm2_5/);
  const bad = answer(3); bad.hourly.time[1] = 'x';
  assert.throws(() => parseAir(bad), /bad time/);
});

test('align returns values at exactly the asked hours', () => {
  const r = alignAir(parseAir(answer(6)), [T0 + 2 * H, T0 + 3 * H, T0 + 4 * H]);
  assert.deepEqual(r.pm10, [12, 13, 14]);
  assert.deepEqual(r.carbon_monoxide, [152, 153, 154]);
});

test('align gives null when an hour is missing, has no value, or the input is bad', () => {
  const air = parseAir(answer(6));
  assert.equal(alignAir(air, [T0 + 5 * H, T0 + 6 * H]), null);
  const hole = answer(6); hole.hourly.pm10[3] = null;
  assert.equal(alignAir(parseAir(hole), [T0 + 2 * H, T0 + 3 * H]), null);
  assert.equal(alignAir(null, [T0]), null);
  assert.equal(alignAir(air, []), null);
  assert.equal(alignAir(air, null), null);
});

test('getAir reads the answer through the safe fetch', async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(answer(4)));
  try { assert.equal((await getAir(38.7, -9.1)).time.length, 4); } finally { globalThis.fetch = old; }
});
