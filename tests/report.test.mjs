import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ensembleBlock, modelsBlock, fireBlock, convectionBlock, pirBlock, mergeBlocks, trimFrom, forecastStart, toCsv, csvFileName } from '../site/js/report.js';
import { spread } from '../site/js/ensemble.js';

const H = 3600000;
const T0 = Date.UTC(2026, 11, 22, 0);
const hours = (n, start = T0) => Array.from({ length: n }, (_, i) => start + i * H);

test('ensemble: median, 10th and 90th percentile of the members, named with the variable and unit', () => {
  const members = [[1, 2, 3], [2, 3, 4], [3, 4, 5], [4, 5, 6], [5, 6, 7]];
  const b = ensembleBlock({ time: hours(3), members: { temperature_2m: members, unknown_var: members } }, 'icon');
  assert.deepEqual(b.columns.map((c) => c.name), ['ensemble_temperature_2m_icon_p10_C', 'ensemble_temperature_2m_icon_p50_C', 'ensemble_temperature_2m_icon_p90_C', 'ensemble_unknown_var_icon_p10', 'ensemble_unknown_var_icon_p50', 'ensemble_unknown_var_icon_p90']);
  const sp = spread(members);
  assert.deepEqual(b.columns[1].values, sp.p50);
  assert.deepEqual(b.columns[0].values, sp.p10);
  assert.deepEqual(b.columns[2].values, sp.p90);
});

test('ensemble: a variable with fewer than 2 members is skipped; nothing usable gives null', () => {
  assert.equal(ensembleBlock({ time: hours(2), members: { temperature_2m: [[1, 2]] } }), null);
  assert.equal(ensembleBlock(null), null);
  assert.equal(ensembleBlock({ time: [], members: {} }), null);
  assert.equal(ensembleBlock({ time: hours(2) }), null);
});

test('models: one column per variable and model, a column of the wrong length is dropped', () => {
  const b = modelsBlock({ time: hours(3), values: { wind_speed_10m: { dwd_icon_seamless: [1, 2, 3], ipma_arome: [4, 5, 6] }, pressure_msl: { dwd_icon_seamless: [1000, 1001] } } });
  assert.deepEqual(b.columns.map((c) => c.name), ['models_wind_speed_10m_dwd_icon_seamless_kmh', 'models_wind_speed_10m_ipma_arome_kmh']);
  assert.equal(modelsBlock({ time: hours(3), values: {} }), null);
});

test('fire: indices per source, HDW, then air quality; ipma is a source like the others', () => {
  const t = hours(2);
  const b = fireBlock({ time: t, series: { dwd_icon_seamless: { fwi: [1, 2], hdw: [100, null] }, ipma: { fwi: [3, 4], hdw: [null, null] } } }, { pm10: [5, 6], pm2_5: [1, 2], carbon_monoxide: [150, 160] });
  assert.deepEqual(b.columns.map((c) => c.name), ['fire_fwi_dwd_icon_seamless_idx', 'fire_hdw_dwd_icon_seamless_hPams', 'fire_fwi_ipma_idx', 'fire_hdw_ipma_hPams', 'air_pm10_ugm3', 'air_pm2_5_ugm3', 'air_carbon_monoxide_ugm3']);
  assert.deepEqual(b.columns[1].values, [100, null]);
  assert.equal(fireBlock({ time: t, series: {} }, null), null);
  assert.equal(fireBlock(null, null), null);
});

test('convection: the unit comes from the variable and the model ends the key', () => {
  const b = convectionBlock({ time: hours(2), series: { cape_ecmwf_ifs025: [10, 20], chaines_dwd_icon_seamless: [3, 4], boundary_layer_height_ncep_gfs_seamless: [500, 600] } }, ['ecmwf_ifs025', 'ncep_gfs_seamless', 'dwd_icon_seamless']);
  assert.deepEqual(b.columns.map((c) => c.name), ['convection_cape_ecmwf_ifs025_Jkg', 'convection_chaines_dwd_icon_seamless_idx', 'convection_boundary_layer_height_ncep_gfs_seamless_m']);
  assert.equal(convectionBlock(null, []), null);
});

test('PIR: the class of the municipality on every hour of its day, empty on other days', () => {
  const t = hours(48); // 22 and 23 December
  const b = pirBlock(t, [{ date: '2026-12-22', cls: 2 }, { date: '2026-12-24', cls: 4 }, { date: 'bad', cls: 3 }, { date: '2026-12-23', cls: null }]);
  assert.equal(b.columns[0].name, 'pir_class');
  assert.equal(b.columns[0].values.filter((x) => x === 2).length, 24);
  assert.equal(b.columns[0].values.filter((x) => x === null).length, 24);
  assert.equal(pirBlock(t, [{ date: '2027-01-01', cls: 1 }]), null);
  assert.equal(pirBlock(t, []), null);
  assert.equal(pirBlock([], [{ date: '2026-12-22', cls: 1 }]), null);
});

test('PIR: the day is the Lisbon day, so in summer 23:00 UTC already belongs to the next day', () => {
  const t = [Date.UTC(2026, 6, 14, 22), Date.UTC(2026, 6, 14, 23), Date.UTC(2026, 11, 14, 23)];
  const b = pirBlock(t, [{ date: '2026-07-14', cls: 3 }, { date: '2026-07-15', cls: 5 }, { date: '2026-12-14', cls: 1 }]);
  assert.deepEqual(b.columns[0].values, [3, 5, 1]); // 22:00Z = 23:00 Lisbon (14th); 23:00Z = 00:00 Lisbon (15th); winter: same as UTC
});

