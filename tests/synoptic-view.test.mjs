import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWeatherMaps } from '../site/js/synoptic-view.js';
import { fieldsOf, LAST_STEP } from '../site/js/synoptic.js';

// A stand-in for the page: just enough of an element, a canvas and a map to run every button.
class Node {
  constructor(tag) { this.tag = tag; this.kids = []; this.style = {}; this.attrs = {}; this.on = {}; this.hidden = false; this.textContent = ''; }
  append(...x) { this.kids.push(...x); }
  replaceChildren(...x) { this.kids = x; }
  after(x) { this.kids.push(x); x.parent = this; }
  remove() { this.parent.kids = this.parent.kids.filter((k) => k !== this); }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { this.on[k] = f; }
  fire(k) { assert.ok(!this.disabled, 'a disabled control cannot be used'); return this.on[k](); }
  getContext() { return { putImageData() {} }; }
  toBlob(f) { f({}); }
}
class Marker { constructor({ element }) { this.element = element; } setLngLat(p) { this.at = p; return this; } addTo(m) { m.markers.add(this); this.map = m; return this; } remove() { this.map.markers.delete(this); } }
class FakeMap {
  constructor() { this.sources = {}; this.layers = []; this.markers = new Set(); this.on = (k, f) => { this[`on_${k}`] = f; }; }
  canvas = new Node('canvas');
  pitch = 0;
  getCanvas() { return this.canvas; }
  getTerrain() { return null; }
  getPitch() { return this.pitch; }
  project([x, y]) { return { x: x * 10, y: -y * 10 }; }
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

function page({ fail = () => false, radar } = {}) {
  globalThis.document = { createElement: (t) => new Node(t) };
  globalThis.ImageData = class {};
  URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
  const loads = [];
  const source = { newestRun: async () => RUN, load: async (id, run, step) => { loads.push([id, step]); if (fail()) throw new Error('no'); return Object.fromEntries(fieldsOf(id).map((n) => [n, field()])); } };
  const dom = Object.fromEntries(['button', 'picker', 'bar', 'title', 'time', 'slider', 'play', 'back', 'next', 'key', 'status', 'close'].map((k) => [k, new Node(k)]));
  dom.picker.hidden = dom.bar.hidden = true;
  const map = new FakeMap(), view = createWeatherMaps({ map, ml: { Marker }, dom, t: (k) => k, lang: () => 'en', source, radar });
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

const NEWEST = Math.floor(Date.now() / 300000) * 300000;
function radarOf(missing = () => false) {
  const asked = [], r = { time: NEWEST, asked, newest: async () => r.time, picture: async (t) => { asked.push(t); if (missing(t)) throw Object.assign(new Error('no'), { code: 'MISSING' }); return new Node(`img ${t}`); } };
  return r;
}

test('the radar opens on its newest picture, steps by 5 minutes and leaves nothing behind', async () => {
  const radar = radarOf(), p = page({ radar });
  p.press('radar');
  await settle();
  assert.deepEqual(radar.asked, [NEWEST]);
  assert.deepEqual([p.dom.slider.max, p.dom.slider.step, p.dom.slider.value, p.dom.next.disabled], ['180', '5', '180', true]);
  assert.equal(p.map.canvas.kids.length, 1);
  assert.match(p.map.canvas.kids[0].style.transform, /^matrix\(/);
  assert.match(p.map.sources.radar.attribution, /ipma\.pt/);
  assert.equal(p.dom.status.textContent, 'syn.radar_status');
  p.dom.back.fire('click');
  await settle();
  assert.equal(radar.asked.at(-1), NEWEST - 300000);
  assert.equal(p.map.canvas.kids.length, 1); // the old picture is gone
  p.press('radar');
  assert.deepEqual([p.map.canvas.kids.length, p.map.layers.length, Object.keys(p.map.sources).length, p.dom.bar.hidden], [0, 0, 0, true]);
});

test('the radar and a weather map take each other\'s place, each with its own times', async () => {
  const p = page({ radar: radarOf() });
  p.press('t850');
  await settle();
  p.press('radar');
  await settle();
  assert.deepEqual(p.map.layers.map((l) => l.id), ['radar']);
  p.press('t850');
  await settle();
  assert.equal(p.map.canvas.kids.length, 0);
  assert.equal(p.map.layers.length, 5);
  assert.deepEqual([p.dom.slider.max, p.dom.slider.step], [String(LAST_STEP), '6']);
  assert.ok(p.loads.at(-1)[1] <= 12); // back at the present hour
  p.press('t850');
});

test('a missing radar picture is said, not replaced by one of another time', async () => {
  const p = page({ radar: radarOf((t) => t !== NEWEST) });
  p.press('radar');
  await settle();
  p.dom.back.fire('click');
  await settle();
  assert.equal(p.dom.status.textContent, 'syn.radar_missing');
  assert.equal(p.map.canvas.kids.length, 0);
  p.dom.next.fire('click');
  await settle();
  assert.equal(p.map.canvas.kids.length, 1);
  p.press('radar');
});

test('a radar that cannot be reached leaves the weather map that was there', async () => {
  const warn = console.warn, p = page({ radar: { newest: async () => { throw Object.assign(new Error('no'), { code: 'MISSING' }); } } });
  p.press('t850');
  await settle();
  console.warn = () => {};
  try { p.press('radar'); await settle(); } finally { console.warn = warn; }
  assert.match(p.dom.status.textContent, /syn.radar_error/);
  assert.equal(p.dom.title.textContent, 'syn.title_t850');
  assert.equal(p.map.layers.length, 5);
  p.press('t850');
});

test('on a tilted map the radar is hidden and the bar says so', async () => {
  const p = page({ radar: radarOf() });
  p.press('radar');
  await settle();
  p.map.pitch = 60;
  p.map.on_move();
  assert.equal(p.map.canvas.kids[0].hidden, true);
  assert.equal(p.dom.status.textContent, 'syn.radar_flat');
  p.map.pitch = 0;
  p.map.on_move();
  assert.equal(p.map.canvas.kids[0].hidden, false);
  assert.equal(p.dom.status.textContent, 'syn.radar_status');
  p.press('radar');
});

test('another tab: the weather leaves the map and comes back with the same map and hour', async () => {
  const p = page();
  p.press('z500');
  await settle();
  p.dom.next.fire('click');
  await settle();
  const [last] = p.loads.slice(-1), layers = p.map.layers.length;
  assert.ok(layers > 0);
  p.view.setActive(false);
  assert.equal(p.map.layers.length, 0);
  assert.equal(p.map.markers.size, 0);
  assert.equal(p.dom.picker.hidden, true);
  p.map.on_moveend();
  p.view.render();
  await settle();
  assert.equal(p.map.layers.length, 0, 'moving the map or changing the language draws nothing');
  p.view.setActive(true);
  await settle();
  assert.equal(p.map.layers.length, layers);
  assert.deepEqual(p.loads.slice(-1)[0], last);
});

test('another tab while a map is loading or when none is chosen: nothing is drawn', async () => {
  const p = page();
  p.view.setActive(false);
  p.view.setActive(true);
  await settle();
  assert.equal(p.loads.length, 0);
  p.press('t850');
  p.view.setActive(false);
  await settle();
  assert.equal(p.map.layers.length, 0);
});
