import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hdwUrl, parseHdw, alignHdw, hdwSources, HDW_MODELS, HDW_LEVELS } from '../site/js/hdw-series.js';
import { hdw } from '../site/js/hdw.js';
import { chartShape } from '../site/js/meteogram.js';

const T0 = Date.UTC(2026, 5, 15) / 1000; // 15 June 2026, 00 UTC
const N = 48;
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

// Same weather every hour; the wind of the 950 hPa level grows with the hour so hours differ.
function fixture({ levels = HDW_LEVELS, models = HDW_MODELS } = {}) {
  const hourly = { time: Array.from({ length: N }, (_, i) => T0 + i * 3600) };
  const fill = (v) => Array.from({ length: N }, (_, i) => (typeof v === 'function' ? v(i) : v));
  for (const m of models) {
    hourly[`surface_pressure_${m}`] = fill(1000);
    hourly[`temperature_2m_${m}`] = fill(30);
    hourly[`dew_point_2m_${m}`] = fill(10);
    hourly[`wind_speed_10m_${m}`] = fill(3);
    for (const p of levels) {
      hourly[`temperature_${p}hPa_${m}`] = fill(p === 950 ? 25 : p === 975 ? 28 : p === 925 ? 23 : 15);
      hourly[`dew_point_${p}hPa_${m}`] = fill(p === 950 ? 5 : p === 975 ? 9 : p === 925 ? 4 : 0);
      hourly[`wind_speed_${p}hPa_${m}`] = fill((i) => (p === 950 ? 1 + i : 2));
    }
  }
  return { hourly };
}

test('the URL names every model, every level, m/s and GMT unix times', () => {
  const u = new URL(hdwUrl(38.7223, -9.1393, 3));
  assert.equal(u.searchParams.get('models'), HDW_MODELS.join(','));
  assert.equal(u.searchParams.get('wind_speed_unit'), 'ms');
  assert.equal(u.searchParams.get('timezone'), 'GMT');
  assert.equal(u.searchParams.get('timeformat'), 'unixtime');
  assert.equal(u.searchParams.get('forecast_days'), '3');
  const vars = u.searchParams.get('hourly').split(',');
  for (const v of ['surface_pressure', 'temperature_2m', 'dew_point_2m', 'wind_speed_10m', 'temperature_975hPa', 'dew_point_900hPa', 'wind_speed_1000hPa']) assert.ok(vars.includes(v), v);
});

test('the URL refuses a point outside the map and bad forecast days', () => {
  assert.throws(() => hdwUrl(91, 0), RangeError);
  assert.throws(() => hdwUrl(0, 181), RangeError);
  assert.throws(() => hdwUrl(NaN, 0), RangeError);
  assert.throws(() => hdwUrl(0, 0, 0), RangeError);
  assert.throws(() => hdwUrl(0, 0, 8), RangeError);
  assert.throws(() => hdwUrl(0, 0, 1.5), RangeError);
});

test('each model gets an hourly HDW equal to the calculation of hdw.js', () => {
  const r = parseHdw(fixture());
  assert.equal(r.time.length, N);
  assert.deepEqual(Object.keys(r.series).sort(), HDW_MODELS.map((m) => `hdw_${m}`).sort());
  // hour 0: levels 975 (wind 2) and 950 (wind 1) are used, 925 is past the layer
  const direct = hdw(
    { p: 1000, t: 30, td: 10, wind: 3 },
    [{ p: 975, t: 28, td: 9, wind: 2 }, { p: 950, t: 25, td: 5, wind: 1 }],
  );
  near(r.series.hdw_dwd_icon_seamless[0], direct.hdw);
  // hour 10: the 950 hPa wind is 11, so HDW is the 950 hPa VPD (the largest) times 11
  assert.ok(r.series.hdw_dwd_icon_seamless[10] > r.series.hdw_dwd_icon_seamless[0]);
  assert.deepEqual(r.levels.dwd_icon_seamless, HDW_LEVELS);
});

test('a model without some levels keeps the others and a coarser layer is used (ECMWF has 1000, 925, 850 only)', () => {
  const j = fixture();
  for (const p of [975, 950, 900]) for (const v of ['temperature', 'dew_point', 'wind_speed']) j.hourly[`${v}_${p}hPa_ecmwf_ifs025`] = Array(N).fill(null);
  // as Open-Meteo answers it: the missing levels are series of null, which count as absent levels
  const r = parseHdw(j);
  assert.deepEqual(r.levels.ecmwf_ifs025, [1000, 925, 850]);
  assert.ok(Number.isFinite(r.series.hdw_ecmwf_ifs025[0]));
  // the same when the keys are not in the answer at all: the layer reaches 925 hPa instead
  const k = fixture();
  for (const p of [975, 950, 900]) for (const v of ['temperature', 'dew_point', 'wind_speed']) delete k.hourly[`${v}_${p}hPa_ecmwf_ifs025`];
  const r2 = parseHdw(k);
  assert.deepEqual(r2.levels.ecmwf_ifs025, [1000, 925, 850]);
  assert.ok(Number.isFinite(r2.series.hdw_ecmwf_ifs025[0]));
  assert.notEqual(r2.series.hdw_ecmwf_ifs025[0], r2.series.hdw_dwd_icon_seamless[0]);
});

