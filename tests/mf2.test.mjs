import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windFrom, addArome, aromeUrl, parseArome, alignArome, getArome, runCandidates, AROME_LAYERS, AROME_HOURS } from '../site/js/mf2.js';

const H = 3_600_000;
const RUN = Date.UTC(2026, 11, 22, 0); // 22 Dec 00 UTC
const stamp = (ms) => new Date(ms).toISOString().slice(0, 16); // 2026-12-22T10:00, as the service writes it

// An answer: one row per hour of the run, in a shuffled order, with a stray hour and a duplicate.
function answer({ run = RUN, hours = AROME_HOURS, skip = {}, patch = {} } = {}) {
  const rows = Array.from({ length: hours }, (_, k) => {
    const row = { datetime: stamp(run + k * H) };
    for (const [v, layer] of Object.entries(AROME_LAYERS)) row[layer] = v === 'pressure_msl' ? 1020 + k / 10 : 10 + k / 10;
    return row;
  }).reverse();
  rows.splice(3, 0, { datetime: stamp(run - 2 * 24 * H), [AROME_LAYERS.temperature_2m]: 99 });
  for (const [k, p] of Object.entries(patch)) Object.assign(rows.find((r) => r.datetime === stamp(run + Number(k) * H)), p);
  for (const [k, v] of Object.entries(skip)) delete rows.find((r) => r.datetime === stamp(run + Number(k) * H))[AROME_LAYERS[v]];
  rows.forEach((r) => { r['arome.10m.windbarbs.continent'] = [4.16, 1.05]; }); // blows toward the east-north-east
  return { x: 1, y: 2, data: rows, fwi: [] };
}

test('the two newest runs are at 00 or 12 UTC, newest first', () => {
  const c = runCandidates(Date.UTC(2026, 11, 22, 15, 13));
  assert.deepEqual(c.map((t) => new Date(t).toISOString()), ['2026-12-22T12:00:00.000Z', '2026-12-22T00:00:00.000Z']);
  assert.deepEqual(runCandidates(Date.UTC(2026, 11, 22, 3)).map((t) => new Date(t).getUTCHours()), [0, 12]);
});

test('the address asks the seven layers (the wind layer gives direction too) for the 48 hours of a run in Web Mercator', () => {
  const u = new URL(aromeUrl(38.72, -9.14, RUN));
  const p = u.searchParams;
  assert.equal(u.host, 'mf2.ipma.pt');
  assert.equal(p.get('request'), 'GetFeatureInfo');
  assert.equal(p.get('srs'), 'EPSG:3857');
  assert.equal(p.get('info_format'), 'application/json');
  assert.equal(p.get('reference_time'), '2026-12-22T00:00:00');
  const times = p.get('time').split(',');
  assert.equal(times.length, 48);
  assert.equal(times[0], '2026-12-22T00:00:00');
  assert.equal(times[47], '2026-12-23T23:00:00');
  assert.equal(p.get('query_layers').split(',').length, 8);
  assert.equal(p.get('layers'), null);
  const [x0, y0, x1, y1] = p.get('bbox').split(',').map(Number);
  assert.ok(Math.abs((x0 + x1) / 2 - -1017460) < 10, 'x of Lisbon in metres');
  assert.ok(Math.abs((y0 + y1) / 2 - 4681648) < 10, 'y of Lisbon in metres');
  assert.equal(x1 - x0, 1000);
});

test('the address refuses points outside the area and runs that are not 00 or 12 UTC', () => {
  assert.throws(() => aromeUrl(60, 0, RUN), RangeError);
  assert.throws(() => aromeUrl(38.7, 20, RUN), RangeError);
  assert.throws(() => aromeUrl(NaN, -9, RUN), RangeError);
  assert.throws(() => aromeUrl(38.7, -9.1, RUN + 3 * H), RangeError);
  assert.throws(() => aromeUrl(38.7, -9.1, NaN), RangeError);
});

