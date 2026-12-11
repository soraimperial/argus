// Fine dead fuel moisture tables (Rothermel 1983): published worked examples, class edges, bad input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMoistureTables, fineDeadMoisture, deadFuelMoisture, MoistureError } from '../site/js/moisture.js';

const json = JSON.parse(readFileSync(new URL('../tables/rothermel-1983-fine-dead-moisture.json', import.meta.url), 'utf8'));
const T = loadMoistureTables(json);
const F = (f) => (f - 32) / 1.8;
const FT = 0.3048;
// 80 F, 20% RH, 35% slope, August, 13:00, north, exposed, same elevation (Rothermel 1983, p. 20).
const day = { tempC: F(80), rh: 20, month: 8, hour: 13, aspect: 0, slopePercent: 35, shaded: false, elevationDiffM: 0, latitude: 40 };
// 60 F, 50% RH, north aspect, 23:00.
const night = { tempC: F(60), rh: 50, month: 8, hour: 23, aspect: 0, slopePercent: 10, shaded: false, elevationDiffM: 0, latitude: 40, inversion: false };

test('published daytime examples', () => {
  assert.equal(fineDeadMoisture(T, day).percent, 6);
  assert.equal(fineDeadMoisture(T, { ...day, aspect: 90, elevationDiffM: -1200 * FT }).percent, 4);
  assert.equal(fineDeadMoisture(T, { ...day, shaded: true }).percent, 7);
});

test('published nighttime examples', () => {
  assert.equal(fineDeadMoisture(T, night).percent, 10);
  assert.equal(fineDeadMoisture(T, { ...night, inversion: true, elevationDiffM: -1500 * FT }).percent, 22);
});

test('no inversion means no night correction at any elevation', () => {
  assert.equal(fineDeadMoisture(T, { ...night, elevationDiffM: -1500 * FT }).percent, 10);
});

test('10-h and 100-h are 1 and 2 points above 1-h, as fractions', () => {
  const r = deadFuelMoisture(T, day);
  assert.deepEqual(r.moisture, { h1: 0.06, h10: 0.07, h100: 0.08 });
  assert.deepEqual(r.approximation, ['h10', 'h100']);
});

test('class edges: the printed class is used without interpolation', () => {
  const a = fineDeadMoisture(T, { ...day, rh: 19.9 }).percent;
  const b = fineDeadMoisture(T, { ...day, rh: 20 }).percent;
  assert.equal(a, fineDeadMoisture(T, { ...day, rh: 15 }).percent);
  assert.equal(b, fineDeadMoisture(T, { ...day, rh: 24.9 }).percent);
  // 100% humidity is its own class (August, 13:00, north, 35% slope: correction at index 2 * 3 + 1).
  assert.equal(fineDeadMoisture(T, { ...day, rh: 100 }).percent, T.dayReference['70-89'][20] + T.febAprAugOctCorrections.exposed.N['31+'][7]);
  // 08:00 uses the day table, 07:59 the night table.
  assert.equal(fineDeadMoisture(T, { ...day, hour: 8 }).percent, fineDeadMoisture(T, { ...day, hour: 9.9 }).percent);
  assert.equal(fineDeadMoisture(T, { ...night, hour: 7 }).percent, T.nightReference['50-69'][10]);
  assert.equal(fineDeadMoisture(T, { ...night, hour: 20 }).percent, T.nightReference['50-69'][10]);
});

test('night table "25+" is returned as 25 or more', () => {
  const r = fineDeadMoisture(T, { ...night, tempC: F(10), rh: 100 });
  assert.equal(r.percent, 25);
  assert.equal(r.atLeast, true);
});

test('no estimate (never a guess) outside the tables', () => {
  assert.deepEqual(fineDeadMoisture(T, { ...day, latitude: -20 }), { percent: null, reason: 'southern-hemisphere' });
  assert.equal(fineDeadMoisture(T, { ...day, elevationDiffM: 2100 * FT }).reason, 'elevation-difference');
  assert.equal(fineDeadMoisture(T, { ...day, elevationDiffM: -2100 * FT }).reason, 'elevation-difference');
  assert.equal(fineDeadMoisture(T, { ...day, tempC: F(5) }).reason, 'temperature');
  assert.equal(deadFuelMoisture(T, { ...day, latitude: -1 }).moisture, null);
});

test('bad input is refused', () => {
  for (const bad of [null, 'x', { ...day, tempC: NaN }, { ...day, tempC: '20' }, { ...day, rh: 101 }, { ...day, rh: -1 }, { ...day, month: 0 },
    { ...day, month: 13 }, { ...day, month: 5.5 }, { ...day, hour: 24 }, { ...day, aspect: Infinity }, { ...day, slopePercent: -1 },
    { ...day, elevationDiffM: undefined }, { ...day, latitude: 91 }, { ...day, tempC: 500 }]) {
    assert.throws(() => fineDeadMoisture(T, bad), MoistureError);
  }
});

test('bad table files are refused whole', () => {
  const copy = () => JSON.parse(JSON.stringify(json));
  assert.throws(() => loadMoistureTables(null), MoistureError);
  assert.throws(() => loadMoistureTables({}), MoistureError);
  let bad = copy(); bad.dayReference['30-49'].pop();
  assert.throws(() => loadMoistureTables(bad), MoistureError);
  bad = copy(); bad.dayReference['30-49'][0] = '25+';
  assert.throws(() => loadMoistureTables(bad), MoistureError);
  bad = copy(); bad.mayJulyCorrections.exposed.N['0-30'][3] = 'x';
  assert.throws(() => loadMoistureTables(bad), MoistureError);
  bad = copy(); delete bad.nightInversionCorrections['S+W'];
  assert.throws(() => loadMoistureTables(bad), MoistureError);
});

test('month groups match the published sheets', () => {
  // Day, shaded, east, 08:00, same elevation: block 0, index 1.
  const m = (month) => fineDeadMoisture(T, { ...day, month, hour: 8, shaded: true, aspect: 90 }).percent;
  const base = T.dayReference['70-89'][4];
  for (const mo of [5, 6, 7]) assert.equal(m(mo), base + T.mayJulyCorrections.shaded.E[1]);
  for (const mo of [2, 3, 4, 8, 9, 10]) assert.equal(m(mo), base + T.febAprAugOctCorrections.shaded.E[1]);
  for (const mo of [11, 12, 1]) assert.equal(m(mo), base + T.novJanCorrections.shaded.E[1]);
});
