// The hourly FWI against the sample output published with the official code (cffdrs-ng, MPL-2.0): the fixture holds
// the weather of data/PRF2007_hourly_wx.csv and the indices of data/PRF2007_standard_hourly_FWI.csv, 2007 season.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hourlyFwi, sunTimes } from '../site/js/fwi.js';

const [head, ...lines] = readFileSync(new URL('./fixtures/fwi2025-prf2007.csv', import.meta.url), 'utf8').trim().split(/\r?\n/);
const rows = lines.map((line) => Object.fromEntries(line.split(',').map((v, i) => [head.split(',')[i], Number(v)])));
const PLACE = { lat: 45.996, lon: -77.427, utcOffset: -4 };
const hours = rows.map((r) => ({ time: Date.UTC(2007, r.mon - 1, r.day, r.hr + 4), temp: r.temp, rh: r.rh, ws: r.ws, prec: r.prec }));

test('every hour of the official sample season matches', () => {
  const out = hourlyFwi(hours, PLACE);
  assert.ok(out.length > 2000);
  out.forEach((got, i) => {
    for (const key of ['ffmc', 'dmc', 'dc', 'isi', 'bui', 'fwi']) {
      assert.ok(Math.abs(got[key] - rows[i][key]) < 0.001, `hour ${i} ${key}: ${got[key]} for ${rows[i][key]}`);
    }
  });
});

test('sunrise and sunset of the sample place', () => {
  const sun = sunTimes(Date.UTC(2007, 4, 10, 16), PLACE.lat, PLACE.lon, PLACE.utcOffset);
  assert.ok(Math.abs(sun.sunrise - 5.7464) < 0.001 && Math.abs(sun.sunset - 20.4498) < 0.001);
});

test('bad weather is refused, never guessed', () => {
  const ok = hours.slice(0, 3);
  assert.throws(() => hourlyFwi([], PLACE));
  assert.throws(() => hourlyFwi(ok, { lat: 100, lon: 0 }));
  assert.throws(() => hourlyFwi([ok[0], ok[2]], PLACE), /follow each other/);
  assert.throws(() => hourlyFwi([{ ...ok[0], rh: 101 }], PLACE), /rh/);
  assert.throws(() => hourlyFwi([{ ...ok[0], prec: null }], PLACE), /prec/);
  assert.throws(() => hourlyFwi(ok, PLACE, { ffmc: 200, dmc: 6, dc: 15 }));
});
