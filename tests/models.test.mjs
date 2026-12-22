import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelsUrl, parseModels, getModels, cleanSelection, toggleModel, cleanFireSelection, toggleFireSource, FIRE_SOURCES, COMPARE_MODELS, ALL_MODELS, AROME_ID, COMPARE_VARS } from '../site/js/models.js';

function answer(models = COMPARE_MODELS, hours = 4) {
  const hourly = { time: Array.from({ length: hours }, (_, i) => 1700000000 + i * 3600) };
  models.forEach((m, k) => {
    for (const [v, [lo, hi]] of Object.entries(COMPARE_VARS)) {
      hourly[`${v}_${m}`] = Array.from({ length: hours }, (_, i) => Math.min(hi, Math.max(lo, (v === 'pressure_msl' ? 1000 : 10) + k + i)));
    }
  });
  return { hourly };
}

test('url asks for all models and the eight variables, GMT unix times, km/h', () => {
  const u = new URL(modelsUrl(38.7, -9.1));
  assert.equal(u.host, 'api.open-meteo.com');
  assert.equal(u.searchParams.get('models'), COMPARE_MODELS.join(','));
  assert.equal(u.searchParams.get('hourly').split(',').length, 8);
  assert.equal(u.searchParams.get('wind_speed_unit'), 'kmh');
  assert.equal(u.searchParams.get('timeformat'), 'unixtime');
});

test('url refuses bad points and day counts', () => {
  assert.throws(() => modelsUrl(91, 0), RangeError);
  assert.throws(() => modelsUrl(0, NaN), RangeError);
  assert.throws(() => modelsUrl(0, 0, 0), RangeError);
  assert.throws(() => modelsUrl(0, 0, 8), RangeError);
  assert.throws(() => modelsUrl(0, 0, 1.5), RangeError);
});

test('parse gives every variable per model, in the fixed model order', () => {
  const r = parseModels(answer());
  assert.deepEqual(r.models, COMPARE_MODELS);
  assert.equal(r.time[0], 1700000000000);
  assert.equal(Object.keys(r.values).length, 8);
  assert.ok(r.values.relative_humidity_2m && r.values.wind_direction_10m);
  assert.equal(r.values.temperature_2m.ncep_gfs_seamless.length, 4);
  assert.equal(r.values.temperature_2m.ncep_gfs_seamless[0], 11);
});

test('a model with any missing or impossible value is dropped from every chart', () => {
  const a = answer();
  a.hourly.wind_gusts_10m_ncep_gfs_seamless[2] = null;
  const r = parseModels(a);
  assert.deepEqual(r.models, ['ecmwf_ifs025', 'dwd_icon_seamless']);
  for (const v of Object.keys(COMPARE_VARS)) assert.deepEqual(Object.keys(r.values[v]), r.models);
  const b = answer(); b.hourly.temperature_2m_dwd_icon_seamless[0] = 500;
  assert.equal(parseModels(b).models.length, 2);
});

test('a missing series drops its model; fewer than 2 models refuses the answer', () => {
  assert.deepEqual(parseModels(answer(['ecmwf_ifs025', 'dwd_icon_seamless'])).models, ['ecmwf_ifs025', 'dwd_icon_seamless']);
  assert.throws(() => parseModels(answer(['ecmwf_ifs025'])), /fewer than 2/);
});

test('tiny negative rain is read as zero', () => {
  const a = answer();
  a.hourly.precipitation_ecmwf_ifs025[1] = -0.04;
  assert.equal(parseModels(a).values.precipitation.ecmwf_ifs025[1], 0);
  a.hourly.precipitation_ecmwf_ifs025[1] = -3;
  assert.equal(parseModels(a).models.includes('ecmwf_ifs025'), false);
});

test('parse refuses bad answers', () => {
  assert.throws(() => parseModels(null));
  assert.throws(() => parseModels({}));
  assert.throws(() => parseModels({ hourly: { time: [] } }));
  const bad = answer(); bad.hourly.time[1] = 'x';
  assert.throws(() => parseModels(bad), /bad time/);
  const short = answer(); short.hourly.pressure_msl_ecmwf_ifs025.pop();
  assert.equal(parseModels(short).models.includes('ecmwf_ifs025'), false);
});

