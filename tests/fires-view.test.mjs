// The real fires on a stand-in for the page and the map: list, marks, box, failures, and no requests outside Vigil.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FIRES, createFires, paintOf } from '../site/js/fires-view.js';
import { parseList } from '../site/js/occurrences.js';
import { makeT } from '../site/js/i18n.js';

const BBOX = [-9.6, 36.9, -6.1, 42.2];
const read = (path) => readFileSync(new URL(`../site/${path}`, import.meta.url), 'utf8');
const en = makeT(JSON.parse(read('locales/en.json')));

class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.on = {}; this.hidden = false; this.textContent = ''; this.classes = new Set();
    this.classList = { toggle: (c, on) => (on ? this.classes.add(c) : this.classes.delete(c)) }; this.style = { setProperty: (k, v) => { this.style[k] = v; } }; }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.children = c; }
  setAttribute() {}
  addEventListener(k, f) { this.on[k] = f; }
  focus() { this.focused = true; }
  get words() { return [this.textContent, ...this.children.map((c) => c.words)].join(' '); }
}
class Popup {
  setLngLat(p) { this.at = p; return this; }
  setDOMContent(c) { this.content = c; return this; }
  addTo(map) { this.map = map; map.popups.add(this); this.node = new Node('div'); return this; }
  getElement() { return this.node; }
  remove() { this.map.popups.delete(this); }
}
class FakeMap {
  sources = {}; layers = []; popups = new Set(); events = {}; under = [];
  on(k, f) { this.events[k] = f; }
  getSource(id) { return this.sources[id]; }
  addSource(id, x) { this.sources[id] = { ...x, setData(d) { this.data = d; } }; }
  getLayer(id) { return this.layers.find((l) => l.id === id); }
  addLayer(l) { this.layers.push(l); }
  getLayersOrder() { return this.layers.map((l) => l.id); }
  moveLayer(id) { const l = this.getLayer(id); this.layers = [...this.layers.filter((x) => x !== l), l]; }
  setLayoutProperty(id, k, v) { this.getLayer(id).layout[k] = v; }
  setPaintProperty(id, k, v) { this.getLayer(id).paint[k] = v; }
  queryRenderedFeatures() { return this.under.map((id) => ({ properties: { id } })); }
  getZoom() { return 7; }
  flyTo(to) { this.flown = to; }
}
const record = (more = {}) => ({ Numero: 'a', EstadoOcorrencia: 'Em Curso', CodNatureza: 3103, Natureza: '3103 - Mato', Concelho: 'Arganil', Freguesia: 'Piódão', Operacionais: 40, Latitude: 40.2, Longitude: -7.8, ...more });
const listOf = (...rows) => parseList({ features: rows.map((attributes) => ({ attributes })) }, { features: [{ attributes: { updated: Date.now() - 60000 } }] }, BBOX);
const settle = () => new Promise((r) => { setTimeout(r, 15); });

function page(answers) {
  const dom = Object.fromEntries(['status', 'list', 'quiet', 'quietTitle', 'quietList', 'credit'].map((k) => [k, new Node(k)]));
  const doc = { hidden: false, on: {}, createElement: (tag) => new Node(tag), addEventListener(k, f) { this.on[k] = f; } };
  const map = new FakeMap(), asked = { n: 0 }, time = { now: Date.now() };
  const source = async () => { const a = answers[Math.min(asked.n++, answers.length - 1)]; if (a instanceof Error) throw a; return a; };
  const fires = createFires({ map, ml: { Popup }, dom, t: () => en, lang: () => 'en', scheme: () => 'dark', bbox: BBOX, onShow: () => { asked.shown = (asked.shown ?? 0) + 1; }, source, clock: () => time.now, doc });
  /** As if the two minutes had passed. */
  const later = async () => { time.now += 120000; fires.setActive(true); await settle(); };
  return { dom, doc, map, asked, fires, later, stop: () => fires.setActive(false) };
}

test('a fire: mark, row, box; the box follows the new list and goes with the fire', async () => {
  const p = page([listOf(record(), record({ Numero: 'b', CodNatureza: 3111, Natureza: '3111 - Queima' })), listOf(record({ Operacionais: 90 })), listOf()]);
  p.fires.styled();
  p.fires.setActive(true);
  await settle();
  assert.equal(p.map.getSource(FIRES).data.features.length, 2);
  assert.equal(p.map.getLayer(FIRES).layout.visibility, 'visible');
  assert.match(p.dom.status.textContent, /^1 wildfire/);
  assert.equal(p.dom.list.children.length, 1);
  assert.equal(p.dom.quiet.hidden, false);
  assert.match(p.dom.list.words, /Arganil, Piódão.*Shrubland · Ongoing · 40 people/);
  assert.match(p.dom.credit.textContent, /ANEPC/);
  assert.equal(p.fires.open({ point: { x: 1, y: 1 } }), false);
  p.map.under = ['a'];
  assert.ok(p.fires.over({ x: 1, y: 1 }) && p.fires.open({ point: { x: 1, y: 1 } }));
  assert.match([...p.map.popups][0].content.words, /<people>: +40/);
  await p.later();
  assert.equal(p.map.popups.size, 1);
  assert.match([...p.map.popups][0].content.words, /<people>: +90/);
  await p.later();
  assert.equal(p.map.popups.size, 0);
  assert.equal(p.dom.status.textContent, 'No active wildfires in mainland Portugal.');
  p.stop();
});

