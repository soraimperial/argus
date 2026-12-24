// What the page says of a building: known uses, uses that are only those of the area, bad values from the tiles, texts in both languages, and the box on a made-up map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WORDS, choose, describe, shortName } from '../site/js/buildings.js';
import { createBuildingBox } from '../site/js/building-box.js';
import { makeT } from '../site/js/i18n.js';

const dict = (l) => JSON.parse(readFileSync(new URL(`../site/locales/${l}.json`, import.meta.url), 'utf8'));
const en = makeT(dict('en'), dict('en'));
const say = (p) => describe(p, { t: en, format: String });
const text = (p) => say(p).map((l) => `<${l.label}>: ${l.value}`);

test('a building with a name, a use and guests', () => {
  assert.deepEqual(text({ src: 'osm', use: 'lodging', name: ' Hotel da Serra ', capacity: 40, floors: 3, height: 9.5 }),
    ['<name>: HOTEL DA SERRA', '<type>: TOURIST LODGING', '<guests>: 40', '<height>: 9.5 m', '<floors>: 3', '<src>: OSM']);
});

test('the kind of area is never given as what the building is', () => {
  assert.deepEqual(text({ src: 'lidar', use: 'health' }), ['<type>: UNKNOWN', '<area>: HEALTH', '<src>: LIDAR DGT']);
  const [type] = say({ src: 'microsoft', use: 'industry' });
  assert.equal(type.value, 'INDUSTRY ?');
  assert.match(type.hint, /area around/);
  assert.deepEqual(text({ src: 'osm', use: 'industry', name: 'Oficina' })[1], '<type>: INDUSTRY');
  assert.deepEqual(say({ use: 'school' }), [{ label: 'type', value: 'SCHOOL' }]);
});

test('nothing known, doubts and parts are said', () => {
  assert.deepEqual(text({ src: 'osm' }), ['<type>: UNKNOWN', '<src>: OSM']);
  assert.match(say({ src: 'osm' })[0].hint, /^No source/);
  assert.deepEqual(text({ src: 'lidar', doubt: 'cemetery', part: 1 }).slice(2), ['<note>: MAYBE NOT A BUILDING: ON CEMETERY', '<note>: FRAGMENT']);
});

test('bad values from the tiles are left out', () => {
  for (const p of [null, undefined, 'x', {}, { use: '__proto__', src: 5, name: {}, capacity: '9', height: -1, floors: NaN, doubt: 'lava' }]) assert.deepEqual(text(p), ['<type>: UNKNOWN']);
  assert.equal(say({ name: 'a'.repeat(5000) })[0].value.length, 140);
  assert.deepEqual(text({ use: 'school', height: 0.0002 }), ['<type>: SCHOOL']);
});

test('school names use their usual short forms, and the whole name is the hint', () => {
  for (const [name, short] of [
    ['Escola Básica do Alto da Peça', 'EB do Alto da Peça'], ['Escola Secundária de Peniche', 'ES de Peniche'],
    ['Escola Básica do 2º e 3º Ciclo de Pataias', 'EB2,3 de Pataias'], ['Escola Básica dos 2º e 3º Ciclos da Abelheira', 'EB2,3 da Abelheira'],
    ['Escola Básica do 1º, 2º e 3º Ciclo de Peniche', 'EB1,2,3 de Peniche'], ['Escola do Ensino Básico do 1° Ciclo de Aldão', 'EB1 de Aldão'],
    ['Escola Básica do 1º Ciclo com Jardim de Infância de Real', 'EB1/JI de Real'], ['Escola Básica do 2º e 3º Ciclo e Secundária de Caminha', 'EB2,3/S de Caminha'],
    ['Escola Básica e Secundária do Alto dos Moinhos', 'EBS do Alto dos Moinhos'], ['Escola Básica e Jardim de Infância da Prageira', 'EB/JI da Prageira'],
    ['Escola Secundária com 3º Ciclo do Ensino Básico Cristina Torres', 'ES/3 Cristina Torres'], ['Escola Básica n.º 1 de Ferrel', 'EB n.º 1 de Ferrel'],
    ['Escola EB1 de Manique', 'EB1 de Manique'], ['Escola Basica E Jardim De Infancia De Vila Nova', 'EB/JI De Vila Nova'], ['Jardim de Infância da Prageira', 'JI da Prageira'],
  ]) assert.equal(shortName(name), short);
  for (const name of ['Escola Básica', 'Antiga Escola Básica de Ferrel', 'Escola Profissional de Peniche', 'Escola Primária', 'Jardim Infantil do Sol', 'Hotel Escola Básica', 'Escola Básicas']) assert.equal(shortName(name), name);
  const [line] = say({ use: 'school', name: 'Escola Básica do Alto da Peça' });
  assert.deepEqual(line, { label: 'name', value: 'EB DO ALTO DA PEÇA', hint: 'Escola Básica do Alto da Peça' });
});

