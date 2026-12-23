import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../site/js/synoptic.js';
import { cHaines } from '../site/js/chaines.js';
import { saturationVapourPressure } from '../site/js/hdw.js';
import { keyOf, stepNow } from '../site/js/synoptic-view.js';

// A globe of 2 degree points filled from a formula.
const globe = (calc, d = 2) => {
  const nx = 360 / d, ny = 180 / d + 1, values = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) values[j * nx + i] = calc(-180 + i * d, 90 - j * d);
  return { nx, ny, west: -180, north: 90, dx: d, dy: d, values };
};
const near = (a, b, e = 1e-4) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);

test('every map has a colour for each band, a title and a name in both languages, and is in one group', () => {
  const words = ['en', 'pt'].map((l) => JSON.parse(readFileSync(new URL(`../site/locales/${l}.json`, import.meta.url))).syn);
  assert.deepEqual(Object.values(S.GROUPS).flat().sort(), Object.keys(S.MAPS).sort());
  for (const [id, m] of Object.entries(S.MAPS)) {
    assert.equal(m.shade.colours.length, m.shade.limits.length + 1, id);
    assert.ok(m.shade.limits.every((x, i, a) => !i || x > a[i - 1]), id);
    for (const w of words) assert.ok(w[`map_${id}`] && w[`title_${id}`], id);
    assert.equal(keyOf(m.shade).length, m.shade.colours.length);
  }
  assert.throws(() => S.fieldsOf('constructor'), RangeError);
});

test('field names become the names of the ECMWF index', () => {
  assert.deepEqual(S.ecmwfField('gh500'), { param: 'gh', level: '500' });
  assert.deepEqual(S.ecmwfField('10u'), { param: '10u', level: null });
  assert.deepEqual(S.fieldsOf('shear'), ['u500', 'v500', '10u', '10v', 'gh500']);
});

test('humidity and dew point agree with the vapour pressure formula', () => {
  near(S.humidity(293.15, 293.15), 100);
  near(S.humidity(303.15, 283.15), (100 * saturationVapourPressure(10)) / saturationVapourPressure(30));
  assert.ok(Number.isNaN(S.humidity(200, 199)));
  const e = saturationVapourPressure(5), q = (0.622 * e) / (850 - 0.378 * e);
  near(S.dewPoint(q, 850), 5);
  assert.ok(Number.isFinite(S.dewPoint(0, 850)));
});

test('C-Haines map: the same number as the point chart; shear: the difference of the two winds in knots', () => {
  const one = (v) => globe(() => v, 30), e = saturationVapourPressure(-5), q = (0.622 * e) / (850 - 0.378 * e);
  near(S.prepare('chaines', { t850: one(293.15), t700: one(278.15), q850: one(q) }).shade.values[5], cHaines(20, 5, -5), 1e-3);
  const p = S.prepare('shear', { u500: one(33), v500: one(4), '10u': one(3), '10v': one(-36), gh500: one(5800) });
  near(p.shade.values[0], 50 * 1.943844, 1e-3);
  assert.equal(p.line.values[0], 580);
  assert.throws(() => S.combine({ a: one(1), b: globe(() => 1, 10) }, ['a', 'b'], (x) => x), /one grid/);
});

test('a value between points is blended, also across the date line', () => {
  const f = globe((lon, lat) => lat);
  near(S.sample(f, 13.3, 41.5), 41.5);
  const wave = globe((lon) => Math.cos((lon * Math.PI) / 180));
  near(S.sample(wave, 179, 0), S.sample(wave, -181, 0));
  near(S.sample(wave, 179, 0), -1, 1e-3);
});

test('the area drawn is wider than the screen and stays on the web map', () => {
  assert.deepEqual(S.drawnArea([-10, 36, -6, 44]), [-11, 34, -5, 46]);
  const [w, s, e, n] = S.drawnArea([-300, -84, 300, 84]);
  assert.deepEqual([e - w, s, n], [360, -85, 85]);
  assert.throws(() => S.drawnArea([0, 0, 0, 1]), RangeError);
});

