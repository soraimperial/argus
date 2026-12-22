import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saturationVapourPressure, surfaceAdjustedVpd, hdw } from '../site/js/hdw.js';

const near = (a, b, tol = 0.02) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

test('saturation vapour pressure follows WMO 4.B.1: 6.112 hPa at 0 degrees, about 42.3 at 30, 12.3 at 10', () => {
  near(saturationVapourPressure(0), 6.112, 1e-9);
  near(saturationVapourPressure(30), 42.337);
  near(saturationVapourPressure(10), 12.260);
});

test('saturation vapour pressure refuses values outside -45 to 60 degrees and non-numbers', () => {
  for (const bad of [-45.1, 60.1, NaN, null, undefined, '20', Infinity]) assert.equal(saturationVapourPressure(bad), null, String(bad));
  assert.ok(saturationVapourPressure(-45) > 0);
  assert.ok(saturationVapourPressure(60) > 0);
});

test('a level at the surface pressure keeps its own VPD: 42.337 - 12.260 = 30.077', () => {
  near(surfaceAdjustedVpd({ p: 1000, t: 30, td: 10 }, 1000), 30.077);
});

test('air lowered from 950 to 1000 hPa warms dry-adiabatically (25 C to about 29.4 C) and the VPD grows', () => {
  // r = 622 e/(p-e) with e = es(5) = 8.72 -> r = 5.76 g/kg; k = 0.2854 (1 - 0.28e-3 r) = 0.28494; T0 = 298.15 (1000/950)^k = 302.54 K
  const lowered = surfaceAdjustedVpd({ p: 950, t: 25, td: 5 }, 1000);
  near(lowered, 31.70);
  assert.ok(lowered > saturationVapourPressure(25) - saturationVapourPressure(5));
});

test('saturated air has a VPD of 0 where it is, and a positive one once lowered', () => {
  near(surfaceAdjustedVpd({ p: 900, t: 10, td: 10 }, 900), 0, 1e-9);
  assert.ok(surfaceAdjustedVpd({ p: 900, t: 10, td: 10 }, 1000) > 0);
});

test('surface adjusted VPD refuses a dew point above the temperature, bad numbers and a bad target pressure', () => {
  assert.equal(surfaceAdjustedVpd({ p: 950, t: 10, td: 12 }, 1000), null);
  assert.equal(surfaceAdjustedVpd({ p: 950, t: NaN, td: 5 }, 1000), null);
  assert.equal(surfaceAdjustedVpd({ p: 950, t: 10, td: null }, 1000), null);
  assert.equal(surfaceAdjustedVpd({ p: 950, t: 10, td: 5 }, 0), null);
  assert.equal(surfaceAdjustedVpd(null, 1000), null);
  assert.equal(surfaceAdjustedVpd({ p: 950, t: 10, td: 5 }, NaN), null);
});

const surface = { p: 1000, t: 30, td: 10, wind: 3 };

test('HDW uses the surface and every level up to and including the first at or above 50 hPa over the surface', () => {
  const r = hdw(surface, [
    { p: 925, t: 23, td: 4, wind: 12 }, // above the layer: its wind must not count
    { p: 975, t: 28, td: 9, wind: 5 },
    { p: 950, t: 25, td: 5, wind: 8 }, // exactly 50 hPa up: included, and the last one used
  ]);
  assert.equal(r.levels, 3);
  assert.equal(r.wind, 8);
  near(r.vpd, 31.70); // the 950 hPa level, lowered
  near(r.hdw, 31.70 * 8, 0.2);
});

test('the highest wind and the highest VPD may come from different levels', () => {
  const r = hdw({ p: 1000, t: 20, td: 15, wind: 2 }, [
    { p: 975, t: 22, td: 2, wind: 1 }, // dry, calm
    { p: 950, t: 19, td: 14, wind: 15 }, // moist, windy
  ]);
  assert.equal(r.wind, 15);
  assert.equal(r.vpd, surfaceAdjustedVpd({ p: 975, t: 22, td: 2 }, 1000));
  near(r.hdw, r.wind * r.vpd, 1e-9);
});

test('with the surface alone as the top reached level the first level above 50 hPa is still needed', () => {
  assert.equal(hdw(surface, [{ p: 975, t: 28, td: 9, wind: 5 }]), null); // data stop 25 hPa up
  assert.equal(hdw(surface, []), null);
});

test('levels at or below the surface pressure are ignored', () => {
  const r = hdw({ p: 900, t: 25, td: 5, wind: 4 }, [
    { p: 1000, t: 40, td: -20, wind: 30 }, // under the ground
    { p: 900, t: 40, td: -20, wind: 30 }, // same pressure as the surface
    { p: 850, t: 20, td: 2, wind: 6 },
  ]);
  assert.equal(r.levels, 2);
  assert.equal(r.wind, 6);
});

test('HDW refuses a bad surface, a bad level in the layer, or a list that is not a list', () => {
  const good = [{ p: 950, t: 25, td: 5, wind: 8 }];
  assert.equal(hdw(null, good), null);
  assert.equal(hdw({ ...surface, wind: NaN }, good), null);
  assert.equal(hdw({ ...surface, wind: -1 }, good), null);
  assert.equal(hdw({ ...surface, td: 31 }, good), null);
  assert.equal(hdw(surface, null), null);
  assert.equal(hdw(surface, 'x'), null);
  assert.equal(hdw(surface, [{ p: 950, t: 25, td: null, wind: 8 }]), null);
  assert.equal(hdw(surface, [{ p: 975, t: 28, td: 9, wind: 5 }, { p: 950, t: 25, td: 5, wind: -2 }]), null);
});

test('a bad level above the layer does not matter, a missing one inside it does', () => {
  const ok = hdw(surface, [{ p: 950, t: 25, td: 5, wind: 8 }, { p: 925, t: NaN, td: 4, wind: 12 }]);
  assert.ok(ok && ok.levels === 2);
  assert.equal(hdw(surface, [{ p: 975, t: NaN, td: 9, wind: 5 }, { p: 950, t: 25, td: 5, wind: 8 }]), null);
});

test('calm air gives HDW 0 even when it is dry', () => {
  const r = hdw({ p: 1000, t: 30, td: 0, wind: 0 }, [{ p: 950, t: 25, td: 0, wind: 0 }]);
  assert.equal(r.hdw, 0);
  assert.ok(r.vpd > 0);
});
