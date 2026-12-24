// The satellite hotspots of the page: the file is checked, then drawn on a stand-in for the page and the map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOTSPOTS, RENEW_MS, createHotspots, layerOf, square } from '../site/js/hotspots-view.js';
import { ageClass, ago, condition, describeHotspot, getHotspots, parseHotspots, recent, toPoints } from '../site/js/hotspots.js';
import { FIRES } from '../site/js/fires-view.js';
import { makeT } from '../site/js/i18n.js';
import { hotspotFile, readTables, SATELLITES } from '../tools/hotspots/hotspots.mjs';
import { parseConcelhos } from '../site/js/pir.js';

const BBOX = [-9.6, 36.9, -6.1, 42.2], HOUR = 3600_000, NOW = Date.parse('2026-08-10T12:00:00Z');
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const texts = (l) => makeT(JSON.parse(read(`site/locales/${l}.json`)));
const spot = (hours, more = {}) => Object.values({ lon: -8, lat: 40.2, time: (NOW - hours * HOUR) / 1000, frp: 2.84, satellite: 'N21', confidence: 'n', ...more });
const file = (hotspots = [], more = {}) => ({ format: 'argus-hotspots', version: 1, made: new Date(NOW - 600_000).toISOString(), hours: 48, leftOut: { unreadable: 0 }, fields: ['lon', 'lat', 'time', 'frp', 'satellite', 'confidence'],
  satellites: ['N20', 'N21'].map((id) => ({ id, ok: true })), hotspots, ...more });
const parse = (...a) => parseHotspots(file(...a), BBOX);

test('the file the job makes is the file the page reads', () => {
  const csv = 'latitude,longitude,acq_date,acq_time,confidence,frp\n40.2,-8,2026-08-10,1130,n,2.84';
  const tables = readTables({ tables: SATELLITES.map(({ id }, i) => ({ id, texts: [i ? null : csv] })), now: NOW });
  const made = hotspotFile({ read: tables, sites: [], concelhos: parseConcelhos(JSON.parse(read('regions/portugal/concelhos.geojson'))), now: NOW });
  const f = parseHotspots(JSON.parse(JSON.stringify(made)), BBOX);
  assert.deepEqual(f.spots, [{ id: 0, lon: -8, lat: 40.2, time: NOW - HOUR / 2, frp: 2.84, satellite: 'NOAA-20' }]);
  assert.deepEqual(f.missing, ['NOAA-21']);
  assert.equal(f.made, NOW);
});

test('a file with any problem is refused as a whole', async () => {
  const wrong = [{ format: 'x' }, { version: 2 }, { made: 'today' }, { made: 5 }, { fields: ['lat', 'lon'] }, { satellites: [] }, { satellites: [{ id: 'X', ok: true }] }, { satellites: [null] }, { satellites: [{ id: 'N20' }] },
    { hotspots: null }, { leftOut: undefined }, { leftOut: { unreadable: '1' } }, { hotspots: [null] }, { hotspots: [[1, 2]] }].map((x) => file([], x));
  const rows = [{ lon: 0 }, { lat: '40' }, { time: null }, { time: (NOW + 9 * HOUR) / 1000 }, { time: 5 }, { frp: -1 }, { frp: 'x' }, { satellite: 'constructor' }, { confidence: 'l' }].map((x) => file([spot(1), spot(1, x)]));
  for (const f of [null, [], 'x', ...wrong, ...rows]) assert.throws(() => parseHotspots(f, BBOX), RangeError, JSON.stringify(f));
  await assert.rejects(getHotspots({ bbox: BBOX, fetchImpl: async () => new Response('Not found', { status: 404 }) }));
});

test('ages: three classes, then not shown', () => {
  assert.deepEqual([0, 5.9, 6, 23.9, 24, 47.9, 48, 60].map((h) => ageClass(NOW - h * HOUR, NOW)), [0, 0, 1, 1, 2, 2, -1, -1]);
  const f = parse([spot(47), spot(2), spot(49)]);
  assert.deepEqual(recent(f, NOW).map((h) => (NOW - h.time) / HOUR), [2, 47]);
  assert.deepEqual(toPoints(recent(f, NOW), NOW).features.map((p) => p.properties.age), [0, 2]);
  assert.deepEqual([59, 60, 179, -3].map((m) => ago(NOW - m * 60000, NOW, texts('en'))), ['59 min ago', '1 h ago', '2 h ago', '0 min ago']);
});

test('state of the file', () => {
  const f = parse();
  assert.equal(condition({ file: null, error: null }, NOW), 'loading');
  assert.equal(condition({ file: null, error: new Error() }, NOW), 'failed');
  assert.equal(condition({ file: f, error: null }, NOW), 'ok');
  assert.equal(condition({ file: f, error: new Error() }, NOW), 'kept');
  assert.equal(condition({ file: f, error: null }, NOW + 3 * HOUR), 'stale');
});

