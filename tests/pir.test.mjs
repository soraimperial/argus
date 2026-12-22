import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PIR_CLASSES, pirClassKey, pirUrl, parsePir, getPir, parseConcelhos, concelhoAt, pirFor } from '../site/js/pir.js';

const feed = (rcm, extra = {}) => ({
  dataPrev: '2026-12-22', dataRun: '2026-12-21', fileDate: '2026-12-22 09:35:01',
  local: Object.fromEntries(Object.entries(rcm).map(([k, v]) => [k, { data: { rcm: v }, dico: k, latitude: 39, longitude: -8 }])), ...extra,
});

test('class numbers 1 to 5 map to the five names, lowest first; anything else has no name', () => {
  assert.deepEqual(PIR_CLASSES, ['reduzido', 'moderado', 'elevado', 'muito_elevado', 'maximo']);
  assert.equal(pirClassKey(1), 'reduzido');
  assert.equal(pirClassKey(5), 'maximo');
  for (const bad of [0, 6, 1.5, '2', null, undefined, NaN]) assert.equal(pirClassKey(bad), null, String(bad));
});

test('the file addresses are d0, d1 and d2 only', () => {
  assert.equal(pirUrl(0), 'https://api.ipma.pt/open-data/forecast/meteorology/rcm/rcm-d0.json');
  assert.equal(pirUrl(2), 'https://api.ipma.pt/open-data/forecast/meteorology/rcm/rcm-d2.json');
  for (const bad of [-1, 3, 1.5, '0', NaN]) assert.throws(() => pirUrl(bad), RangeError, String(bad));
});

test('a good daily file gives the date and the class of each municipality', () => {
  const r = parsePir(feed({ '1001': 1, '1106': 2, '0101': 5 }));
  assert.equal(r.date, '2026-12-22');
  assert.equal(r.run, '2026-12-21');
  assert.deepEqual(r.classes, { '1001': 1, '1106': 2, '0101': 5 });
});

test('entries with a bad code or class are left out, never guessed', () => {
  const r = parsePir(feed({ '1001': 1, '1106': 2, '0101': 3, '0105': 4, '0102': 0, '0103': 6, '0104': 2.5, abc: 1 }));
  assert.deepEqual(Object.keys(r.classes).sort(), ['0101', '0105', '1001', '1106']); // 4 of 8 valid: just enough
  assert.throws(() => parsePir(feed({ '1001': 1, '1106': 2, '0101': 3, '0102': 0, '0103': 6, '0104': 2.5, abc: 1 })), /too few/); // 3 of 7
  const noData = feed({ '1001': 1, '1106': 1, '0101': 1 });
  noData.local['0102'] = {};
  noData.local['0103'] = null;
  assert.equal(Object.keys(parsePir(noData).classes).length, 3);
});

test('a file that is not usable is refused', () => {
  for (const bad of [null, [], 'x', 5, {}, { dataPrev: '2026-12-22' }, { dataPrev: '2026-12-22', local: [] }, { dataPrev: '2026-12-22', local: {} },
    { dataPrev: 'today', local: feed({ '1001': 1 }).local }, { dataPrev: '2026-13-45', local: feed({ '1001': 1 }).local }, { local: feed({ '1001': 1 }).local },
    feed({ '1001': 0, '1002': 9, '1003': 1 }), feed({ '1001': 'x' })]) {
    assert.throws(() => parsePir(bad), Error, JSON.stringify(bad).slice(0, 60));
  }
});

test('getPir reads the three days, keeps a day as null when its file fails, and refuses when none can be read', async () => {
  const answer = (rcm, date) => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(feed(rcm, { dataPrev: date })) });
  const fetchImpl = async (url) => {
    if (url.endsWith('rcm-d0.json')) return answer({ '1001': 1 }, '2026-12-22');
    if (url.endsWith('rcm-d1.json')) return answer({ '1001': 2 }, '2026-12-23');
    return { ok: false, status: 404, headers: { get: () => null }, text: async () => '' };
  };
  const r = await getPir({ fetchImpl });
  assert.equal(r.days.length, 3);
  assert.equal(r.days[0].date, '2026-12-22');
  assert.equal(r.days[1].classes['1001'], 2);
  assert.equal(r.days[2], null);
  assert.deepEqual(pirFor(r, '1001'), [{ date: '2026-12-22', cls: 1 }, { date: '2026-12-23', cls: 2 }]);
  assert.deepEqual(pirFor(r, '9999'), [{ date: '2026-12-22', cls: null }, { date: '2026-12-23', cls: null }]);
  await assert.rejects(getPir({ fetchImpl: async () => ({ ok: false, status: 500, headers: { get: () => null }, text: async () => '' }) }), /no PIR file/);
  assert.deepEqual(pirFor(null, '1001'), []);
});

