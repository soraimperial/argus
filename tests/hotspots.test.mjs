import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { parseStaticSites } from '../site/js/static-sites.js';
import { parseConcelhos } from '../site/js/pir.js';
import { firmsUrl, hotspotFile, nearPortugal, parseTable, perimeterFile, pieces, readTables, SATELLITES } from '../tools/hotspots/hotspots.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(`../regions/portugal/${f}`, import.meta.url), 'utf8'));
const sites = parseStaticSites(read('static-sites.json')), concelhos = parseConcelhos(read('concelhos.geojson'));
const HEAD = 'latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight';
const row = ({ lat = 40.2, lon = -8, date = '2026-08-10', time = '135', conf = 'n', frp = '2.81' } = {}) => `${lat},${lon},330.6,0.36,0.57,${date},${time},N21,VIIRS,${conf},2.0NRT,287.7,${frp},N`;
const csv = (...rows) => [HEAD, ...rows].join('\n');
const now = Date.parse('2026-08-10T12:00:00Z');
// texts: one table for each satellite; older: a second, older piece for each.
const readAll = (texts, older) => readTables({ tables: texts.map((text, i) => ({ id: SATELLITES[i].id, texts: older ? [text, older[i]] : [text] })), now });
const build = (...texts) => { const read = readAll(texts); return { file: hotspotFile({ read, sites, concelhos, now }), problems: read.problems }; };
const outline = (texts, older) => perimeterFile({ read: readAll(texts, older), sites, concelhos, now });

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
    csv(row({ conf: 'l' }), row({ lat: s.lat, lon: s.lon }), row({ lat: 40.4, lon: -6.2 }), row({ date: '2026-08-11' })));
  assert.deepEqual(problems, []);
  assert.deepEqual(file.hotspots.map((h) => new Date(h[2] * 1000).toISOString().slice(5, 16)), ['08-10T11:30', '08-10T01:35', '08-08T13:00']);
  assert.deepEqual(file.hotspots[1], [-8, 40.2, Date.parse('2026-08-10T01:35:00Z') / 1000, 2.81, 'N20', 'n']);
  assert.deepEqual(file.leftOut, { lowConfidence: 1, knownSites: 1, outside: 1, unreadable: 1 });
  assert.ok(file.satellites.every((x) => x.ok));
  assert.equal(file.made, '2026-08-10T12:00:00.000Z');
});

test('no hotspots is a valid answer; a missing satellite is said; no satellite at all is an error', () => {
  assert.deepEqual(build(csv(), csv()).file.hotspots, []);
  for (const [other, said] of [[null, 0], ['Invalid MAP_KEY.', 1]]) {
    const { file, problems } = build(csv(row()), other);
    assert.deepEqual(file.satellites, [{ id: 'N20', ok: true }, { id: 'N21', ok: false }]);
    assert.equal(problems.length, said);
  }
  assert.throws(() => build(null, null), /no satellite/);
  assert.throws(() => build(csv(row({ conf: '?' }))), /1 of 1 rows could not be read/);
  const many = build(csv(row(), ...Array(9).fill(row({ conf: '?' }))), csv());
  assert.deepEqual(many.file.satellites.map((x) => x.ok), [false, true], 'one row in ten read: the table does not count as received');
  assert.equal(many.file.hotspots.length, 1, 'what was read is still shown');
});

test('places just over the border are kept, far ones are not', () => {
  assert.equal(nearPortugal(concelhos, -8, 40.2), true);
  assert.equal(nearPortugal(concelhos, -7, 38.88), true); // Spain, 2.9 km from the border
  assert.equal(nearPortugal(concelhos, -6.97, 38.88), false); // Badajoz, 5.5 km
  assert.equal(nearPortugal(concelhos, -6.34, 38.92), false); // Merida
  assert.equal(nearPortugal(concelhos, -9.6, 39.8), false); // sea
});

test('a fire beside a known heat site keeps all its hotspots', () => {
  const s = sites[0], beside = { lat: s.lat + (s.radiusM + 300) / 111320, lon: s.lon };
  const { file } = build(csv(row({ lat: s.lat, lon: s.lon }), row(beside)));
  assert.equal(file.hotspots.length, 2);
  assert.equal(file.leftOut.knownSites, 0);
});

// Seven hotspots in a block of about 1 km, on 6 August, and one more beside them on the 9th.
const block = Array.from({ length: 7 }, (_, i) => row({ lat: 40.2 + (i % 3) * 0.004, lon: -8 + Math.floor(i / 3) * 0.005, date: '2026-08-06' }));

test('perimeters: a fire is followed from its older hotspots; small, ended and doubtful ones get no outline', () => {
  const far = row({ lat: 41, lon: -7.5, date: '2026-08-09' }), ended = block.map((r) => r.replace('40.2', '39.5').replace('2026-08-06', '2026-08-03'));
  const p = outline([csv(row({ date: '2026-08-09' }), far, row({ lat: 40.5, conf: 'l' })), csv()], [csv(...block), csv(...ended)]);
  assert.equal(p.fires.length, 1);
  const [f] = p.fires;
  assert.equal(f.hotspots, 8);
  assert.deepEqual([f.first, f.last].map((t) => new Date(t * 1000).toISOString().slice(0, 16)), ['2026-08-06T01:35', '2026-08-09T01:35']);
  assert.ok(f.areaHa > 100 && f.areaHa < 250, `${f.areaHa} ha`);
  assert.ok(f.front.length >= 1);
  assert.deepEqual(p.leftOut, { small: 1, tooLarge: 0, steady: 0 });
  assert.deepEqual(p.satellites, [{ id: 'N20', ok: true }, { id: 'N21', ok: true }]);
});

test('perimeters: an older piece that did not come is said, and does not touch the hotspots', () => {
  const read = readAll([csv(...block), csv()], [null, csv()]);
  assert.deepEqual(perimeterFile({ read, sites, concelhos, now }).satellites, [{ id: 'N20', ok: false }, { id: 'N21', ok: true }]);
  assert.deepEqual(hotspotFile({ read, sites, concelhos, now }).satellites, [{ id: 'N20', ok: true }, { id: 'N21', ok: true }]);
  assert.deepEqual(outline([csv(), csv()]).fires, []);
});

test('thirty days are asked for in pieces of five, the newest first and ending today', () => {
  assert.deepEqual(pieces(now), ['2026-08-06', '2026-08-01', '2026-07-27', '2026-07-22', '2026-07-17', '2026-07-12']);
  assert.equal(firmsUrl('KEY', 'VIIRS_NOAA20_NRT', [-9.6, 36.9, -6.1, 42.2], '2026-08-06'), 'https://firms.modaps.eosdis.nasa.gov/api/area/csv/KEY/VIIRS_NOAA20_NRT/-9.6,36.9,-6.1,42.2/5/2026-08-06');
});

test('without a key the script stops, and does not repeat what it was given', () => {
  const r = spawnSync(process.execPath, ['tools/hotspots/make.mjs'], { cwd: new URL('..', import.meta.url), env: { ...process.env, FIRMS_MAP_KEY: 'not-a-key' }, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /FIRMS_MAP_KEY is not set/);
  assert.doesNotMatch(r.stdout + r.stderr, /not-a-key/);
});
