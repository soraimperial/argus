import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { parseStaticSites } from '../site/js/static-sites.js';
import { parseConcelhos } from '../site/js/pir.js';
import { buildFile, firmsUrl, nearPortugal, parseTable, SATELLITES } from '../tools/hotspots/hotspots.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../regions/portugal/${f}`, import.meta.url), 'utf8'));
const sites = parseStaticSites(read('static-sites.json')), concelhos = parseConcelhos(read('concelhos.geojson'));
const HEAD = 'latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight';
const row = ({ lat = 40.2, lon = -8, date = '2026-08-10', time = '135', conf = 'n', frp = '2.81' } = {}) => `${lat},${lon},330.6,0.36,0.57,${date},${time},N21,VIIRS,${conf},2.0NRT,287.7,${frp},N`;
const csv = (...rows) => [HEAD, ...rows].join('\n');
const now = Date.parse('2026-08-10T12:00:00Z');
const build = (...texts) => buildFile({ tables: texts.map((text, i) => ({ id: SATELLITES[i].id, text })), sites, concelhos, now });

test('a table is read by its column names, hours without leading zeros included', () => {
  const { rows, unreadable } = parseTable(csv(row(), row({ time: '5', conf: 'high' }), row({ frp: '' })));
  assert.equal(unreadable, 0);
  assert.deepEqual(rows[0], { lon: -8, lat: 40.2, time: Date.parse('2026-08-10T01:35:00Z'), frp: 2.81, confidence: 'n' });
  assert.equal(rows[1].time, Date.parse('2026-08-10T00:05:00Z'));
  assert.equal(rows[1].confidence, 'h');
  assert.equal(rows[2].frp, null);
});

test('bad rows are counted, a wrong table is refused', () => {
  const bad = [row({ lat: 'x' }), row({ lat: '' }), row({ lon: 200 }), row({ date: '10/08/2026' }), row({ time: '2570' }), row({ conf: '?' }), '40,-8'];
  const r = parseTable(csv(row(), ...bad));
  assert.equal(r.rows.length, 1);
  assert.equal(r.unreadable, bad.length);
  for (const t of ['', 'Invalid MAP_KEY.', '<html></html>', 'latitude,longitude\n1,2']) assert.throws(() => parseTable(t), RangeError);
});

test('the file keeps recent hotspots of Portugal, newest first, and counts what it leaves out', () => {
  const s = sites[0];
  const { file, problems } = build(
    csv(row(), row({ time: '1130' }), row({ date: '2026-08-08', time: '1100' }), row({ date: '2026-08-08', time: '1300' })),
    csv(row({ conf: 'l' }), row({ lat: s.lat, lon: s.lon }), row({ lat: 40.4, lon: -6.2 }), row({ date: '2026-08-11' })),
    csv());
  assert.deepEqual(problems, []);
  assert.deepEqual(file.hotspots.map((h) => new Date(h[2] * 1000).toISOString().slice(5, 16)), ['08-10T11:30', '08-10T01:35', '08-08T13:00']);
  assert.deepEqual(file.hotspots[1], [-8, 40.2, Date.parse('2026-08-10T01:35:00Z') / 1000, 2.81, 'N20', 'n']);
  assert.deepEqual(file.leftOut, { lowConfidence: 1, knownSites: 1, outside: 1, unreadable: 1 });
  assert.ok(file.satellites.every((x) => x.ok));
  assert.equal(file.made, '2026-08-10T12:00:00.000Z');
});

test('no hotspots is a valid answer; a missing satellite is said; no satellite at all is an error', () => {
  assert.deepEqual(build(csv(), csv(), csv()).file.hotspots, []);
  const { file, problems } = build(csv(row()), null, 'Invalid MAP_KEY.');
  assert.deepEqual(file.satellites, [{ id: 'N20', ok: true }, { id: 'N21', ok: false }, { id: 'SNPP', ok: false }]);
  assert.equal(problems.length, 1);
  assert.throws(() => build(null, null, null), /no satellite/);
  assert.throws(() => build(csv(row({ conf: '?' }))), /no row could be read/);
});

test('places just over the border are kept, far ones are not', () => {
  assert.equal(nearPortugal(concelhos, -8, 40.2), true);
  assert.equal(nearPortugal(concelhos, -7, 38.88), true); // Spain, 2.9 km from the border
  assert.equal(nearPortugal(concelhos, -6.97, 38.88), false); // Badajoz, 5.5 km
  assert.equal(nearPortugal(concelhos, -6.34, 38.92), false); // Merida
  assert.equal(nearPortugal(concelhos, -9.6, 39.8), false); // sea
});

test('the address asks for one satellite, the box and three days', () => {
  assert.equal(firmsUrl('KEY', 'VIIRS_NOAA20_NRT', [-9.6, 36.9, -6.1, 42.2]), 'https://firms.modaps.eosdis.nasa.gov/api/area/csv/KEY/VIIRS_NOAA20_NRT/-9.6,36.9,-6.1,42.2/3');
});

test('without a key the script stops, and does not repeat what it was given', () => {
  const r = spawnSync(process.execPath, ['tools/hotspots/make.mjs'], { cwd: new URL('..', import.meta.url), env: { ...process.env, FIRMS_MAP_KEY: 'not-a-key' }, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /FIRMS_MAP_KEY is not set/);
  assert.doesNotMatch(r.stdout + r.stderr, /not-a-key/);
});