// Two squares side by side (A: lon 0 to 1, B: lon 1 to 2), B has a hole, C is a two-part municipality.
const square = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
const outlines = (extra = []) => ({
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { dtmn: '0001', name: 'A' }, geometry: { type: 'Polygon', coordinates: [square(0, 0, 1, 1)] } },
    { type: 'Feature', properties: { dtmn: '0002', name: 'B' }, geometry: { type: 'Polygon', coordinates: [square(1, 0, 2, 1), square(1.4, 0.4, 1.6, 0.6)] } },
    { type: 'Feature', properties: { dtmn: '0003', name: 'C' }, geometry: { type: 'MultiPolygon', coordinates: [[square(5, 5, 6, 6)], [square(8, 5, 9, 6)]] } },
    { type: 'Feature', properties: { dtmn: '0004', name: 'D (in the hole of B)' }, geometry: { type: 'Polygon', coordinates: [square(1.4, 0.4, 1.6, 0.6)] } },
    ...extra,
  ],
});

test('a point is found in its municipality, in a hole of another, in either part of a multipolygon, and nowhere else', () => {
  const idx = parseConcelhos(outlines());
  assert.equal(concelhoAt(idx, 0.5, 0.5).name, 'A');
  assert.equal(concelhoAt(idx, 1.5, 0.2).name, 'B');
  assert.equal(concelhoAt(idx, 1.5, 0.5).dtmn, '0004'); // the hole of B belongs to D
  assert.equal(concelhoAt(idx, 5.5, 5.5).name, 'C');
  assert.equal(concelhoAt(idx, 8.5, 5.5).name, 'C');
  assert.equal(concelhoAt(idx, 7, 5.5), null); // between the two parts
  assert.equal(concelhoAt(idx, -1, 0.5), null);
  assert.equal(concelhoAt(idx, 0.5, 3), null);
});

test('a point lookup refuses bad points and a missing index', () => {
  const idx = parseConcelhos(outlines());
  for (const [lon, lat] of [[NaN, 0.5], [0.5, NaN], [null, 0.5], [undefined, undefined], ['0.5', '0.5'], [Infinity, 0]]) assert.equal(concelhoAt(idx, lon, lat), null, `${lon},${lat}`);
  assert.equal(concelhoAt(null, 0.5, 0.5), null);
  assert.equal(concelhoAt({}, 0.5, 0.5), null);
});

test('bad outline files are refused whole', () => {
  const mk = (f) => ({ type: 'FeatureCollection', features: [f] });
  const ok = { type: 'Feature', properties: { dtmn: '0001', name: 'A' }, geometry: { type: 'Polygon', coordinates: [square(0, 0, 1, 1)] } };
  const bad = [
    null, [], {}, { type: 'FeatureCollection', features: [] }, { type: 'Feature' },
    mk({ ...ok, properties: { dtmn: '1', name: 'A' } }),
    mk({ ...ok, properties: { dtmn: '0001', name: '' } }),
    mk({ ...ok, properties: null }),
    mk({ ...ok, geometry: null }),
    mk({ ...ok, geometry: { type: 'Point', coordinates: [0, 0] } }),
    mk({ ...ok, geometry: { type: 'Polygon', coordinates: [] } }),
    mk({ ...ok, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [0, 0]]] } }),
    mk({ ...ok, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, NaN], [0, 0]]] } }),
    mk({ ...ok, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 91], [0, 1], [0, 0]]] } }),
    { type: 'FeatureCollection', features: [ok, ok] }, // repeated code
  ];
  for (const b of bad) assert.throws(() => parseConcelhos(b), Error, JSON.stringify(b).slice(0, 70));
});

// The real file, made by tools/pir/prepare.py, and positions taken from IPMA's feed (the centroid it gives for 1001 and 1106).
const real = JSON.parse(readFileSync(new URL('../regions/portugal/concelhos.geojson', import.meta.url), 'utf8'));

test('the real outline file holds 278 municipalities with unique 4-digit codes', () => {
  const idx = parseConcelhos(real);
  assert.equal(idx.items.length, 278);
  assert.equal(new Set(idx.items.map((i) => i.dtmn)).size, 278);
});

test('known places fall in the right municipality; places outside mainland Portugal in none', () => {
  const idx = parseConcelhos(real);
  assert.deepEqual(concelhoAt(idx, -9.1286, 38.766), { dtmn: '1106', name: 'Lisboa' }); // IPMA's centroid of 1106
  assert.equal(concelhoAt(idx, -8.97, 39.55).dtmn, '1001'); // IPMA's centroid of 1001
  for (const [name, lon, lat] of [['Coimbra', -8.4292, 40.2033], ['Évora', -7.9097, 38.5714], ['Faro', -7.9304, 37.0194], ['Bragança', -6.7577, 41.8061]]) {
    assert.equal(concelhoAt(idx, lon, lat)?.name, name, name);
  }
  for (const [lon, lat] of [[-3.7, 40.4], [-12, 38], [-16.9, 32.7], [-25.7, 37.8]]) assert.equal(concelhoAt(idx, lon, lat), null, `${lon},${lat}`);
});