test('the box says heat, not fire, with the hour of Lisbon, in both languages', () => {
  const [h, none] = parse([spot(2), spot(3, { frp: null })]).spots;
  const say = (x, l, locale) => describeHotspot(x, { t: texts(l), locale, now: NOW }).map((r) => `${r.label}: ${r.value}`);
  assert.deepEqual(say(h, 'en', 'en-GB'), ['type: HEAT SEEN BY SATELLITE', 'seen: 11:00 (2 h ago)', 'power: 2.8 MW', 'satellite: NOAA-21', 'src: NASA FIRMS']);
  assert.deepEqual(say(h, 'pt', 'pt-PT').slice(0, 3), ['tipo: CALOR VISTO POR SATÉLITE', 'visto: 11:00 (há 2 h)', 'potência: 2,8 MW']);
  assert.equal(say(none, 'en', 'en-GB').length, 4);
});

// ---------- the page ----------

class Part {
  constructor() { this.children = []; this.on = {}; this.hidden = false; this.textContent = ''; this.classes = new Set(); this.style = { setProperty() {} };
    this.classList = { toggle: (c, on) => (on ? this.classes.add(c) : this.classes.delete(c)) }; }
  append(...c) { this.children.push(...c); }
  setAttribute() {}
  addEventListener(k, f) { this.on[k] = f; }
}
class Popup {
  setLngLat() { return this; }
  setDOMContent() { return this; }
  addTo(map) { this.map = map; map.popups.add(this); return this; }
  getElement() { return new Part(); }
  remove() { this.map.popups.delete(this); }
}
class FakeMap {
  sources = {}; layers = []; popups = new Set(); events = {}; under = []; moves = 0;
  on(k, f) { this.events[k] = f; }
  images = {};
  hasImage(id) { return id in this.images; }
  addImage(id, x) { this.images[id] = x; }
  getSource(id) { return this.sources[id]; }
  addSource(id, x) { this.sources[id] = { ...x, setData(d) { this.data = d; } }; }
  getLayer(id) { return this.layers.find((l) => l.id === id); }
  addLayer(l) { this.layers.push(l); }
  getLayersOrder() { return this.layers.map((l) => l.id); }
  moveLayer(id, before) { this.moves += 1; const l = this.getLayer(id), rest = this.layers.filter((x) => x !== l), at = before ? rest.findIndex((x) => x.id === before) : rest.length; this.layers = rest.toSpliced(at, 0, l); }
  setLayoutProperty(id, k, v) { this.getLayer(id).layout[k] = v; }
  setPaintProperty(id, k, v) { this.getLayer(id).paint[k] = v; }
  queryRenderedFeatures() { return this.under.map((id) => ({ properties: { id } })); }
}
const settle = () => new Promise((r) => { setTimeout(r, 15); }), AT = { point: { x: 1, y: 1 } };

function page(answers, options = {}) {
  const dom = { on: new Part(), status: new Part(), legend: new Part(), credit: new Part() }, map = new FakeMap(), asked = { n: 0, saved: [] }, time = { now: NOW };
  const doc = { hidden: false, on: {}, createElement: () => new Part(), addEventListener(k, f) { this.on[k] = f; } };
  const source = async () => { const a = answers[Math.min(asked.n++, answers.length - 1)]; if (a instanceof Error) throw a; return a; };
  const view = createHotspots({ map, ml: { Popup }, dom, t: () => texts('en'), lang: () => 'en', scheme: () => 'dark', bbox: BBOX, onSwitch: (on) => asked.saved.push(on), source, clock: () => time.now, doc, ...options });
  const press = (on) => { dom.on.checked = on; dom.on.on.change(); };
  return { dom, map, asked, time, doc, view, press, start: async () => { view.styled(); view.setActive(true); await settle(); }, later: async () => { time.now += RENEW_MS; view.setActive(true); await settle(); } };
}