test('a model with a surface series missing or the wrong length is dropped, the others stay', () => {
  const j = fixture();
  delete j.hourly.surface_pressure_ncep_gfs_seamless;
  j.hourly.temperature_2m_ecmwf_ifs025 = [30, 30];
  const r = parseHdw(j);
  assert.deepEqual(Object.keys(r.series), ['hdw_dwd_icon_seamless']);
});

test('a null, text or out-of-range hour gives null for that hour only', () => {
  const j = fixture();
  const m = 'dwd_icon_seamless';
  j.hourly[`temperature_2m_${m}`][3] = null;
  j.hourly[`dew_point_2m_${m}`][4] = 'x';
  j.hourly[`surface_pressure_${m}`][5] = 50; // not a surface pressure
  j.hourly[`temperature_2m_${m}`][6] = 99; // outside the range of the saturation formula
  j.hourly[`wind_speed_950hPa_${m}`][7] = null; // inside the layer
  const s = parseHdw(j).series[`hdw_${m}`];
  for (const i of [3, 4, 5, 6, 7]) assert.equal(s[i], null, `hour ${i}`);
  for (const i of [0, 1, 2, 8]) assert.ok(Number.isFinite(s[i]), `hour ${i}`);
});

test('an answer that is not usable is refused', () => {
  for (const bad of [null, {}, { hourly: {} }, { hourly: { time: [] } }, { hourly: { time: ['a'] } }, { hourly: { time: [T0] } }]) {
    assert.throws(() => parseHdw(bad), String(JSON.stringify(bad)));
  }
  const j = fixture();
  for (const m of HDW_MODELS) j.hourly[`wind_speed_10m_${m}`] = Array(N).fill(null);
  assert.throws(() => parseHdw(j), /no usable series/);
});

test('HDW is aligned to the hours asked for: hours the answer lacks are null, models without a series are left out', () => {
  const j = fixture();
  delete j.hourly.surface_pressure_ncep_gfs_seamless;
  const data = parseHdw(j);
  const want = [data.time[2], data.time[0], data.time[N - 1] + 3600000, data.time[5]];
  const a = alignHdw(data, want);
  assert.deepEqual(Object.keys(a).sort(), ['dwd_icon_seamless', 'ecmwf_ifs025']);
  assert.equal(a.dwd_icon_seamless[0], data.series.hdw_dwd_icon_seamless[2]);
  assert.equal(a.dwd_icon_seamless[1], data.series.hdw_dwd_icon_seamless[0]);
  assert.equal(a.dwd_icon_seamless[2], null);
  assert.equal(a.dwd_icon_seamless[3], data.series.hdw_dwd_icon_seamless[5]);
});

test('aligning refuses a bad answer or bad hours', () => {
  assert.equal(alignHdw(null, [1]), null);
  assert.equal(alignHdw({}, [1]), null);
  assert.equal(alignHdw({ time: [], series: {} }, 'x'), null);
  assert.deepEqual(alignHdw({ time: [], series: {} }, [1]), {});
});

test('only sources with an HDW value go into the chart: a line with no value at all would make the chart refuse', () => {
  const time = Array.from({ length: 4 }, (_, i) => i * 3600000);
  const series = { dwd_icon_seamless: { hdw: [1, null, 3, 4] }, ecmwf_ifs025: { hdw: [null, null, null, null] }, ipma: { fwi: [1, 2, 3, 4], hdw: [null, null, null, null] }, gone: {} };
  const shown = ['dwd_icon_seamless', 'ecmwf_ifs025', 'ipma', 'gone', 'missing'];
  assert.deepEqual(hdwSources(shown, series), ['dwd_icon_seamless']);
  // the chart refuses a line of nothing but gaps (this is why the sources are filtered) and draws one with some values
  assert.throws(() => chartShape(time, [{ values: series.ipma.hdw }], { zero: true }), RangeError);
  assert.doesNotThrow(() => chartShape(time, hdwSources(shown, series).map((m) => ({ values: series[m].hdw })), { zero: true }));
  assert.deepEqual(hdwSources(null, series), []);
  assert.deepEqual(hdwSources(['a'], null), []);
});
