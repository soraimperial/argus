// The experimental perimeters: the file is checked, then drawn on a stand-in for the map. The switch and the panel are those of the hotspots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PERIMETERS, createPerimeters, layersOf } from '../site/js/perimeters-view.js';
import { shownPerimeters } from '../site/js/fire-match.js';
import { describeLeftOut, describePerimeter, getPerimeters, parsePerimeters, toShapes } from '../site/js/perimeters.js';
import { HOTSPOTS } from '../site/js/hotspots-view.js';
import { FIRES } from '../site/js/fires-view.js';
import { makeT } from '../site/js/i18n.js';
import { parseConcelhos } from '../site/js/pir.js';
import { perimeterFile, readTables } from '../tools/hotspots/hotspots.mjs';

const BBOX = [-9.6, 36.9, -6.1, 42.2], HOUR = 3600_000, NOW = Date.parse('2026-08-10T12:00:00Z');
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const texts = (l) => makeT(JSON.parse(read(`site/locales/${l}.json`)));
const RING = [[-8, 40], [-7.9, 40], [-7.9, 40.1], [-8, 40]];
const fire = (more = {}) => ({ first: (NOW - 30 * HOUR) / 1000, last: (NOW - 2 * HOUR) / 1000, hotspots: 1234, areaHa: 1263, filledHa: 0, outline: [[RING]], front: [[[-8, 40], [-7.9, 40]]], ...more });
const file = (fires = [], more = {}) => ({ format: 'argus-perimeters', version: 1, made: new Date(NOW - 600_000).toISOString(), days: 30, leftOut: { small: 0, tooLarge: 0, steady: 0 }, satellites: ['N20', 'N21'].map((id) => ({ id, ok: true })), fires, ...more });
const parse = (...a) => parsePerimeters(file(...a), BBOX);

test('the file the job makes is the file the page reads', () => {
  const rows = Array.from({ length: 6 }, (_, i) => `${40.2 + (i % 3) * 0.004},${-8 + Math.floor(i / 3) * 0.005},2026-08-10,1130,n,5`);
  const got = readTables({ tables: [{ id: 'N20', texts: [['latitude,longitude,acq_date,acq_time,confidence,frp', ...rows].join('\n')] }, { id: 'N21', texts: [null] }], now: NOW });
  const made = perimeterFile({ read: got, sites: [], concelhos: parseConcelhos(JSON.parse(read('regions/portugal/concelhos.geojson'))), now: NOW });
  const p = parsePerimeters(JSON.parse(JSON.stringify(made)), BBOX);
  assert.equal(p.fires.length, 1);
  assert.equal(p.fires[0].hotspots, 6);
  assert.deepEqual(p.missing, ['NOAA-21']);
});

test('a file with any problem is refused as a whole', async () => {
  const files = [{ format: 'argus-hotspots' }, { version: 2 }, { made: 'x' }, { satellites: [] }, { satellites: [{ id: 'SNPP', ok: true }] }, { fires: null }, { fires: [null] }, { leftOut: null }, { leftOut: { small: 1, tooLarge: 0 } }].map((x) => file([], x));
  const fires = [{ first: null }, { last: '5' }, { first: NOW / 1000 }, { last: (NOW + 9 * HOUR) / 1000 }, { hotspots: 1.5 }, { areaHa: -1 }, { outline: null }, { outline: [] }, { outline: [[]] }, { outline: [[RING.slice(0, 3)]] },
    { outline: [[[...RING.slice(0, 3), [-8, 40.05]]]] }, { outline: [[[[0, 0], [1, 0], [1, 1], [0, 0]]]] }, { outline: [[RING.map(([x]) => [x, null])]] }, { front: [] }, { front: [[[-8, 40]]] }, { front: undefined }].map((x) => file([fire(), fire(x)]));
  for (const f of [null, [], ...files, ...fires]) assert.throws(() => parsePerimeters(f, BBOX), RangeError, JSON.stringify(f));
  await assert.rejects(getPerimeters({ bbox: BBOX, fetchImpl: async () => new Response('Not found', { status: 404 }) }));
});

test('ended fires are not shown; the front only while its hotspots are of the last day; small fires on top', () => {
  const p = parse([fire({ areaHa: 10 }), fire({ last: (NOW - 25 * HOUR) / 1000 }), fire({ first: (NOW - 200 * HOUR) / 1000, last: (NOW - 121 * HOUR) / 1000 }), fire({ front: null, areaHa: 50 })]);
  const now = shownPerimeters(p, NOW); // no list of occurrences
  assert.deepEqual(now.map((f) => f.id), [0, 1, 3]);
  assert.deepEqual(toShapes(now, NOW).features.map((f) => `${f.properties.id} ${f.properties.part}`), ['1 outline', '3 outline', '0 outline', '0 front']);
});

