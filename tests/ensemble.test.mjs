import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensembleUrl, parseEnsemble, spread, getEnsemble, askEnsemble, cleanEnsembleModel, ENSEMBLE_OF, ENSEMBLE_VARS } from '../site/js/ensemble.js';
import { chartShape, readAt } from '../site/js/meteogram.js';
import { ensembleBlock } from '../site/js/report.js';
import { COMPARE_MODELS } from '../site/js/models.js';

// Made-up answer: member 0 is the plain key, members 1..N are "_memberNN".
function answer(nMembers = 5, hours = 4) {
  const hourly = { time: Array.from({ length: hours }, (_, i) => 1700000000 + i * 3600) };
  for (const [v, [lo, hi]] of Object.entries(ENSEMBLE_VARS)) {
    const mid = (lo + hi) / 2 > 0 ? Math.min(hi, 20) : 0;
    for (let m = 0; m < nMembers; m++) {
      const key = m === 0 ? v : `${v}_member${String(m).padStart(2, '0')}`;
      hourly[key] = Array.from({ length: hours }, (_, i) => Math.min(hi, Math.max(lo, mid + m + i)));
    }
  }
  return { hourly };
}

test('url asks for the ensemble API, the model and GMT unix times', () => {
  const u = new URL(ensembleUrl(38.7, -9.1));
  assert.equal(u.host, 'ensemble-api.open-meteo.com');
  assert.equal(u.searchParams.get('models'), 'ecmwf_ifs025');
  assert.equal(u.searchParams.get('timeformat'), 'unixtime');
  assert.equal(u.searchParams.get('hourly').split(',').length, Object.keys(ENSEMBLE_VARS).length);
});

test('url refuses bad points, models and days', () => {
  assert.throws(() => ensembleUrl(91, 0), RangeError);
  assert.throws(() => ensembleUrl(0, 181), RangeError);
  assert.throws(() => ensembleUrl(NaN, 0), RangeError);
  assert.throws(() => ensembleUrl(38, -9, 'made_up'), RangeError);
  assert.throws(() => ensembleUrl(38, -9, undefined, 0), RangeError);
  assert.throws(() => ensembleUrl(38, -9, undefined, 16), RangeError);
});

test('parse collects every member of every variable', () => {
  const r = parseEnsemble(answer(5, 4));
  assert.equal(r.count, 5);
  assert.equal(r.time.length, 4);
  assert.equal(r.time[0], 1700000000000);
  assert.equal(r.members.temperature_2m.length, 5);
});

test('parse ignores look-alike keys', () => {
  const a = answer(3, 2);
  a.hourly.temperature_2m_membersX = [999, 999];
  a.hourly.temperature_2m_member = [999, 999];
  assert.equal(parseEnsemble(a).members.temperature_2m.length, 3);
});

test('tiny negative rain is read as zero, a large negative value drops the member', () => {
  const a = answer(5, 4);
  a.hourly.precipitation_member01[1] = -0.03;
  a.hourly.precipitation_member02[1] = -2;
  const r = parseEnsemble(a);
  assert.equal(r.members.precipitation.length, 4);
  assert.ok(r.members.precipitation.every((s) => s.every((x) => x >= 0)));
  assert.equal(r.members.precipitation.some((s) => s[1] === 0), true);
});

test('parse drops a member with a missing or impossible value, keeps the rest', () => {
  const a = answer(5, 4);
  a.hourly.temperature_2m_member02[1] = null;
  a.hourly.temperature_2m_member03[2] = 500;
  const r = parseEnsemble(a);
  assert.equal(r.members.temperature_2m.length, 3);
  assert.equal(r.count, 3);
});

test('parse refuses bad answers', () => {
  assert.throws(() => parseEnsemble(null));
  assert.throws(() => parseEnsemble({}));
  assert.throws(() => parseEnsemble({ hourly: { time: [] } }));
  const noVar = answer(5, 2);
  for (const k of Object.keys(noVar.hourly)) if (k.startsWith('wind_gusts_10m')) delete noVar.hourly[k];
  assert.throws(() => parseEnsemble(noVar), /wind_gusts_10m/);
  const one = answer(1, 2);
  assert.throws(() => parseEnsemble(one), /too few/);
  const badTime = answer(3, 2); badTime.hourly.time[0] = 'x';
  assert.throws(() => parseEnsemble(badTime), /bad time/);
  const shortSeries = answer(3, 3); shortSeries.hourly.temperature_2m.pop();
  assert.equal(parseEnsemble(shortSeries).members.temperature_2m.length, 2);
});