test('parse places rows by time whatever their order, and ignores stray and unknown rows', () => {
  const r = parseArome(answer(), RUN);
  assert.equal(r.time.length, 48);
  assert.equal(r.time[0], RUN);
  assert.equal(r.values.temperature_2m[0], 10);
  assert.equal(r.values.temperature_2m[47], 14.7);
  assert.equal(r.values.pressure_msl[10], 1021);
  const messy = answer();
  messy.data.push(null, 5, { datetime: 7 }, { datetime: 'not a time', [AROME_LAYERS.temperature_2m]: 3 }, { datetime: `${stamp(RUN)}:00`, [AROME_LAYERS.temperature_2m]: 1 });
  assert.equal(parseArome(messy, RUN).values.temperature_2m[0], 10);
});

test('the wind direction is where the wind comes from, from its east and north parts', () => {
  assert.ok(Math.abs(windFrom(0, -5) - 0) < 1e-9); // blowing south: comes from the north
  assert.ok(Math.abs(windFrom(-5, 0) - 90) < 1e-9); // blowing west: comes from the east
  assert.ok(Math.abs(windFrom(0, 5) - 180) < 1e-9);
  assert.ok(Math.abs(windFrom(5, 0) - 270) < 1e-9);
  assert.ok(Math.abs(windFrom(4.16, 1.05) - 255.8) < 0.1);
  assert.equal(windFrom(0, 0), null);
  assert.equal(windFrom('a', 1), null);
  const r = parseArome(answer(), RUN);
  assert.ok(Math.abs(r.values.wind_direction_10m[5] - 255.8) < 0.1);
  const bad = answer(); bad.data[0]['arome.10m.windbarbs.continent'] = [];
  assert.equal(parseArome(bad, RUN).values.wind_direction_10m.filter((x) => x === null).length, 1 + 0 + 0); // only that hour is missing
});

test('missing, non-numeric and out-of-range values are missing, tiny negative rain is 0', () => {
  const r = parseArome(answer({
    skip: { 5: 'dew_point_2m' },
    patch: { 6: { [AROME_LAYERS.temperature_2m]: null, [AROME_LAYERS.wind_speed_10m]: 'x' }, 7: { [AROME_LAYERS.pressure_msl]: 200, [AROME_LAYERS.wind_gusts_10m]: -5 }, 8: { [AROME_LAYERS.precipitation]: -0.0009765625 } },
  }), RUN);
  assert.equal(r.values.dew_point_2m[5], null);
  assert.equal(r.values.temperature_2m[6], null);
  assert.equal(r.values.wind_speed_10m[6], null);
  assert.equal(r.values.pressure_msl[7], null);
  assert.equal(r.values.wind_gusts_10m[7], null);
  assert.equal(r.values.precipitation[8], 0);
  assert.equal(r.values.dew_point_2m[4], 10.4);
});

test('an answer with fewer than 24 usable temperature hours, or no data, is refused', () => {
  assert.throws(() => parseArome(answer({ hours: 23 }), RUN), /too few/);
  assert.equal(parseArome(answer({ hours: 24 }), RUN).values.temperature_2m[23], 12.3);
  assert.throws(() => parseArome({}, RUN), /no data/);
  assert.throws(() => parseArome(null, RUN), /no data/);
  assert.throws(() => parseArome({ data: 'x' }, RUN), /no data/);
  assert.throws(() => parseArome({ data: [] }, RUN), /too few/);
});

test('align puts the series on another axis: null outside the 48 hours, and null when too little overlaps', () => {
  const arome = parseArome(answer(), RUN);
  const axis = Array.from({ length: 7 * 24 }, (_, k) => RUN + k * H);
  const a = alignArome(arome, axis);
  assert.equal(a.values.temperature_2m.length, 168);
  assert.equal(a.values.temperature_2m[0], 10);
  assert.equal(a.values.temperature_2m[47], 14.7);
  assert.equal(a.values.temperature_2m[48], null);
  assert.equal(a.hours, 48);
  const earlier = alignArome(parseArome(answer({ run: RUN - 12 * H }), RUN - 12 * H), axis);
  assert.equal(earlier.values.temperature_2m[0], 11.2);
  assert.equal(earlier.hours, 36);
  assert.equal(alignArome(arome, axis.map((t) => t + 100 * H)), null);
  assert.equal(alignArome(arome, axis.map((t) => t + 30 * 60_000)), null);
});

