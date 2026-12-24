import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../site/js/sounding.js';

const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what ?? ''} ${a} is not within ${tol} of ${b}`);
const K = 273.15;
// Expected numbers marked "MetPy" are those of the public tests of MetPy (tests/calc/test_thermo.py), which use other constants and formulas.
const METPY = [[959, 22.2, 19], [779.2, 14.6, -11.2], [751.3, 12, -10.8], [724.3, 9.4, -10.4], [700, 7, -10], [269, -38, -53.2]]
  .map(([p, t, td]) => ({ p, t, td, z: 44330 * (1 - (p / 1013.25) ** 0.19), speed: null, dir: null }));
/** A profile from [p, t, td, speed, dir]; heights from the hydrostatic equation. */
function profile(rows) {
  let z = 100;
  return rows.map(([p, t, td, speed = null, dir = null], i) => {
    if (i) z += (287.05 * ((t + rows[i - 1][1]) / 2 + K) * Math.log(rows[i - 1][0] / p)) / 9.80665;
    return { p, t, td, z, speed, dir };
  });
}

test('condensation level, moist ascent and equivalent potential temperature agree with MetPy', () => {
  let c = S.condensation(1000, 30, 20);
  near(c.p, 864.213, 1.5); near(c.t, 17.662, 0.15);
  c = S.condensation(1017.16, 273.09723 - K, 264.5351 - K);
  near(c.p, 889.413, 1.5); near(c.t, 262.828 - K, 0.15);
  for (const [p, t] of [[800, 284.64], [600, 272.80], [500, 264.41], [400, 252.88]]) near(S.moistTo(19.85, 1000, p) + K, t, 0.15, p);
  near(S.thetaE(1000, 293 - K, 280 - K), 311.177, 0.1);
  near(S.moistTo(S.moistTo(20, 1000, 300), 300, 1000), 20, 0.01); // there and back
});

test('level of free convection and CIN of the MetPy sounding; no free ascent under a strong inversion', () => {
  const a = S.ascend(METPY);
  // MetPy's level compares temperatures without the effect of moisture on density; with it, as here, the level is lower.
  const plain = a.path.find(([p, t]) => p <= a.lcl.p && t > S.valueAt(METPY, p, 't'))[0];
  near(plain, 727.055, 4);
  assert.ok(a.lfc > plain && a.lfc < 779.2);
  near(a.cin, -52.716, 8);
  assert.ok(a.cape > 0 && a.el < a.lfc);
  const capped = S.ascend([[959, 22.2, 19], [779.2, 24.6, -11.2], [751.3, 22, -10.8], [724.3, 20.4, -10.4], [700, 18, -10], [269, -10, -53.2]]
    .map(([p, t, td]) => ({ p, t, td, z: 44330 * (1 - (p / 1013.25) ** 0.19), speed: null, dir: null })));
  assert.deepEqual([capped.cape, capped.cin, capped.lfc, capped.el], [0, null, null, null]);
});

test('CAPE equals the area found another way: the same ascent by conserving equivalent potential temperature', () => {
  const warm = profile([[1000, 30, 24], [925, 24, 20], [850, 19, 14], [700, 8, 0], [500, -9, -20], [400, -21, -35], [300, -38, -50], [200, -57, -70], [100, -75, -90]]);
  const a = S.ascend(warm), te = S.thetaE(a.lcl.p, a.lcl.t, a.lcl.t);
  let cape = 0, last = null;
  for (let p = a.lfc; p >= 100; p -= 1) {
    let lo = -110, hi = 40;
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (S.thetaE(p, m, m) > te) hi = m; else lo = m; }
    const tv = (t, td) => (t + K) * (1 + 0.608 * S.mixingRatio(p, td));
    const d = tv(lo, lo) - tv(S.valueAt(warm, p, 't'), S.valueAt(warm, p, 'td'));
    if (last !== null) cape += Math.max(0, (287.05 * (d + last)) / 2) * Math.log((p + 1) / p);
    last = d;
  }
  assert.ok(cape > 1000, String(cape));
  near(a.cape / cape, 1, 0.05);
});

test('mixing height: zero at night, the top of a dry well mixed layer by day', () => {
  assert.equal(S.mixingHeight(profile([[1000, 10, 5], [950, 14, 2], [850, 9, 0], [700, 0, -10], [500, -18, -30], [300, -45, -60]])), 0);
  const th = S.theta(35, 1000), dry = (p) => S.fromTheta(th - 1, p);
  const day = profile([[1000, 35, 5], [900, dry(900), 3], [800, dry(800), 1], [700, dry(700), -1], [600, dry(700) - 1, -20], [500, -5, -30]]);
  const m = S.mixingHeight(day);
  assert.ok(m >= day[3].z - day[0].z && m < day[4].z - day[0].z, String(m));
});

test('inversions, lapse rates, driest air and low-level jet', () => {
  const p = profile([[1000, 12, 8, 10, 0], [950, 16, 4, 60, 20], [900, 14, 0, 40, 30], [850, 11, -5, 30, 40], [800, 11.2, -25, 20, 50], [700, 2, -20, 25, 60], [500, -22, -30, 80, 270], [300, -45, -60, 120, 270]]);
  const inv = S.inversions(p);
  assert.equal(inv.length, 1); // the rise of 0.2 °C is too small
  near(inv[0].rise, 4, 1e-9); assert.equal(inv[0].from, 0);
  const w = S.lowWind(p);
  assert.deepEqual([w.speed, w.dir, w.jet], [60, 20, true]);
  assert.equal(S.lowWind(p.map((n) => ({ ...n, speed: 50 }))).jet, false);
  assert.equal(S.lowWind(p.map((n) => ({ ...n, speed: null }))), null);
  near(S.driest(p).z, p[4].z - p[0].z, 1e-9);
  assert.equal(S.lapse(p, 700, 500).cls, 'conditional');
  assert.equal(S.lapse(profile([[850, 30, 0], [700, 5, 0]]), 850, 700).cls, 'unstable');
  assert.equal(S.lapse(profile([[850, 10, 0], [700, 8, 0]]), 850, 700).cls, 'stable');
  assert.equal(S.lapse(p, 850, 650), null);
  near(S.DRY_RATE, 9.76, 0.01);
  assert.ok(S.moistRate(20, 1000) > 4 && S.moistRate(20, 1000) < 4.7 && S.moistRate(-40, 500) > 9);
});

test('the most unstable air is found above a cold ground', () => {
  const p = profile([[1000, 8, 6], [925, 18, 14], [850, 14, 5], [700, 2, -10], [500, -20, -30], [300, -48, -60]]);
  assert.equal(S.mostUnstable(p), 1);
  const a = S.analyse(p);
  assert.ok(a.unstable.cape >= a.ground.cape && a.unstableFrom > 0);
});

function answer(change = () => {}) {
  const hourly = { time: [0, 3600], surface_pressure: [950, 950], temperature_2m: [20, 21], dew_point_2m: [10, 10], wind_speed_10m: [10, 10], wind_direction_10m: [90, 90] };
  for (const p of [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200, 150, 100]) {
    Object.assign(hourly, { [`temperature_${p}hPa`]: [p / 20 - 30, p / 20 - 30], [`dew_point_${p}hPa`]: [p / 20 - 40, p / 20 - 40], [`wind_speed_${p}hPa`]: [30, 30], [`wind_direction_${p}hPa`]: [270, 270],
      [`geopotential_height_${p}hPa`]: Array(2).fill(44330 * (1 - (p / 1013.25) ** 0.19)) });
  }
  const j = { elevation: 540, hourly };
  change(j);
  return j;
}

test('an answer: levels under the ground are left out, absent levels are skipped, bad values never guessed', () => {
  const d = S.parseSounding(answer(), 'dwd_icon_seamless');
  assert.deepEqual(d.time, [0, 3600000]);
  assert.deepEqual(d.profiles[0].slice(0, 2).map((n) => n.p), [950, 925]);
  const less = S.parseSounding(answer((j) => { j.hourly.temperature_925hPa = [null, null]; j.hourly.wind_speed_900hPa = [-1, 30]; j.hourly.temperature_2m[1] = null; }), 'dwd_icon_seamless');
  assert.equal(less.profiles[0][1].p, 900);
  assert.equal(less.profiles[0][1].speed, null);
  assert.equal(less.profiles[1], null);
});

test('bad answers and bad requests are refused', () => {
  for (const bad of [null, {}, { hourly: {} }, answer((j) => { delete j.elevation; }), answer((j) => { j.hourly.surface_pressure = ['950', '950']; }), answer((j) => { j.hourly.time = ['x', 1]; })])
    assert.throws(() => S.parseSounding(bad, 'dwd_icon_seamless'), /sounding answer/);
  assert.throws(() => S.soundingUrl(95, 0, 'dwd_icon_seamless'), RangeError);
  assert.throws(() => S.soundingUrl(40, 0, 'best_match'), RangeError);
  assert.throws(() => S.soundingUrl(40, 0, 'dwd_icon_seamless', 0), RangeError);
  assert.match(S.soundingUrl(40, -8, 'dwd_icon_seamless'), /models=dwd_icon_seamless/);
  for (const saved of ['toString', null, 'ecmwf_ifs025']) assert.equal(S.cleanSoundingModel(saved), 'dwd_icon_seamless'); // ECMWF has too few levels
  assert.throws(() => S.soundingUrl(40, 0, 'ecmwf_ifs025'), RangeError);
});
