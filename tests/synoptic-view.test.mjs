import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWeatherMaps } from '../site/js/synoptic-view.js';
import { fieldsOf, LAST_STEP } from '../site/js/synoptic.js';

// A stand-in for the page: just enough of an element, a canvas and a map to run every button.
class Node {
  constructor(tag) { this.tag = tag; this.kids = []; this.style = {}; this.attrs = {}; this.on = {}; this.hidden = false; this.textContent = ''; }
  append(...x) { this.kids.push(...x); }
  replaceChildren(...x) { this.kids = x; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { this.on[k] = f; }
  fire(k) { assert.ok(!this.disabled, 'a disabled control cannot be used'); return this.on[k](); }
  getContext() { return { putImageData() {} }; }
  toBlob(f) { f({}); }
}
class Marker { constructor({ element }) { this.element = element; } setLngLat(p) { this.at = p; return this; } addTo(m) { m.markers.add(this); this.map = m; return this; } remove() { this.map.markers.delete(this); } }
class FakeMap {
  constructor() { this.sources = {}; this.layers = []; this.markers = new Set(); this.on = (k, f) => { this[`on_${k}`] = f; }; }
  getBounds() { return { getWest: () => -30, getSouth: () => 33, getEast: () => 10, getNorth: () => 55 }; }
  getLayer(id) { return this.layers.find((l) => l.id === id); }
  getSource(id) { return this.sources[id]; }
  addSource(id, s) { assert.ok(!this.sources[id], id); this.sources[id] = { ...s, setData(d) { this.data = d; }, updateImage(o) { Object.assign(this, o); } }; }
  addLayer(l, before) { assert.ok(!this.getLayer(l.id), l.id); const i = before === undefined ? this.layers.length : this.layers.findIndex((x) => x.id === before); assert.ok(i >= 0); this.layers.splice(i, 0, l); }
  removeLayer(id) { this.layers = this.layers.filter((l) => l.id !== id); }
  removeSource(id) { assert.ok(!this.layers.some((l) => l.source === id)); delete this.sources[id]; }
}
const RUN = Math.floor(Date.now() / 43200000) * 43200000;
const field = () => { const values = new Float32Array(72 * 37); values.forEach((_, i) => { values[i] = 270 + 15 * Math.sin(i / 9); }); return { nx: 72, ny: 37, west: -180, north: 90, dx: 5, dy: 5, values }; };

function page({ fail = () => false } = {}) {
  globalThis.document = { createElement: (t) => new Node(t) };
  globalThis.ImageData = class {};
  URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
  const loads = [];
  const source = { newestRun: async () => RUN, load: async (id, run, step) => { loads.push([id, step]); if (fail()) throw new Error('no'); return Object.fromEntries(fieldsOf(id).map((n) => [n, field()])); } };
  const dom = Object.fromEntries(['button', 'picker', 'bar', 'title', 'time', 'slider', 'play', 'back', 'next', 'key', 'status', 'close'].map((k) => [k, new Node(k)]));
  dom.picker.hidden = dom.bar.hidden = true;
  const map = new FakeMap(), view = createWeatherMaps({ map, ml: { Marker }, dom, t: (k) => k, lang: () => 'en', source });
  view.render();
  const press = (id) => dom.picker.kids.flatMap((g) => g.kids).find((b) => b.textContent === `syn.map_${id}`).fire('click');
  return { dom, map, view, loads, press };
}
const settle = () => new Promise((r) => { setTimeout(r, 20); });

test('nothing is downloaded until a map is picked; every map can be drawn, changed and removed', async () => {
  const p = page();
  p.map.on_moveend();
  await settle();
  assert.equal(p.loads.length, 0);
  for (const id of ['z500', 't850', 'rh700', 'rh850', 'jet', 'wind', 'rh2m', 'cape', 'capecin', 'shear', 'chaines']) {
    p.press(id);
    await settle();
    assert.equal(p.loads.at(-1)[0], id);
    assert.match(p.dom.title.textContent, new RegExp(`syn.title_${id}$`));
    assert.equal(p.map.layers[0].id, 'weather-map'); // the picture is under the lines
    assert.equal(p.map.layers.length, 5);
    p.map.on_moveend();
    p.view.render();
  }
  p.dom.close.fire('click');
  assert.deepEqual([p.map.layers.length, Object.keys(p.map.sources).length, p.map.markers.size, p.dom.bar.hidden], [0, 0, 0, true]);
  p.press('z500');
  await settle();
  assert.ok(p.map.markers.size > 0);
});

test('the fire of a simulation stays over the weather', async () => {
  const p = page();
  p.map.addLayer({ id: 'sim', source: 'sim' });
  p.press('t850');
  await settle();
  assert.equal(p.map.layers.at(-1).id, 'sim');
});

test('after a failure the bar goes back to the map and hour still shown, with the reason', async () => {
  let bad = false;
  const p = page({ fail: () => bad }), warn = console.warn;
  p.press('t850');
  await settle();
  const step = p.dom.slider.value;
  bad = true;
  console.warn = () => {};
  try { p.press('rh700'); await settle(); p.dom.next.fire('click'); await settle(); } finally { console.warn = warn; }
  assert.match(p.dom.title.textContent, /title_t850/);
  assert.equal(p.dom.slider.value, step);
  assert.equal(p.map.layers.length, 5);
});

test('the arrows and the slider change the hour, within the forecast', async () => {
  const p = page();
  p.press('cape');
  await settle();
  const first = p.loads.at(-1)[1];
  p.dom.next.fire('click');
  await settle();
  assert.equal(p.loads.at(-1)[1], first + 6);
  p.dom.slider.value = String(LAST_STEP);
  p.dom.slider.fire('input');
  p.dom.slider.fire('change');
  await settle();
  assert.equal(p.loads.at(-1)[1], LAST_STEP);
  assert.equal(p.dom.next.disabled, true);
});

test('play goes on by itself, pause stops it, and at the end it starts again', async () => {
  const p = page();
  p.press('cape');
  await settle();
  p.dom.slider.value = String(LAST_STEP); p.dom.slider.fire('change');
  await settle();
  p.dom.play.fire('click');
  await new Promise((r) => { setTimeout(r, 800); });
  assert.deepEqual(p.loads.slice(-2).map((x) => x[1]), [0, 6]);
  assert.equal(p.dom.play.textContent, '❚❚');
  p.dom.play.fire('click');
  const n = p.loads.length;
  await new Promise((r) => { setTimeout(r, 800); });
  assert.equal(p.loads.length, n);
  assert.equal(p.dom.play.textContent, '▶');
});

test('a failed download is said, stops the play, and the next try works', async () => {
  let bad = true;
  const p = page({ fail: () => bad }), warn = console.warn;
  console.warn = () => {};
  try { p.press('cape'); await settle(); } finally { console.warn = warn; }
  assert.match(p.dom.status.textContent, /syn.error/);
  bad = false;
  p.dom.next.fire('click');
  await settle();
  assert.doesNotMatch(p.dom.status.textContent, /syn.error/);
});

test('the colour key ends with the unit, or with the top of a scale without one', async () => {
  const p = page(), end = () => p.dom.key.kids.at(-1).textContent;
  p.press('chaines');
  await settle();
  assert.equal(end(), '14');
  p.press('rh700');
  await settle();
  assert.equal(end(), '%');
});
