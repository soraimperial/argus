// Fine dead fuel moisture tables (Rothermel 1983): published worked examples, class edges, bad input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMoistureTables, fineDeadMoisture, deadFuelMoisture, moistureSeries, loadMoistureScenarios, scenarioMoisture, MoistureError } from '../site/js/moisture.js';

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

test('night aspect change through Table F (Rothermel 1983, p. 20, example 2b): south slope 700 ft higher, weather site on a north aspect', () => {
  // 700 ft is within +-1000 ft (class L). South-and-west L = 0 minus north-and-east L = 1 gives -1: 10 - 1 = 9.
  const south = { ...night, aspect: 180, inversion: true, elevationDiffM: 700 * FT, siteAspect: 0 };
  assert.equal(fineDeadMoisture(T, south).percent, 9);
  // Without a site aspect the cell is taken to share the site's aspect: no aspect change, no correction.
  assert.equal(fineDeadMoisture(T, { ...south, siteAspect: undefined }).percent, 10);
  // The site aspect only matters under a stated inversion.
  assert.equal(fineDeadMoisture(T, { ...south, inversion: false }).percent, 10);
  // The inversion example (c) is unchanged by an explicit site aspect equal to the cell aspect.
  assert.equal(fineDeadMoisture(T, { ...night, inversion: true, elevationDiffM: -1500 * FT, siteAspect: 0 }).percent, 22);
  for (const bad of [NaN, -1, 361, '0', null, Infinity]) assert.throws(() => fineDeadMoisture(T, { ...south, siteAspect: bad }), MoistureError);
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

// Hourly series: UTC times are moved to mean solar time (longitude / 15 hours) before the tables are read.
const site = { latitude: 40, longitude: -8, aspect: 0, slopePercent: 10, shaded: false, elevationDiffM: 0, inversion: false };
const wxAt = (iso, temp = 25, rh = 30) => ({ time: [Date.parse(iso)], temp: [temp], rh: [rh] });

test('series: same weather, one entry per hour, with the time kept', () => {
  const wx = { time: [Date.parse('2026-08-10T12:00:00Z'), Date.parse('2026-08-10T13:00:00Z')], temp: [25, 27], rh: [30, 25] };
  const s = moistureSeries(T, wx, site);
  assert.equal(s.length, 2);
  assert.equal(s[1].time, wx.time[1]);
  // 13:00 UTC at 8 W is 12:28 solar time: hour 12.
  assert.deepEqual(s[1].moisture, deadFuelMoisture(T, { ...site, tempC: 27, rh: 25, month: 8, hour: 12 }).moisture);
});

test('series: UTC is converted to solar time (08:00 UTC is 07:28 at 8 W, night table; at 0 E it is 08:00, day table)', () => {
  const wx = wxAt('2026-08-10T08:00:00Z');
  const west = moistureSeries(T, wx, { ...site, longitude: -8 })[0];
  const east = moistureSeries(T, wx, { ...site, longitude: 0 })[0];
  assert.deepEqual(west.moisture, deadFuelMoisture(T, { ...site, tempC: 25, rh: 30, month: 8, hour: 7 }).moisture);
  assert.deepEqual(east.moisture, deadFuelMoisture(T, { ...site, tempC: 25, rh: 30, month: 8, hour: 8 }).moisture);
});

test('series: the month follows the solar date, not the UTC date', () => {
  // 31 July 22:00 UTC at 150 E is 1 August 08:00 solar time: August group, day table.
  const s = moistureSeries(T, wxAt('2026-07-31T22:00:00Z'), { ...site, longitude: 150 })[0];
  assert.deepEqual(s.moisture, deadFuelMoisture(T, { ...site, tempC: 25, rh: 30, month: 8, hour: 8 }).moisture);
});

test('series: where the tables do not apply the hour has no value and a reason', () => {
  const s = moistureSeries(T, wxAt('2026-08-10T12:00:00Z', 25, 30), { ...site, latitude: -20 })[0];
  assert.equal(s.moisture, null);
  assert.equal(s.reason, 'southern-hemisphere');
});

test('series: bad input is refused', () => {
  const ok = wxAt('2026-08-10T12:00:00Z');
  for (const bad of [null, 'x', {}, { ...ok, rh: [] }, { ...ok, temp: [20, 21] }, { time: [], temp: [], rh: [] },
    { ...ok, time: [NaN] }, { ...ok, time: ['2026'] }, { ...ok, temp: ['20'] }, { ...ok, rh: [101] }]) {
    assert.throws(() => moistureSeries(T, bad, site), MoistureError);
  }
  for (const badSite of [null, 'x', { ...site, longitude: 181 }, { ...site, longitude: NaN }, { ...site, longitude: undefined }, { ...site, aspect: -1e9 * Infinity }]) {
    assert.throws(() => moistureSeries(T, ok, badSite), MoistureError);
  }
});

const scJson = JSON.parse(readFileSync(new URL('../tables/scott-burgan-2005-moisture-scenarios.json', import.meta.url), 'utf8'));
const SC = loadMoistureScenarios(scJson);

test('scenarios: values equal Scott and Burgan (2005) Tables 3 and 4, as in SPREAD_MODEL 4.1', () => {
  assert.deepEqual(scenarioMoisture(SC, 'D1', 'L1'), { h1: 0.03, h10: 0.04, h100: 0.05, herb: 0.3, woody: 0.6 });
  assert.deepEqual(scenarioMoisture(SC, 'D2', 'L2'), { h1: 0.06, h10: 0.07, h100: 0.08, herb: 0.6, woody: 0.9 });
  assert.deepEqual(scenarioMoisture(SC, 'D3', 'L3'), { h1: 0.09, h10: 0.1, h100: 0.11, herb: 0.9, woody: 1.2 });
  assert.deepEqual(scenarioMoisture(SC, 'D4', 'L4'), { h1: 0.12, h10: 0.13, h100: 0.14, herb: 1.2, woody: 1.5 });
  // dead and live are chosen independently
  assert.deepEqual(scenarioMoisture(SC, 'D2', 'L4'), { h1: 0.06, h10: 0.07, h100: 0.08, herb: 1.2, woody: 1.5 });
});

test('scenarios: unknown names are refused, not guessed', () => {
  for (const [d, l] of [['D5', 'L1'], ['D1', 'L0'], ['d1', 'L1'], [undefined, 'L1'], ['D1', null], ['L1', 'D1'], ['__proto__', 'L1']]) {
    assert.throws(() => scenarioMoisture(SC, d, l), MoistureError);
  }
});

test('scenarios: bad files are refused whole', () => {
  const copy = () => JSON.parse(JSON.stringify(scJson));
  assert.throws(() => loadMoistureScenarios(null), MoistureError);
  assert.throws(() => loadMoistureScenarios({}), MoistureError);
  assert.throws(() => loadMoistureScenarios({ ...copy(), format: 'other' }), MoistureError);
  let bad = copy(); delete bad.live.L3;
  assert.throws(() => loadMoistureScenarios(bad), MoistureError);
  bad = copy(); bad.dead.D2.h10 = '7';
  assert.throws(() => loadMoistureScenarios(bad), MoistureError);
  bad = copy(); bad.dead.D1.h1 = 0;
  assert.throws(() => loadMoistureScenarios(bad), MoistureError);
  bad = copy(); bad.live.L4.woody = 301;
  assert.throws(() => loadMoistureScenarios(bad), MoistureError);
  bad = copy(); bad.live.L1.herb = NaN;
  assert.throws(() => loadMoistureScenarios(bad), MoistureError);
  bad = copy(); delete bad.dead;
  assert.throws(() => loadMoistureScenarios(bad), MoistureError);
});

test('month groups match the published sheets', () => {
  // Day, shaded, east, 08:00, same elevation: block 0, index 1.
  const m = (month) => fineDeadMoisture(T, { ...day, month, hour: 8, shaded: true, aspect: 90 }).percent;
  const base = T.dayReference['70-89'][4];
  for (const mo of [5, 6, 7]) assert.equal(m(mo), base + T.mayJulyCorrections.shaded.E[1]);
  for (const mo of [2, 3, 4, 8, 9, 10]) assert.equal(m(mo), base + T.febAprAugOctCorrections.shaded.E[1]);
  for (const mo of [11, 12, 1]) assert.equal(m(mo), base + T.novJanCorrections.shaded.E[1]);
});