function fakeFetch(answers, seen = []) {
  return async (url) => {
    seen.push(new URL(url).searchParams.get('reference_time'));
    const body = answers.shift();
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(body) };
  };
}

test('getArome takes the newest run, and the one before when the newest is empty', async () => {
  const now = Date.UTC(2026, 11, 22, 15);
  const seen = [];
  const r = await getArome(38.72, -9.14, { now, fetchImpl: fakeFetch([answer({ run: RUN }) ], seen) });
  assert.equal(r.run, Date.UTC(2026, 11, 22, 12));
  const seen2 = [];
  const older = await getArome(38.72, -9.14, { now, fetchImpl: fakeFetch([{ data: [] }, answer({ run: RUN })], seen2) });
  assert.equal(older.run, RUN);
  assert.deepEqual(seen2, ['2026-12-22T12:00:00', '2026-12-22T00:00:00']);
});

test('getArome throws when no run gives enough, and when the request is cancelled', async () => {
  const now = Date.UTC(2026, 11, 22, 15);
  await assert.rejects(getArome(38.72, -9.14, { now, fetchImpl: fakeFetch([{ data: [] }, { data: [] }]) }), /too few/);
  await assert.rejects(getArome(38.72, -9.14, { now, fetchImpl: async () => ({ ok: false, status: 500, headers: { get: () => null }, text: async () => '' }) }), /HTTP/);
  const ctrl = new AbortController();
  ctrl.abort(new Error('cancelled'));
  let calls = 0;
  const realLike = async (url, init) => { calls++; if (init.signal.aborted) throw init.signal.reason; return { ok: true, status: 200, headers: { get: () => null }, text: async () => '{}' }; };
  await assert.rejects(getArome(38.72, -9.14, { now, signal: ctrl.signal, fetchImpl: realLike }), /cancelled/);
  assert.equal(calls, 1, 'no second run is tried after a cancel');
  await assert.rejects(getArome(70, 0, { now, fetchImpl: fakeFetch([]) }), RangeError);
});

test('addArome adds the model on the hours of the comparison, and leaves the answer alone without usable AROME-PT', () => {
  const axis = Array.from({ length: 168 }, (_, k) => RUN + k * H);
  const vars = Object.keys(AROME_LAYERS);
  const data = { time: axis, models: ['ecmwf_ifs025'], values: Object.fromEntries(vars.map((v) => [v, { ecmwf_ifs025: axis.map(() => 1) }])) };
  const arome = parseArome(answer(), RUN);
  const out = addArome(data, arome);
  assert.deepEqual(out.models, ['ecmwf_ifs025', 'ipma_arome']);
  assert.equal(out.values.temperature_2m.ipma_arome.length, 168);
  assert.equal(out.values.temperature_2m.ipma_arome[5], 10.5);
  assert.equal(out.values.temperature_2m.ipma_arome[100], null);
  assert.equal(out.values.precipitation.ecmwf_ifs025.length, 168);
  assert.equal(data.models.length, 1, 'the original answer is not changed');
  assert.equal(addArome(data, null), data);
  assert.equal(addArome(data, parseArome(answer({ run: RUN - 200 * H }), RUN - 200 * H)), data, 'no overlap');
});

test('addArome leaves AROME-PT out when a charted variable has no value at all (a chart cannot draw an empty line)', () => {
  const axis = Array.from({ length: 168 }, (_, k) => RUN + k * H);
  const vars = [...Object.keys(AROME_LAYERS), 'wind_direction_10m'];
  const data = { time: axis, models: ['ecmwf_ifs025'], values: Object.fromEntries(vars.map((v) => [v, { ecmwf_ifs025: axis.map(() => 1) }])) };
  const noGusts = Object.fromEntries(Array.from({ length: AROME_HOURS }, (_, k) => [k, 'wind_gusts_10m']));
  const arome = parseArome(answer({ skip: noGusts }), RUN);
  assert.equal(addArome(data, arome), data);
  const noDirection = parseArome(answer(), RUN);
  noDirection.values.wind_direction_10m.fill(null); // not charted: AROME-PT stays
  assert.deepEqual(addArome(data, noDirection).models, ['ecmwf_ifs025', 'ipma_arome']);
});
