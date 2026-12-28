// A perimeter and its probable occurrence: distance, choice, how long it is shown, its colour and its words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { distanceKm, matchOccurrence, shownPerimeters, NEAR_KM } from '../site/js/fire-match.js';
import { describePerimeter, parsePerimeters, toShapes } from '../site/js/perimeters.js';
import { createPerimeters, layersOf } from '../site/js/perimeters-view.js';
import { makeT } from '../site/js/i18n.js';
import { parseConcelhos } from '../site/js/pir.js';
import { perimeterFile, readTables } from '../tools/hotspots/hotspots.mjs';

const HOUR = 3600_000, DAY = 24 * HOUR, NOW = Date.parse('2026-08-10T12:00:00Z'), BBOX = [-9.6, 36.9, -6.1, 42.2];
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const texts = (l) => makeT(JSON.parse(read(`site/locales/${l}.json`)));
const SQUARE = [[[[-8, 40], [-7.9, 40], [-7.9, 40.1], [-8, 40.1], [-8, 40]]]];
const fire = (hours, more = {}) => ({ id: 0, first: NOW - (hours + 20) * HOUR, last: NOW - hours * HOUR, hotspots: 9, areaHa: 100, outline: SQUARE, front: null, ...more });
const occurrence = (more = {}) => ({ id: '1', kind: 'fire', code: 3103, nature: 'Mato', state: 'ongoing', stateText: 'Em Curso', place: { town: 'Almeirim', parish: '', locality: '' }, start: NOW - 12 * DAY, lon: -7.95, lat: 40.05, ...more });
const show = (f, fires = [], state = 'whole') => shownPerimeters({ fires: [f] }, NOW, { fires, state });

test('distance: 0 inside, a gap included; else to the nearest part of the edge', () => {
  assert.equal(distanceKm(SQUARE, -7.95, 40.05), 0);
  const hole = [[...SQUARE[0], [[-7.97, 40.03], [-7.93, 40.03], [-7.93, 40.07], [-7.97, 40.03]]]];
  assert.equal(distanceKm(hole, -7.94, 40.04), 0);
  assert.ok(Math.abs(distanceKm(SQUARE, -7.95, 39.99) - 1.112) < 0.01, 'south of the middle of an edge, not of a corner');
  assert.ok(Math.abs(distanceKm(SQUARE, -8.01, 40.05) - 0.851) < 0.01, 'a degree of longitude is shorter');
});

test('match by place and time; a wildfire before a nearer burn', () => {
  const f = fire(2);
  assert.equal(matchOccurrence(f, [occurrence()])?.id, '1');
  const away = 40 - (NEAR_KM + 0.1) / 111.2;
  assert.equal(matchOccurrence(f, [occurrence({ lat: away })]), null);
  assert.equal(matchOccurrence(f, [occurrence({ lon: null, lat: null })]), null);
  assert.equal(matchOccurrence(f, [occurrence({ start: f.last + 11 * HOUR })])?.id, '1', 'seen from space before it was reported');
  assert.equal(matchOccurrence(f, [occurrence({ start: f.last + 13 * HOUR })]), null, 'a later fire at the same place');
  assert.equal(matchOccurrence(f, [occurrence({ start: null })])?.id, '1');
  assert.equal(matchOccurrence(f, [occurrence({ id: 'b', kind: 'burn' }), occurrence({ id: 'w', lat: 39.99 })]).id, 'w');
});

test('an open occurrence keeps its perimeter after 5 days without a hotspot; when it closes, the perimeter goes', () => {
  for (const hours of [30, 6 * 24, 25 * 24]) {
    const [kept] = show(fire(hours, { first: NOW - 29 * DAY }), [occurrence({ start: NOW - 29 * DAY })]);
    assert.equal(kept.look, 'old', `${hours} h`);
    assert.deepEqual(show(fire(hours)), [], `${hours} h, closed`);
  }
});

test('without an occurrence: shown for 24 hours, never called a burn', () => {
  const [f] = show(fire(23));
  assert.deepEqual([f.look, f.match], ['unconfirmed', null]);
  assert.equal(show(fire(23), [], 'unsure')[0].look, 'unconfirmed');
  assert.deepEqual(show(fire(25)), []);
});

test('the list failed, is old or incomplete: nothing is hidden before 5 days, and the matched ones stay', () => {
  assert.equal(show(fire(4 * 24), [], 'unsure').length, 1);
  assert.equal(show(fire(6 * 24), [], 'unsure').length, 0);
  assert.equal(show(fire(6 * 24), [occurrence()], 'unsure').length, 1);
  assert.equal(shownPerimeters({ fires: [fire(4 * 24)] }, NOW).length, 1);
  assert.equal(show(fire(4 * 24), [], 'waiting').length, 0, 'no old outline flashes while the list is loading');
});