test('blocks on different hours are joined on the union of their hours, gaps stay empty', () => {
  const a = { time: hours(3), columns: [{ name: 'a', values: [1, 2, 3] }] };
  const b = { time: hours(3, T0 + 2 * H), columns: [{ name: 'b', values: [10, 20, 30] }] };
  const m = mergeBlocks([a, null, b]);
  assert.equal(m.time.length, 5);
  assert.deepEqual(m.columns[0].values, [1, 2, 3, null, null]);
  assert.deepEqual(m.columns[1].values, [null, null, 10, 20, 30]);
  assert.equal(mergeBlocks([null, null]), null);
  assert.equal(mergeBlocks(null), null);
});

test('columns with the same name are kept apart', () => {
  const a = { time: hours(1), columns: [{ name: 'x', values: [1] }] };
  const m = mergeBlocks([a, a]);
  assert.deepEqual(m.columns.map((c) => c.name), ['x', 'x_2']);
});

test('CSV: header, UTC times, empty cells for gaps, numbers rounded to 3 decimals', () => {
  const csv = toCsv({ time: hours(2), columns: [{ name: 'a_C', values: [1.23456, null] }, { name: 'b', values: [null, 0] }] });
  assert.equal(csv, 'time_utc,a_C,b\n2026-12-22T00:00Z,1.235,\n2026-12-22T01:00Z,,0\n');
});

test('CSV refuses an empty table, a bad column name or a column of the wrong length', () => {
  const ok = { time: hours(2), columns: [{ name: 'a', values: [1, 2] }] };
  assert.doesNotThrow(() => toCsv(ok));
  for (const bad of [null, {}, { time: [], columns: ok.columns }, { time: hours(2), columns: [] }, { time: hours(2), columns: [{ name: 'a,b', values: [1, 2] }] },
    { time: hours(2), columns: [{ name: '=cmd', values: [1, 2] }] }, { time: hours(2), columns: [{ name: 'a', values: [1] }] }, { time: [1, NaN], columns: ok.columns }]) {
    assert.throws(() => toCsv(bad), RangeError);
  }
});

test('the file name has the point to 4 decimals and the day', () => {
  assert.equal(csvFileName(38.72234, -9.13931, Date.UTC(2026, 11, 22, 21)), 'argus_38.7223_-9.1393_2026-12-22.csv');
  for (const [a, b, c] of [[NaN, 0, 1], [0, null, 1], [0, 0, NaN]]) assert.throws(() => csvFileName(a, b, c), RangeError);
});

test('a full table from every block reads back as one row per hour with every column', () => {
  const t = hours(4);
  const table = mergeBlocks([
    modelsBlock({ time: t, values: { temperature_2m: { dwd_icon_seamless: [10, 11, 12, 13] } } }),
    fireBlock({ time: t, series: { dwd_icon_seamless: { fwi: [1, 1, 2, 2] } } }, null),
    pirBlock(t, [{ date: '2026-12-22', cls: 2 }]),
  ]);
  const lines = toCsv(table).trim().split('\n');
  assert.equal(lines.length, 5);
  assert.equal(lines[0], 'time_utc,models_temperature_2m_dwd_icon_seamless_C,fire_fwi_dwd_icon_seamless_idx,pir_class');
  assert.equal(lines[4], '2026-12-22T03:00Z,13,2,2');
});

test('the forecast start is the earliest first hour of the blocks given; none gives null', () => {
  const a = { time: hours(3, T0 + 5 * H), columns: [] };
  const b = { time: hours(3, T0 + 2 * H), columns: [] };
  assert.equal(forecastStart([a, null, b]), T0 + 2 * H);
  assert.equal(forecastStart([null, null]), null);
  assert.equal(forecastStart(null), null);
  assert.equal(forecastStart([{ time: [] }]), null);
});

test('trimming drops the hours before the start in every column and keeps the rest as they were', () => {
  const t = { time: hours(5), columns: [{ name: 'a', values: [1, 2, 3, 4, 5] }, { name: 'b', values: [null, null, 30, null, 50] }] };
  const r = trimFrom(t, T0 + 2 * H);
  assert.deepEqual(r.time, hours(3, T0 + 2 * H));
  assert.deepEqual(r.columns[0].values, [3, 4, 5]);
  assert.deepEqual(r.columns[1].values, [30, null, 50]);
  assert.equal(trimFrom(t, T0).time.length, 5); // nothing to cut
  assert.equal(trimFrom(t, T0 + 99 * H), null); // nothing left
  for (const bad of [null, {}, { time: hours(2), columns: null }]) assert.equal(trimFrom(bad, T0), null);
  assert.equal(trimFrom(t, NaN), null);
});

test('the past hours of the Fire tab are cut, so the first rows hold forecast values', () => {
  const past = hours(48, T0 - 24 * H); // a day of the past plus a day of forecast
  const fire = { time: past, columns: [{ name: 'fire_fwi', values: past.map((_, i) => i) }] };
  const fc = { time: hours(24), columns: [{ name: 'models_t', values: hours(24).map((_, i) => 10 + i) }] };
  const merged = trimFrom(mergeBlocks([fc, fire]), forecastStart([fc]));
  assert.equal(merged.time[0], T0);
  assert.equal(merged.time.length, 24);
  assert.ok(merged.columns.every((c) => c.values[0] !== null));
});
