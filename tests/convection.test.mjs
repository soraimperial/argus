import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convectionUrl, parseConvection, convClass, CONV_MODELS, CONV_VARS } from '../site/js/convection.js';

// A full answer: every variable for every model, unless `skip` names "<variable>_<model>".
function answer({ hours = 4, skip = [] } = {}) {
  const hourly = { time: Array.from({ length: hours }, (_, i) => 1700000000 + i * 3600) };
  for (const v of Object.keys(CONV_VARS)) {
    for (const m of CONV_MODELS) {
      if (!skip.includes(`${v}_${m}`)) hourly[`${v}_${m}`] = Array.from({ length: hours }, (_, i) => 1 + i);
    }
  }
  return { hourly };
}

test('url asks for the seven variables and all models, GMT unix times', () => {
  const u = new URL(convectionUrl(38.7, -9.1));
  assert.equal(u.host, 'api.open-meteo.com');
  assert.equal(u.searchParams.get('models'), CONV_MODELS.join(','));
  assert.equal(u.searchParams.get('hourly').split(',').length, 7);
  assert.equal(u.searchParams.get('timeformat'), 'unixtime');
  assert.equal(u.searchParams.get('timezone'), 'GMT');
});

test('url refuses bad points and day counts', () => {
  assert.throws(() => convectionUrl(91, 0), RangeError);
  assert.throws(() => convectionUrl(0, NaN), RangeError);
  assert.throws(() => convectionUrl(0, 0, 0), RangeError);
  assert.throws(() => convectionUrl(0, 0, 8), RangeError);
  assert.throws(() => convectionUrl(0, 0, 1.5), RangeError);
});

test('parse keeps every complete series and turns times into milliseconds', () => {
  const r = parseConvection(answer());
  assert.equal(r.time[0], 1700000000000);
  assert.equal(Object.keys(r.series).length, 7 * 3);
  assert.deepEqual(r.series.cape_ncep_gfs_seamless, [1, 2, 3, 4]);
});

test('a series with missing values is dropped, the others stay', () => {
  const a = answer();
  a.hourly.lifted_index_ecmwf_ifs025 = [null, null, null, null];
  a.hourly.cape_dwd_icon_seamless[2] = null;
  const r = parseConvection(a);
  assert.equal(r.series.lifted_index_ecmwf_ifs025, undefined);
  assert.equal(r.series.cape_dwd_icon_seamless, undefined);
  assert.ok(r.series.cape_ecmwf_ifs025);
});

test('absent series (a model does not give the variable) are simply not there', () => {
  const r = parseConvection(answer({ skip: ['lifted_index_ecmwf_ifs025', 'boundary_layer_height_dwd_icon_seamless'] }));
  assert.equal(r.series.lifted_index_ecmwf_ifs025, undefined);
  assert.equal(r.series.boundary_layer_height_dwd_icon_seamless, undefined);
  assert.ok(r.series.lifted_index_ncep_gfs_seamless);
});

test('a series with a value out of range or a wrong length is dropped', () => {
  const a = answer();
  a.hourly.cloud_cover_low_ecmwf_ifs025[1] = 150;
  a.hourly.cloud_cover_mid_ecmwf_ifs025 = [1, 2, 3];
  a.hourly.cape_ecmwf_ifs025[0] = 'x';
  const r = parseConvection(a);
  assert.equal(r.series.cloud_cover_low_ecmwf_ifs025, undefined);
  assert.equal(r.series.cloud_cover_mid_ecmwf_ifs025, undefined);
  assert.equal(r.series.cape_ecmwf_ifs025, undefined);
});

test('tiny negative CAPE and inhibition are shown as 0', () => {
  const a = answer();
  a.hourly.cape_ncep_gfs_seamless = [-0.03, 5, 0, 1];
  a.hourly.convective_inhibition_ncep_gfs_seamless = [-0.5, 1, 2, 3];
  const r = parseConvection(a);
  assert.deepEqual(r.series.cape_ncep_gfs_seamless, [0, 5, 0, 1]);
  assert.equal(r.series.convective_inhibition_ncep_gfs_seamless[0], 0);
});

test('an answer with no complete CAPE series is refused', () => {
  const skip = CONV_MODELS.map((m) => `cape_${m}`);
  assert.throws(() => parseConvection(answer({ skip })), /CAPE/);
});

test('bad answers are refused', () => {
  assert.throws(() => parseConvection(null));
  assert.throws(() => parseConvection({}));
  assert.throws(() => parseConvection({ hourly: { time: [] } }));
  assert.throws(() => parseConvection({ hourly: { time: ['a'] } }), /bad time/);
  assert.throws(() => parseConvection({ hourly: { time: [Infinity] } }), /bad time/);
});

test('CAPE words follow the Louisville limits, 0 is stable, a limit goes to the more stable class', () => {
  const w = (x) => convClass('cape', x);
  assert.deepEqual([0, 0.5, 999, 1000, 2499, 2500, 3499, 3500, 9000].map(w),
    ['stable', 'marginal', 'marginal', 'moderate', 'moderate', 'very', 'very', 'extreme', 'extreme']);
});

test('lifted index words follow the Louisville limits', () => {
  const w = (x) => convClass('lifted_index', x);
  assert.deepEqual([14.6, 0.1, 0, -2.9, -3, -5.9, -6, -8.9, -9, -15].map(w),
    ['stable', 'stable', 'marginal', 'marginal', 'moderate', 'moderate', 'very', 'very', 'extreme', 'extreme']);
});

test('inhibition is only no cap or cap', () => {
  assert.equal(convClass('convective_inhibition', 0), 'nocap');
  assert.equal(convClass('convective_inhibition', 0.5), 'cap');
  assert.equal(convClass('convective_inhibition', 62), 'cap');
});

test('words refuse bad input: unknown variable, NaN, negative CAPE or CIN, missing', () => {
  assert.equal(convClass('wind', 5), null);
  for (const bad of [NaN, Infinity, undefined, null, 'x']) assert.equal(convClass('cape', bad), null, String(bad));
  assert.equal(convClass('cape', -1), null);
  assert.equal(convClass('convective_inhibition', -1), null);
});