test('the box says experimental, rounds the area and gives the age, in both languages', () => {
  const say = (l, locale) => describePerimeter(parse([fire()]).fires[0], { t: texts(l), locale, now: NOW }).map((r) => `${r.label}: ${r.value}`);
  assert.deepEqual(say('en', 'en-GB'), ['type: PERIMETER, EXPERIMENTAL', 'area: ~1,300 ha', 'first seen: 09/08/2026 07:00', 'last seen: 11:00 (2 h ago)', 'hotspots: 1,234', 'src: ARGUS, FROM NASA FIRMS']);
  assert.equal(say('pt', 'pt-PT')[0], 'tipo: PERÍMETRO, EXPERIMENTAL');
  assert.equal(say('pt', 'pt-PT')[3], 'visto por último: 11:00 (há 2 h)');
});

class Part {
  constructor() { this.children = []; this.on = {}; this.hidden = false; this.textContent = ''; this.classList = { toggle() {} }; this.style = { setProperty() {} }; }
  append(...c) { this.children.push(...c); }
  setAttribute() {}
  addEventListener(k, f) { this.on[k] = f; }
}
class FakeMap {
  sources = {}; layers = []; events = {}; under = []; popup = null; moves = 0;
  on(k, f) { this.events[k] = f; }
  getSource(id) { return this.sources[id]; }
  addSource(id, x) { this.sources[id] = { ...x, setData(d) { this.data = d; } }; }
  getLayer(id) { return this.layers.find((l) => l.id === id); }
  addLayer(l) { this.layers.push(l); }
  getLayersOrder() { return this.layers.map((l) => l.id); }
  moveLayer(id, before) { this.moves += 1; const l = this.getLayer(id), rest = this.layers.filter((x) => x !== l), at = before ? rest.findIndex((x) => x.id === before) : rest.length; this.layers = rest.toSpliced(at, 0, l); }
  setLayoutProperty(id, k, v) { this.getLayer(id).layout[k] = v; }
  setPaintProperty(id, k, v) { this.getLayer(id).paint[k] = v; }
  queryRenderedFeatures(_box, { layers }) { assert.deepEqual(layers, [PERIMETERS]); return this.under.map((id) => ({ properties: { id } })); }
}
class Popup {
  setLngLat(p) { this.at = p; return this; }
  setDOMContent() { return this; }
  addTo(map) { this.map = map; map.popup = this; return this; }
  getElement() { return new Part(); }
  remove() { this.map.popup = null; }
}

test('on the map: together under hotspots and fires, the box where the map was clicked, colours of the map underneath', async () => {
  const map = new FakeMap(), dom = { on: new Part(), status: new Part(), credit: new Part() };
  let scheme = 'dark';
  const doc = { hidden: false, createElement: () => new Part(), addEventListener() {} };
  const view = createPerimeters({ map, ml: { Popup }, dom, t: () => texts('en'), lang: () => 'en', scheme: () => scheme, bbox: BBOX, source: async () => parse([fire()]), clock: () => NOW, doc });
  view.styled();
  for (const id of [HOTSPOTS, 'weather', FIRES]) map.addLayer({ id });
  map.events.styledata();
  const mine = layersOf('dark').map((l) => l.id);
  assert.deepEqual(map.getLayersOrder(), [...mine, HOTSPOTS, 'weather', FIRES]);
  map.moveLayer('weather', PERIMETERS);
  map.moveLayer(mine[2]);
  map.events.styledata();
  assert.deepEqual(map.getLayersOrder(), ['weather', ...mine, HOTSPOTS, FIRES]);
  const { moves } = map;
  map.events.styledata();
  assert.equal(map.moves, moves);
  view.setActive(true);
  await new Promise((r) => { setTimeout(r, 15); });
  assert.equal(dom.status.textContent, '1 fire outlined.');
  assert.ok(mine.every((id) => map.getLayer(id).layout.visibility === 'visible'));
  const at = { point: { x: 1, y: 1 }, lngLat: { lng: -7.95, lat: 40.02 } };
  assert.equal(view.open(at), false);
  map.under = [0];
  assert.equal(view.open(at), true);
  assert.deepEqual(map.popup.at, at.lngLat);
  scheme = 'light';
  view.restyle();
  assert.deepEqual(map.getLayer(mine[2]).paint['line-color'], layersOf('light')[2].paint['line-color']);
  view.setActive(false);
  assert.equal(map.popup, null);
  assert.ok(mine.every((id) => map.getLayer(id).layout.visibility === 'none'));
});

test('the page has every part the perimeters need', () => {
  for (const id of ['on', 'status', 'legend', 'credit']) assert.ok(read('site/index.html').includes(`id="perimeters-${id}"`), id);
});

test('active fires without an outline are told, each with its reason', () => {
  assert.deepEqual(describeLeftOut(parse(), texts('en')), []);
  assert.deepEqual(describeLeftOut(parse([], { leftOut: { small: 2, tooLarge: 1, steady: 1 } }), texts('en')),
    ['Without outline, fewer than 5 hotspots: 2.', 'Without outline, too large to calculate: 1.', 'Without outline, taken as a permanent heat source: 1.']);
});