test('of several shapes, the one that says something', () => {
  const [a, b] = [{ properties: { src: 'lidar' } }, { properties: { use: 'school' } }];
  assert.equal(choose([a, b]), b);
  assert.equal(choose([a]), a);
  assert.equal(choose([]), null);
});

test('every word has its text in both languages', () => {
  for (const l of ['en', 'pt']) {
    const { building } = dict(l);
    for (const [group, words] of Object.entries(WORDS)) {
      assert.deepEqual(Object.keys(building[group]).sort(), words.map((w) => w.replaceAll(' ', '_')).sort(), `${l} ${group}`);
      for (const text of Object.values(building[group])) assert.ok(typeof text === 'string' && text);
    }
  }
});

// A page and a map that only remember what was done to them.
class Node_ {
  constructor(tag) { Object.assign(this, { tag, children: [], heard: {} }); }
  append(...c) { this.children.push(...c); }
  setAttribute() {}
  addEventListener(name, f) { this.heard[name] = f; }
  all() { return [this, ...this.children.flatMap((c) => c.all())]; }
}
function stage({ found = [], zoom = 15, layers = ['base-building'] } = {}) {
  const seen = { popups: 0, data: null, asked: 0 }, sources = {};
  const map = {
    getZoom: () => zoom, getLayer: (id) => layers.includes(id), queryRenderedFeatures: () => { seen.asked += 1; return found; },
    getSource: (id) => sources[id], addSource: (id, s) => { seen.data = s.data; sources[id] = { setData: (d) => { seen.data = d; } }; }, addLayer() {}, setPaintProperty() {},
  };
  class Popup {
    setLngLat() { return this; }
    setDOMContent(c) { seen.content = c; return this; }
    addTo() { seen.popups += 1; return this; }
    getElement() { return { style: { setProperty: (name, value) => { seen[name] = value; } } }; }
    remove() { seen.popups -= 1; }
  }
  const box = createBuildingBox({ map, ml: { Popup }, t: () => en, lang: () => 'en', colour: () => '#fff', doc: { createElement: (tag) => new Node_(tag) } });
  return { box, seen };
}
const at = { point: { x: 5, y: 5 }, lngLat: { lng: -8, lat: 40 } };
const school = { properties: { use: 'school', src: 'osm' }, geometry: { type: 'Point', coordinates: [-8, 40] } };

test('the box opens on a building, one at a time, and its outline goes away with it', () => {
  const { box, seen } = stage({ found: [school] });
  assert.equal(box.open(at), true);
  assert.equal(box.open(at), true);
  assert.equal(seen.popups, 1);
  assert.equal(seen.data.geometry, school.geometry);
  assert.equal(seen['--pick'], '#fff');
  assert.ok(seen.content.all().some((n) => n.textContent === '40.00000 -8.00000'));
  assert.equal(box.over(at.point), true);
  assert.equal(box.close(), true);
  assert.deepEqual([seen.popups, seen.data.features, box.close()], [0, [], false]);
});

test('no box without a building, far away, or with no building drawn', () => {
  for (const setup of [{}, { found: [school], zoom: 12.9 }, { found: [school], layers: [] }]) {
    const { box, seen } = stage(setup);
    assert.equal(box.open(at), false);
    assert.equal(seen.popups, 0);
  }
});

test('the box is closed with its button', () => {
  const { box, seen } = stage({ found: [school] });
  box.open(at);
  seen.content.all().find((n) => n.textContent === '[x]').heard.click();
  assert.equal(seen.popups, 0);
});
