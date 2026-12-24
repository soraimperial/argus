import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { ARGUS, BUILT, COLOURS, STREETS, argusLayers, basemaps, buildingTiles, cleanBasemap, isBase, overlays, schemeOf, shows, vectorOf, withTheme } from '../site/js/basemap.js';
import { loadRegion, toRasterSource } from '../site/js/layers.js';
import { checkLayer } from '../site/js/validate.js';

const file = (path) => JSON.parse(readFileSync(new URL(`../regions/${path}`, import.meta.url), 'utf8'));
const { layers, problems } = await loadRegion('portugal', { fetcher: async (url) => file(url.split('/regions/')[1]) });
const vector = file('world/layers.json').find((l) => l.kind === 'vector');

test('basemaps: the region offers the Argus maps, the streets and the photographs; the rest goes over them', () => {
  assert.deepEqual(problems, []);
  assert.deepEqual(basemaps(layers).map((b) => b.id), [...ARGUS, STREETS, 'nasa-hls-recent', 'dgt-ortos-2025']);
  assert.deepEqual(overlays(layers).map((l) => l.id), ['esa-worldcover-2021']);
  assert.equal(vectorOf(layers).id, 'openfreemap');
  assert.equal(toRasterSource(vector), null, 'vector tiles are never asked for as pictures');
  assert.equal(isBase({ id: 'x', params: { photo: true } }), true);
});

test('basemaps: without usable vector tiles the Argus maps are not offered', () => {
  for (const change of [{ status: 'candidate' }, { status: 'blocked' }, { access: { key: 'secret', via: 'action' } }]) {
    const list = layers.map((l) => (l.kind === 'vector' ? { ...l, ...change } : l));
    assert.equal(vectorOf(list), null);
    assert.equal(basemaps(list)[0].id, STREETS);
    assert.equal(cleanBasemap('argus-dark', list, 'dark'), STREETS);
  }
  assert.deepEqual(basemaps([]), []);
  assert.equal(cleanBasemap(null, [], 'dark'), null);
});

test('basemaps: a saved choice is kept only if it is offered; the theme moves the Argus map only', () => {
  assert.equal(cleanBasemap(STREETS, layers, 'dark'), STREETS);
  for (const bad of [null, undefined, 7, {}, 'nope', '__proto__', 'esa-worldcover-2021']) {
    assert.equal(cleanBasemap(bad, layers, 'dark'), 'argus-dark', String(bad));
    assert.equal(cleanBasemap(bad, layers, 'light'), 'argus-light', String(bad));
  }
  assert.equal(withTheme('argus-dark', 'light'), 'argus-light');
  assert.equal(withTheme(STREETS, 'light'), STREETS);
});

test('basemaps: names go over the Argus map and photographs, not over the streets', () => {
  assert.deepEqual(shows('argus-dark', true), { base: true, names: true });
  assert.deepEqual(shows('dgt-ortos-2025', true), { base: false, names: true });
  assert.deepEqual(shows(STREETS, true), { base: false, names: false });
  assert.deepEqual(shows('argus-light', false), { base: true, names: false });
  assert.equal(schemeOf('argus-light'), 'light');
  assert.equal(schemeOf('dgt-ortos-2025'), 'dark');
});

test('Argus map: MapLibre accepts it in both schemes, and both have the same layers and properties', () => {
  const styles = Object.keys(COLOURS).map((scheme) => {
    const { background, base, buildings, names } = argusLayers('v', scheme);
    const list = [{ id: 'background', type: 'background', paint: { 'background-color': background } }, ...base, buildings, ...names];
    const errors = validateStyleMin({ version: 8, glyphs: vector.params.glyphs, sources: { v: { type: 'vector', url: vector.url }, [BUILT]: buildingTiles('http://localhost:8000/site/') }, layers: list });
    assert.deepEqual(errors.map((e) => e.message), [], scheme);
    return list;
  });
  // Changing scheme only sets the paint: anything else that differed would stay as it was.
  const shape = (list) => list.map(({ paint, ...rest }) => ({ ...rest, paint: Object.keys(paint) }));
  assert.deepEqual(shape(styles[0]), shape(styles[1]));
  assert.deepEqual(Object.keys(COLOURS.dark), Object.keys(COLOURS.light));
});

test('buildings: read from this computer on a local page, else from the published files', () => {
  assert.equal(buildingTiles('http://localhost:8000/site/index.html').tiles[0], 'http://localhost:8000/sources/buildings/portugal/tiles/{z}/{x}/{y}.pbf');
  assert.equal(buildingTiles('http://127.0.0.1:8000/site/').tiles[0], 'http://127.0.0.1:8000/sources/buildings/portugal/tiles/{z}/{x}/{y}.pbf');
  assert.match(buildingTiles('https://localhost.example.org/site/').tiles[0], /^https:\/\/soraimperial\.github\.io\/wildfire-exposed-assets\/tiles\//);
  const { base, buildings } = argusLayers('v', 'dark');
  assert.deepEqual([...base, buildings].filter((l) => l.source === BUILT).map((l) => l.id), ['base-building', 'buildings-3d']);
});

test('Argus map: names can be read on its ground', () => {
  const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const [scheme, c] of Object.entries(COLOURS)) {
    for (const text of ['place', 'small', 'road', 'peak', 'wet']) {
      for (const ground of ['land', 'wood', 'town']) assert.ok(contrast(c[text], c[ground]) >= 4.5, `${scheme} ${text} on ${ground}`);
    }
  }
});

test('vector layers: refused without a safe address for their letters', () => {
  assert.deepEqual(checkLayer(vector), []);
  for (const params of [undefined, {}, { glyphs: 'http://x.test/{fontstack}/{range}.pbf' }, { glyphs: 5 }]) {
    assert.ok(checkLayer({ ...vector, params }).some((p) => p.includes('glyphs')));
  }
});

test('Argus map: colours change at once, or the 3D view would keep the old ones until it is moved', () => {
  const app = readFileSync(new URL('../site/js/app.js', import.meta.url), 'utf8');
  assert.match(app, /const style = \{ version: 8, transition: \{ duration: 0, delay: 0 \}/);
});

test('pictures stop where their service has no finer ones, and a bad limit is refused', () => {
  const source = (id) => toRasterSource(layers.find((l) => l.id === id));
  assert.equal(source(STREETS).maxzoom, 19);
  assert.equal(source('dgt-ortos-2025').maxzoom, 20);
  assert.equal('maxzoom' in toRasterSource({ kind: 'xyz', url: 'https://x.test/{z}/{x}/{y}.png', licence: { attribution: 'a' } }), false);
  const streets = layers.find((l) => l.id === STREETS);
  for (const maxzoom of [-1, 23, 1.5, '19', null]) assert.ok(checkLayer({ ...streets, params: { maxzoom } }).length, String(maxzoom));
});