test('spread gives min, percentiles and max per hour', () => {
  const series = Array.from({ length: 10 }, (_, m) => [m + 1, 10 - m]);
  const s = spread(series);
  assert.deepEqual([s.min[0], s.p10[0], s.p50[0], s.p90[0], s.max[0]], [1, 1, 5, 9, 10]);
  assert.deepEqual([s.min[1], s.max[1]], [1, 10]);
  assert.throws(() => spread([[1, 2]]));
  assert.throws(() => spread(null));
});

test('getEnsemble reads the answer through the safe fetch', async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(answer(4, 3)));
  try {
    const r = await getEnsemble(38.7, -9.1);
    assert.equal(r.count, 4);
  } finally { globalThis.fetch = old; }
});

test('each model button of the page has its ensemble, named as the ensemble service does', () => {
  assert.deepEqual(Object.keys(ENSEMBLE_OF), COMPARE_MODELS);
  for (const id of Object.values(ENSEMBLE_OF)) assert.equal(new URL(ensembleUrl(38.7, -9.1, id)).searchParams.get('models'), id);
  assert.throws(() => ensembleUrl(38.7, -9.1, 'ncep_gfs_seamless'), RangeError); // gives one series only
});

test('the saved model is kept only when it is one of the buttons', () => {
  assert.equal(cleanEnsembleModel('dwd_icon_seamless'), 'dwd_icon_seamless');
  for (const bad of [null, undefined, 7, 'ipma_arome', 'toString', ['ecmwf_ifs025']]) assert.equal(cleanEnsembleModel(bad), 'ecmwf_ifs025');
});

// Gusts of every member stop after `held` hours, as ICON's do.
function shortGusts(held, hours = 48) {
  const a = answer(5, hours);
  for (const k of Object.keys(a.hourly)) if (k.startsWith('wind_gusts_10m')) a.hourly[k] = a.hourly[k].map((x, i) => (i < held ? x : null));
  return a;
}

test('a variable that ends early keeps its members, says when it ends, and is empty after that', () => {
  const r = parseEnsemble(shortGusts(30));
  assert.equal(r.count, 5);
  assert.deepEqual(r.ends, { wind_gusts_10m: r.time[29] });
  assert.ok(Number.isFinite(r.members.wind_gusts_10m[0][29]));
  assert.equal(r.members.wind_gusts_10m[0][30], null);
  const s = spread(r.members.wind_gusts_10m);
  assert.deepEqual([s.min[30], s.p50[30], s.max[47]], [null, null, null]);
  assert.deepEqual(parseEnsemble(answer(5, 48)).ends, {});
});

test('the chart, the readout and the CSV show nothing after the end, never a zero', () => {
  const r = parseEnsemble(shortGusts(30));
  const shape = chartShape(r.time, [{ members: r.members.wind_gusts_10m }, { members: r.members.wind_gusts_10m, bars: true }]);
  const g = shape.groups[0], points = (d) => d.match(/[ML]/g).length;
  assert.equal(points(g.median), 30);
  assert.equal(points(g.bands[0].d), 60);
  assert.ok(!/NaN|null/.test(JSON.stringify([g, shape.groups[1]])));
  assert.equal(readAt(shape, 30)[0].p50, null);
  const col = ensembleBlock(r, 'icon').columns.find((c) => c.name === 'ensemble_wind_gusts_10m_icon_p50_kmh');
  assert.equal(col.values[30], null);
});

test('one member that stops before the others is dropped, one that runs longer is cut', () => {
  const a = shortGusts(30);
  a.hourly.wind_gusts_10m_member01[29] = null;
  a.hourly.wind_gusts_10m_member02[30] = 20;
  const r = parseEnsemble(a);
  assert.equal(r.members.wind_gusts_10m.length, 4);
  assert.ok(r.members.wind_gusts_10m.every((s) => s[29] !== null && s[30] === null));
});

test('a variable with less than a day, or with a hole in the middle, is refused', () => {
  assert.throws(() => parseEnsemble(shortGusts(20)), /wind_gusts_10m/);
  assert.throws(() => parseEnsemble(shortGusts(0)), /wind_gusts_10m/);
  const a = answer(5, 48);
  for (const k of Object.keys(a.hourly)) if (k.startsWith('wind_gusts_10m')) a.hourly[k][10] = null;
  assert.throws(() => parseEnsemble(a), /wind_gusts_10m/);
});

test('two models asked together are downloaded one after the other', async () => {
  const old = globalThis.fetch;
  let running = 0, most = 0;
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(new URL(url).searchParams.get('models'));
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running--;
    return new Response(JSON.stringify(answer(4, 3)));
  };
  try {
    await Promise.all([askEnsemble(38.7, -9.1, { model: 'ncep_gefs_seamless' }), askEnsemble(38.7, -9.1, { model: 'icon_seamless' })]);
    assert.equal(most, 1);
    assert.deepEqual(asked, ['ncep_gefs_seamless', 'icon_seamless']);
  } finally { globalThis.fetch = old; }
});