test('a row of the list takes the map to the fire and opens its box; without a position it cannot be pressed', async () => {
  const p = page([listOf(record(), record({ Numero: 'c', Latitude: 0 }))]);
  p.fires.styled();
  p.fires.setActive(true);
  await settle();
  const [a, c] = p.dom.list.children.map((li) => li.children[0]);
  a.on.click();
  assert.deepEqual(p.map.flown, { center: [-7.8, 40.2], zoom: 11 });
  assert.equal(p.map.popups.size, 1);
  assert.equal(c.disabled, true);
  assert.equal(p.asked.shown, 1, 'the other box is told to close');
  p.stop();
  assert.equal(p.map.popups.size, 0);
  assert.equal(p.map.getLayer(FIRES).layout.visibility, 'none');
  assert.equal(p.fires.open({ point: { x: 1, y: 1 } }), false, 'no fires outside Vigil');
});

test('a list that did not load never says that there are no fires; an earlier list stays', async () => {
  const p = page([new Error('down'), listOf(record()), new Error('down')]);
  p.fires.render();
  assert.match(p.dom.status.textContent, /^Loading/);
  p.fires.styled();
  p.fires.setActive(true);
  await settle();
  assert.match(p.dom.status.textContent, /did not load/);
  assert.doesNotMatch(p.dom.status.textContent, /No active/);
  await p.later();
  assert.match(p.dom.status.textContent, /^1 wildfire/);
  await p.later();
  assert.match(p.dom.status.textContent, /last update failed.*1 wildfire/);
  assert.equal(p.map.getSource(FIRES).data.features.length, 1);
  p.stop();
});

test('an empty list with unread records, or an old one, does not say that there are no fires', async () => {
  const old = { ...listOf(), updated: Date.now() - 7200000 };
  for (const [list, says] of [[{ ...listOf(), unread: 2 }, /could not be read: 2/], [{ ...listOf(), partial: true }, /not complete/], [old, /stopped being updated/]]) {
    const p = page([list]);
    p.fires.setActive(true);
    await settle();
    assert.match(p.dom.status.textContent, says);
    assert.doesNotMatch(p.dom.status.textContent, /No active/);
    p.stop();
  }
});

test('nothing is asked for in another tab, in a hidden page, or again before two minutes', async () => {
  const p = page([listOf()]);
  p.fires.setActive(false);
  await settle();
  assert.equal(p.asked.n, 0);
  p.doc.hidden = true;
  p.fires.setActive(true);
  await settle();
  assert.equal(p.asked.n, 0);
  p.doc.hidden = false;
  p.doc.on.visibilitychange();
  await settle();
  p.fires.setActive(true);
  await settle();
  assert.equal(p.asked.n, 1);
  p.stop();
});

test('fires stay on top of layers added later, once', () => {
  const p = page([listOf()]);
  p.fires.styled();
  p.map.addLayer({ id: 'weather' });
  p.map.events.styledata();
  assert.deepEqual(p.map.getLayersOrder(), ['weather', FIRES]);
  p.map.moveLayer = () => assert.fail('already on top');
  p.map.events.styledata();
});

test('colours for both maps, and the page has every part the list needs', () => {
  assert.notDeepEqual(paintOf('dark'), paintOf('light'));
  assert.deepEqual(paintOf('nope'), paintOf('dark'));
  const html = read('index.html');
  for (const id of ['status', 'list', 'quiet', 'quiet-title', 'quiet-list', 'credit']) assert.ok(html.includes(`id="fires-${id}"`), id);
});

test('a rural fire of an unknown kind is in the open list, and the page does not say that there are none', async () => {
  const p = page([listOf(record({ Natureza: '3103 - Incêndio em mato' }), record({ Numero: 'b', CodNatureza: 3104, Natureza: '' }))]);
  p.fires.setActive(true);
  await settle();
  assert.equal(p.dom.status.textContent, 'Unclassified rural fires: 2.');
  assert.equal(p.dom.list.children.length, 2);
  assert.match(p.dom.list.words, /Unclassified: Incêndio em mato/);
  assert.equal(p.dom.quiet.hidden, true);
  assert.equal(p.fires.trouble(), false);
  p.stop();
});

test('trouble: a list that failed, stopped, has a wrong clock or is not whole', async () => {
  const at = (ms) => ({ ...listOf(), updated: Date.now() + ms });
  for (const [answer, bad] of [[at(0), false], [at(-7200000), true], [at(7200000), true], [new Error('down'), true], [{ ...at(0), unread: 1 }, true], [{ ...at(0), partial: true }, true]]) {
    const p = page([answer]);
    assert.equal(p.fires.trouble(), false, 'loading is not trouble');
    p.fires.setActive(true);
    await settle();
    assert.equal(p.fires.trouble(), bad);
    if (bad) assert.doesNotMatch(p.dom.status.textContent, /No active/);
    p.stop();
  }
});
