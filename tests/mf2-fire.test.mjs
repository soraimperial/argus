import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fireDayCandidates, fireUrl, parseFire, alignFire, getFire, FIRE_LAYERS, FIRE_DAYS } from '../site/js/mf2.js';

const D = 86_400_000;
const DAY = Date.UTC(2026, 11, 22); // 22 Dec 00 UTC
const stamp = (ms) => new Date(ms).toISOString().slice(0, 16);

// An answer shaped like the service's: one list per index, entries in no order, one stray day.
function answer({ day = DAY, nullFwi = false, patch = {} } = {}) {
  const out = {};
  for (const [name, [layer]] of Object.entries(FIRE_LAYERS)) {
    out[name] = Array.from({ length: FIRE_DAYS }, (_, k) => ({ [layer]: nullFwi && name === 'fwi' ? null : 1 + k, datetime: stamp(day + (k - 7) * D) })).reverse();
    out[name].push({ [layer]: 99, datetime: stamp(day - 30 * D) });
  }
  for (const [name, v] of Object.entries(patch)) out[name][0][FIRE_LAYERS[name][0]] = v;
  return { x: 1, y: 2, data: [], ...out };
}

test('the two newest reference days are today and yesterday at 00:00 UTC', () => {
  assert.deepEqual(fireDayCandidates(Date.UTC(2026, 11, 22, 15)), [DAY, DAY - D]);
});

test('the address asks the six layers for 7 days before, the day, and 3 after', () => {
  const p = new URL(fireUrl(38.57, -7.91, DAY)).searchParams;
  assert.equal(p.get('reference_time'), '2026-12-22T00:00:00');
  const times = p.get('time').split(',');
  assert.equal(times.length, 11);
  assert.equal(times[0], '2026-12-15T00:00:00');
  assert.equal(times[10], '2026-12-25T00:00:00');
  assert.equal(p.get('query_layers').split(',').length, 6);
});

test('a point outside the area or a bad day is refused', () => {
  assert.throws(() => fireUrl(10, -7.9, DAY), RangeError);
  assert.throws(() => fireUrl(38.5, -7.9, DAY + 3600000), RangeError);
  assert.throws(() => fireUrl(NaN, -7.9, DAY), RangeError);
});

test('an answer is placed by day, stray days dropped, bad values missing', () => {
  const r = parseFire(answer({ patch: { dc: 5000, isi: 'x' } }), DAY);
  assert.equal(r.time.length, 11);
  assert.equal(r.values.fwi[0], 1);
  assert.equal(r.values.fwi[10], 11);
  assert.equal(r.values.dc[10], null); // out of range (the reversed list puts the last day first)
  assert.equal(r.values.isi[10], null); // not a number
});

test('bad answers are refused', () => {
  assert.throws(() => parseFire(null, DAY), /empty/);
  assert.throws(() => parseFire({}, DAY), /too few/);
  assert.throws(() => parseFire(answer({ nullFwi: true }), DAY), /too few/);
  assert.throws(() => parseFire({ fwi: 'x' }, DAY), /too few/);
});

test('each daily value stands for its whole UTC day on an hourly axis', () => {
  const r = parseFire(answer(), DAY);
  const time = Array.from({ length: 48 }, (_, k) => DAY + k * 3_600_000);
  const a = alignFire(r, time);
  assert.equal(a.fwi[0], 8); // 22 Dec = index 7 -> value 8
  assert.equal(a.fwi[23], 8);
  assert.equal(a.fwi[24], 9);
  assert.equal(alignFire(r, [DAY + 30 * D, DAY + 31 * D]), null); // no overlap
});

function fakeFetch(answers, seen = []) {
  return async (url) => {
    seen.push(new URL(url).searchParams.get('reference_time'));
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(answers.shift()) };
  };
}

test('getFire takes today, falls back to yesterday, and throws when both are empty', async () => {
  const now = DAY + 15 * 3_600_000;
  const seen = [];
  const r = await getFire(38.57, -7.91, { now, fetchImpl: fakeFetch([{}, answer({ day: DAY - D })], seen) });
  assert.equal(r.day, DAY - D);
  assert.deepEqual(seen, ['2026-12-22T00:00:00', '2026-12-21T00:00:00']);
  await assert.rejects(getFire(38.57, -7.91, { now, fetchImpl: fakeFetch([{}, {}]) }), /too few/);
});