test('the picture puts north at the top, uses the band of each value and leaves "no colour" see-through', () => {
  const shade = { limits: [40, 50], colours: [null, [1, 2, 3], [9, 8, 7]] };
  const { px, width, height } = S.shadePicture(globe((lon, lat) => lat), [-10, 30, 10, 60], shade, 20);
  const at = (y) => [...px.subarray(4 * y * width, 4 * y * width + 4)];
  assert.deepEqual(at(0), [9, 8, 7, 255]);
  assert.deepEqual(at(height - 1), [0, 0, 0, 0]);
  assert.ok(height > width); // 30 degrees of latitude against 20 of longitude
});

test('contour lines lie on their value, are joined, and close round a hill', () => {
  const g = S.windowOf(globe((lon, lat) => 100 - Math.hypot(lon, lat - 40)), [-30, 15, 30, 65]);
  const lines = S.isolines(g, 90);
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0][0], lines[0].at(-1));
  for (const [lon, lat] of lines[0]) near(Math.hypot(lon, lat - 40), 10, 0.3);
  const flat = S.isolines(S.windowOf(globe((lon, lat) => lat), [-30, 15, 30, 65]), 41);
  assert.equal(flat.length, 1);
  assert.ok(flat[0].every(([, lat]) => Math.abs(lat - 41) < 1e-6));
  assert.deepEqual(S.isolines(g, 500), []);
});

test('highs and lows are found once each', () => {
  const f = globe((lon, lat) => 1015 + 20 * Math.exp(-((lon + 10) ** 2 + (lat - 40) ** 2) / 60) - 30 * Math.exp(-((lon - 14) ** 2 + (lat - 50) ** 2) / 60));
  const c = S.centres(S.windowOf(f, [-40, 20, 40, 70]));
  const strong = c.filter((x) => Math.abs(x.value - 1015) > 5);
  assert.deepEqual(strong.map((x) => [x.lon, x.lat, x.high]), [[14, 50, false], [-10, 40, true]]);
  assert.deepEqual(S.centres(S.windowOf(globe(() => 1000), [-40, 20, 40, 70])).filter((x) => x.high === undefined), []);
});

test('arrows point where the air goes; calm air has none', () => {
  const one = (v) => globe(() => v, 30);
  const [shaft] = S.arrows(one(10), one(0), [-10, 36, -6, 44]);
  assert.ok(shaft[1][0] > shaft[0][0]);
  near(shaft[1][1], shaft[0][1]);
  assert.deepEqual(S.arrows(one(0), one(0), [-10, 36, -6, 44]), []);
});

test('CIN is written once in each square, the strongest, and only where there is CAPE', () => {
  const at = (lon, lat) => (Math.abs(lon + 7.5) < 0.1 && Math.abs(lat - 41) < 0.1 ? -80 : Math.abs(lon + 7.25) < 0.1 && Math.abs(lat - 41) < 0.1 ? -40 : 0);
  const cin = globe(at, 0.25), one = (v) => globe(() => v, 0.25), show = S.MAPS.capecin.numbers.show, area = [-12, 36, 0, 44];
  const got = S.numbers({ fields: [one(500), cin], show }, area);
  assert.deepEqual(got, [{ lon: -7.5, lat: 41, text: '-80' }]);
  assert.deepEqual(S.numbers({ fields: [one(0), cin], show }, area), []);
});

test('the maps open on the hour nearest to now', () => {
  const run = Date.UTC(2026, 11, 22, 12), H = 3600000;
  assert.equal(stepNow(run, run + 13.3 * H), 12);
  assert.equal(stepNow(run, run - 5 * H), 0);
  assert.equal(stepNow(run, run + 900 * H), S.LAST_STEP);
});