test('dots, count, credit and box; the switch hides them, is remembered and stops the requests', async () => {
  const p = page([parse([spot(2), spot(30)])]);
  await p.start();
  assert.equal(p.map.getSource(HOTSPOTS).data.features.length, 2);
  assert.equal(p.dom.status.textContent, '2 in the last 48 h.');
  assert.equal(p.dom.credit.textContent, 'Source: NASA FIRMS, 12:50');
  assert.equal(p.view.open(AT), false);
  p.map.under = [0];
  assert.ok(p.view.over(AT.point) && p.view.open(AT));
  assert.equal(p.map.popups.size, 1);
  p.press(false);
  assert.equal(p.map.popups.size, 0);
  assert.equal(p.map.getLayer(HOTSPOTS).layout.visibility, 'none');
  assert.ok(p.dom.status.hidden && p.dom.legend.hidden && p.dom.credit.hidden);
  assert.equal(p.view.open(AT), false);
  await p.later();
  assert.equal(p.asked.n, 1);
  p.press(true);
  await settle();
  assert.equal(p.asked.n, 2);
  assert.deepEqual(p.asked.saved, [false, true]);
  p.view.setActive(false);
  assert.equal(p.map.getLayer(HOTSPOTS).layout.visibility, 'none');
});

test('"none" is said only of a whole, new file; failures and a missing satellite are said', async () => {
  const cases = [[[parse()], /^None detected in the last 48 h\.$/, false], [[new Error('down')], /^The satellite hotspots did not load/, true], [[parse([], { satellites: [{ id: 'N20', ok: true }, { id: 'N21', ok: false }] })], /^No data from NOAA-21/, false],
    [[parse([], { leftOut: { unreadable: 3 } })], /^Rows that could not be read: 3\.$/, false],
    [[parse([], { made: new Date(NOW - 5 * HOUR).toISOString() })], /^The satellite hotspots stopped being updated at 08:00\.$/, true]];
  for (const [answers, says, error] of cases) {
    const p = page(answers);
    await p.start();
    assert.match(p.dom.status.textContent, says);
    assert.equal(p.dom.status.classes.has('error'), error);
    assert.equal(p.view.trouble(), !says.source.startsWith('^None'));
    p.press(false);
    assert.equal(p.view.trouble(), false, 'switched off by choice');
    p.view.setActive(false);
  }
});

test('after a failed update the earlier hotspots stay and grow older', async () => {
  const p = page([parse([spot(5.9), spot(47.9)]), new Error('down')]);
  await p.start();
  await p.later();
  assert.deepEqual(p.map.getSource(HOTSPOTS).data.features.map((f) => f.properties.age), [1]);
  assert.match(p.dom.status.textContent, /last update failed.*1 in the last 48 h/);
  p.view.setActive(false);
});

test('switched off from the start, or in a hidden page, nothing is asked for', async () => {
  const off = page([parse()], { shown: false });
  await off.start();
  assert.equal(off.dom.on.checked, false);
  assert.equal(off.asked.n, 0);
  const hidden = page([parse()]);
  hidden.doc.hidden = true;
  await hidden.start();
  assert.equal(hidden.asked.n, 0);
});

test('hotspots stay just under the fires, and are moved only when needed', () => {
  const p = page([parse()]), order = () => p.map.getLayersOrder().join(' ');
  p.view.styled();
  p.map.addLayer({ id: 'weather' });
  p.map.events.styledata();
  assert.equal(order(), `weather ${HOTSPOTS}`);
  p.map.addLayer({ id: FIRES });
  p.map.layers = ['hotspots', 'weather', 'fires'].map((id) => p.map.getLayer(id));
  p.map.events.styledata();
  assert.equal(order(), `weather ${HOTSPOTS} ${FIRES}`);
  const n = p.map.moves;
  p.map.events.styledata();
  assert.equal(p.map.moves, n);
});

test('the page has every part the hotspots need, and the legend fades as the map does', () => {
  const html = read('site/index.html'), css = read('site/css/app.css');
  for (const id of ['on', 'status', 'legend', 'credit']) assert.ok(html.includes(`id="hotspots-${id}"`), id);
  for (const v of ['.65', '.35']) assert.ok(css.includes(`opacity: ${v};`) && JSON.stringify(layerOf('dark').paint).includes(`0${v}`), v);
});

test('hotspots are yellow squares with an edge, in a picture for each map; another map changes the picture, not the visibility', async () => {
  const { width, height, data } = square('dark'), at = (x, y) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];
  assert.equal(data.length, width * height * 4);
  assert.deepEqual([at(0, 0), at(width - 1, height - 1), at(14, 14)], [[7, 9, 10, 255], [7, 9, 10, 255], [255, 210, 63, 255]]);
  assert.notDeepEqual(square('light').data, data);
  let scheme = 'dark';
  const p = page([parse([spot(2)])], { scheme: () => scheme });
  await p.start();
  const layer = p.map.getLayer(HOTSPOTS);
  assert.ok(p.map.hasImage(layer.layout['icon-image']));
  scheme = 'light';
  p.view.restyle();
  assert.equal(layer.layout['icon-image'], 'hotspots-light');
  assert.ok(p.map.hasImage('hotspots-light'));
  assert.equal(layer.layout.visibility, 'visible');
  p.view.setActive(false);
});