test('colours: burn, wildfire, and grey after 24 hours', () => {
  assert.equal(show(fire(2), [occurrence({ kind: 'burn', code: 3111 })])[0].look, 'burn');
  assert.equal(show(fire(30), [occurrence({ kind: 'burn', code: 3111 })])[0].look, 'old');
  for (const kind of ['fire', 'other', 'mopup']) assert.equal(show(fire(2), [occurrence({ kind })])[0].look, 'active', kind);
  assert.equal(toShapes(show(fire(2)), NOW).features[0].properties.look, 'unconfirmed');
  const used = JSON.stringify(layersOf('dark')[0].paint['fill-color']);
  assert.equal(new Set(used.match(/#[0-9a-f]{6}/g)).size, 3);
  // Every line is drawn once: solid with an occurrence, dashed without.
  const lines = layersOf('dark').filter((l) => JSON.stringify(l.filter).includes('unconfirmed'));
  assert.deepEqual(lines.map((l) => [l.id, 'line-dasharray' in l.paint, l.filter[2][0]]),
    [['perimeters-line', false, '!'], ['perimeters-line-dashed', true, '=='], ['perimeters-front', false, '!'], ['perimeters-front-dashed', true, '==']]);
});

test('the box names the probable occurrence, or says only what is known', () => {
  const say = (l, list) => describePerimeter(list[0], { t: texts(l), locale: 'en-GB', now: NOW }).find((r) => r.label === 'anepc')?.value;
  assert.equal(say('en', show(fire(2), [occurrence()])), 'WILDFIRE, ALMEIRIM');
  assert.equal(say('pt', show(fire(2), [occurrence()])), 'INCÊNDIO RURAL, ALMEIRIM');
  assert.equal(say('en', show(fire(2), [occurrence({ kind: 'burn', code: 3111 })])), 'BURNING OF PILES, ALMEIRIM');
  assert.equal(say('en', show(fire(2))), 'NONE OPEN NEARBY');
  assert.equal(say('en', show(fire(2), [], 'unsure')), 'LIST NOT AVAILABLE');
  assert.equal(say('en', show(fire(2), [], 'waiting')), undefined);
});

const raw = (f) => ({ first: f.first / 1000, last: f.last / 1000, hotspots: 9, areaHa: 100, outline: SQUARE, front: null });
const file = (more) => ({ format: 'argus-perimeters', version: 1, made: new Date(NOW).toISOString(), satellites: [{ id: 'N20', ok: true }], leftOut: { small: 0, tooLarge: 0, steady: 0 }, fires: [], ...more });

test('older fires of the file: read when there, refused when bad', () => {
  assert.deepEqual(parsePerimeters(file(), BBOX).fires, []);
  const p = parsePerimeters(file({ fires: [raw(fire(2))], older: [raw(fire(20 * 24))] }), BBOX);
  assert.deepEqual(p.fires.map((f) => f.id), [0, 1]);
  for (const bad of [{ older: {} }, { older: [null] }, { older: [raw(fire(32 * 24))] }, { fires: [raw(fire(20 * 24))] }]) assert.throws(() => parsePerimeters(file(bad), BBOX), RangeError);
});

test('the job sends a fire that ended apart from the active ones', () => {
  const rows = ['2026-08-10', '2026-07-30'].flatMap((day, k) => Array.from({ length: 6 }, (_, i) => `${40.2 + k * 0.3 + (i % 3) * 0.004},${-8 + Math.floor(i / 3) * 0.005},${day},1130,n,5`));
  const got = readTables({ tables: [{ id: 'N20', texts: [['latitude,longitude,acq_date,acq_time,confidence,frp', ...rows].join('\n')] }], now: NOW });
  const made = JSON.parse(JSON.stringify(perimeterFile({ read: got, sites: [], concelhos: parseConcelhos(JSON.parse(read('regions/portugal/concelhos.geojson'))), now: NOW })));
  assert.deepEqual([made.fires.length, made.older.length, made.older[0].front], [1, 1, null]);
  assert.equal(parsePerimeters(made, BBOX).fires.length, 2);
});

test('a new list of occurrences draws the perimeters again and closes the box of one that went', async () => {
  const part = () => ({ addEventListener() {}, append() {}, setAttribute() {}, style: { setProperty() {} }, classList: { toggle() {} }, textContent: '' });
  const layers = new Map(), sources = {};
  let list = { fires: [occurrence()], state: 'whole' }, popup = null;
  const map = { on() {}, getSource: (id) => sources[id], addSource(id, x) { sources[id] = { ...x, setData(d) { this.data = d; } }; }, getLayer: (id) => layers.get(id), addLayer: (l) => layers.set(l.id, l), setLayoutProperty() {}, queryRenderedFeatures: () => [{ properties: { id: 0 } }] };
  class Popup { setLngLat() { return this; } setDOMContent() { return this; } addTo() { popup = this; return this; } getElement() { return part(); } remove() { popup = null; } }
  const dom = { on: part(), status: part(), credit: part() };
  const view = createPerimeters({ map, ml: { Popup }, dom, t: () => texts('en'), lang: () => 'en', scheme: () => 'dark', bbox: BBOX, occurrences: () => list, clock: () => NOW,
    source: async () => parsePerimeters(file({ older: [raw(fire(7 * 24))] }), BBOX), doc: { hidden: false, createElement: part, addEventListener() {} } });
  view.styled();
  view.setActive(true);
  await new Promise((r) => { setTimeout(r, 15); });
  assert.equal(sources.perimeters.data.features.length, 1);
  assert.equal(view.open({ point: { x: 1, y: 1 }, lngLat: { lng: -7.95, lat: 40.05 } }), true);
  view.refresh();
  assert.ok(popup, 'still open while the occurrence is');
  list = { fires: [], state: 'whole' };
  view.refresh();
  assert.equal(sources.perimeters.data.features.length, 0);
  assert.equal(popup, null);
  view.setActive(false);
});