test('getModels reads the answer through the safe fetch', async () => {
  const old = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(answer()));
  try { assert.equal((await getModels(38.7, -9.1)).models.length, 3); } finally { globalThis.fetch = old; }
});

test('a saved choice is cleaned: known models in fixed order, all four when nothing usable', () => {
  assert.deepEqual(cleanSelection(['dwd_icon_seamless', 'ecmwf_ifs025', 'nonsense']), ['ecmwf_ifs025', 'dwd_icon_seamless']);
  assert.deepEqual(cleanSelection([AROME_ID, 'ncep_gfs_seamless']), ['ncep_gfs_seamless', AROME_ID]);
  for (const bad of [null, undefined, 'x', [], ['nonsense'], 5]) assert.deepEqual(cleanSelection(bad), ALL_MODELS, String(bad));
  assert.equal(ALL_MODELS.length, 4);
  assert.deepEqual(ALL_MODELS.slice(0, 3), COMPARE_MODELS);
});

test('clicking a model turns it off or on; the last one stays on', () => {
  const all = [...ALL_MODELS];
  assert.deepEqual(toggleModel(all, 'ncep_gfs_seamless'), ['ecmwf_ifs025', 'dwd_icon_seamless', AROME_ID]);
  assert.deepEqual(toggleModel(['ecmwf_ifs025', 'dwd_icon_seamless', AROME_ID], 'ncep_gfs_seamless'), all);
  assert.deepEqual(toggleModel(['ecmwf_ifs025'], AROME_ID), ['ecmwf_ifs025', AROME_ID]);
  assert.deepEqual(toggleModel(['ecmwf_ifs025'], AROME_ID, COMPARE_MODELS), ['ecmwf_ifs025'], 'not turned on when the answer has no AROME-PT');
  assert.deepEqual(toggleModel(['dwd_icon_seamless'], 'dwd_icon_seamless'), ['dwd_icon_seamless']);
});

test('an unknown or unavailable model cannot be turned on', () => {
  assert.deepEqual(toggleModel(['ecmwf_ifs025'], 'made_up'), ['ecmwf_ifs025']);
  assert.deepEqual(toggleModel(['ecmwf_ifs025'], 'ncep_gfs_seamless', ['ecmwf_ifs025']), ['ecmwf_ifs025']);
  assert.equal(toggleModel(null, 'ecmwf_ifs025'), null);
});

test('the Fire tab starts with ICON alone, and cleans a saved choice', () => {
  assert.deepEqual(cleanFireSelection(null), ['dwd_icon_seamless']);
  assert.deepEqual(cleanFireSelection([]), ['dwd_icon_seamless']);
  assert.deepEqual(cleanFireSelection(['nope']), ['dwd_icon_seamless']);
  assert.deepEqual(cleanFireSelection(['ipma', 'ecmwf_ifs025', 'x']), ['ecmwf_ifs025', 'ipma']);
  assert.deepEqual(FIRE_SOURCES, ['ecmwf_ifs025', 'ncep_gfs_seamless', 'dwd_icon_seamless', 'ipma']);
});

test('a click on a Fire tab button turns a source off or on; the last one stays; unavailable or unknown ones do nothing', () => {
  const on = ['dwd_icon_seamless'];
  assert.deepEqual(toggleFireSource(on, 'ipma'), ['dwd_icon_seamless', 'ipma']);
  assert.deepEqual(toggleFireSource(on, 'ecmwf_ifs025'), ['ecmwf_ifs025', 'dwd_icon_seamless']);
  assert.deepEqual(toggleFireSource(on, 'dwd_icon_seamless'), on);
  assert.deepEqual(toggleFireSource(['ecmwf_ifs025', 'ipma'], 'ipma'), ['ecmwf_ifs025']);
  assert.deepEqual(toggleFireSource(on, 'ipma', ['dwd_icon_seamless']), on);
  assert.deepEqual(toggleFireSource(on, 'bogus'), on);
  assert.equal(toggleFireSource('x', 'ipma'), 'x');
});
