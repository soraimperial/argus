// Page helpers: weather parsing, translations, grid placement, colours, layers, network guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseForecast, forecastUrl, currentHourIndex } from '../site/js/weather.js';
import { makeT, compass } from '../site/js/i18n.js';
import { gridAround } from '../site/js/geo.js';
import { arrivalPixels, probabilityPixels, rampColour } from '../site/js/render.js';
import { loadRegion, toRasterSource, toReliefSource } from '../site/js/layers.js';
import { fetchJson, NetError } from '../site/js/net.js';

const hourly = (n, f = {}) => ({ hourly: {
  time: Array.from({ length: n }, (_, i) => 1_800_000_000 + i * 3600),
  wind_speed_10m: Array(n).fill(20), wind_direction_10m: Array(n).fill(270),
  relative_humidity_2m: Array(n).fill(40), temperature_2m: Array(n).fill(25), ...f } });

test('weather: good answer, gaps filled, bad answers refused', () => {
  const w = parseForecast(hourly(10, { wind_speed_10m: [20, null, 20, 20, 20, 20, 20, 20, 20, 20] }));
  assert.equal(w.speed[1], 20); assert.equal(w.filled, 1); assert.equal(w.time[1] - w.time[0], 3600_000);
  assert.throws(() => parseForecast({}));
  assert.throws(() => parseForecast(hourly(10, { relative_humidity_2m: Array(10).fill(null) })), /missing hours/);
  assert.throws(() => parseForecast(hourly(10, { temperature_2m: [1, 2] })), /missing/);
  assert.throws(() => parseForecast(hourly(3, { wind_speed_10m: [20, 900, -5] })), /missing hours/);
  assert.throws(() => forecastUrl(95, 0));
  assert.match(forecastUrl(38.7, -9.1), /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=38\.7000/);
  assert.equal(currentHourIndex([0, 3600_000], 4000_000), 1);
  assert.equal(currentHourIndex([0], 9e9), -1);
});

test('weather: elevation of the weather point is kept, never guessed', () => {
  assert.equal(parseForecast({ ...hourly(3), elevation: 412.5 }).elevation, 412.5);
  assert.equal(parseForecast({ ...hourly(3), elevation: 0 }).elevation, 0);
  assert.equal(parseForecast(hourly(3)).elevation, null);
  for (const bad of ['412', NaN, null, 99999, -9999, Infinity]) assert.equal(parseForecast({ ...hourly(3), elevation: bad }).elevation, null);
});

test('translations: lookup, fallback, placeholders, compass', () => {
  const t = makeT({ a: { b: 'Olá {name}' } }, { a: { c: 'fallback' } });
  assert.equal(t('a.b', { name: 'Ana' }), 'Olá Ana');
  assert.equal(t('a.c'), 'fallback');
  assert.equal(t('nope.x'), 'nope.x');
  const en = JSON.parse(readFileSync(new URL('../site/locales/en.json', import.meta.url)));
  const pt = JSON.parse(readFileSync(new URL('../site/locales/pt.json', import.meta.url)));
  assert.equal(compass(0, en.weather.compass), 'N');
  assert.equal(compass(225, en.weather.compass), 'SW');
  assert.equal(compass(270, pt.weather.compass), 'O');
  assert.equal(compass(-10, en.weather.compass), 'N');
  assert.equal(en.weather.compass.split(' ').length, 16);
  assert.equal(pt.weather.compass.split(' ').length, 16);
});

test('grid: centred, north up, about the right size', () => {
  const g = gridAround(-8, 40, 200, 200, 30);
  const [tl, tr, , bl] = g.corners;
  assert.ok(tl[1] > bl[1] && tr[0] > tl[0]);
  assert.ok(Math.abs((tl[1] - bl[1]) * 111320 - 6000) < 1, 'height 6 km');
  assert.deepEqual(g.cellOf(-8, 40), [100, 100]);
  assert.deepEqual(g.centreCell, [100, 100]);
  assert.throws(() => gridAround(0, 89, 10, 10, 30));
});

test('colours and pixels', () => {
  assert.deepEqual(rampColour(0), [255, 237, 160]);
  assert.deepEqual(rampColour(2), rampColour(1));
  const T = Float64Array.from([0, 30, 90, 1e9]);
  const px = arrivalPixels(T, 2, 2, 2);
  assert.equal(px[3], 200); assert.equal(px[11], 200); assert.equal(px[15], 0, 'unburnt cell transparent');
  assert.equal(probabilityPixels(Float32Array.from([0, 0.5, 1, 0.01]), 2, 2)[15], 0);
  assert.throws(() => arrivalPixels(T, 3, 3, 2));
});

test('layers: region chain, inheritance and map sources', async () => {
  const files = {
    'world/region.json': { id: 'world', name: { en: 'W', pt: 'M' }, parent: null, bbox: [-180, -85, 180, 85], crs: 'EPSG:3857',
      defaultLanguage: 'en', features: { layers: true }, layers: ['a'], fuel: null, calibration: null },
    'world/layers.json': [{ id: 'a', title: { en: 'A', pt: 'A' }, kind: 'wms', url: 'https://x.test/wms', params: { layers: 'L 1' },
      role: 'display', refresh: 'static', status: 'checked', licence: { name: 'n', attribution: 'att' }, access: { key: 'none', via: 'direct' } },
    { id: 'bad', kind: 'xyz' }],
    'pt/region.json': { id: 'pt', name: { en: 'P', pt: 'P' }, parent: 'world', bbox: [-9.6, 36.9, -6.1, 42.2], crs: 'EPSG:3763',
      defaultLanguage: 'pt', features: { simulator: true }, layers: [], fuel: null, calibration: null },
  };
  const fetcher = async (url) => {
    const key = Object.keys(files).find((k) => url.endsWith('/regions/' + k));
    if (!key) throw new NetError('HTTP', '404');
    return files[key];
  };
  const r = await loadRegion('pt', { fetcher });
  assert.equal(r.region.id, 'pt');
  assert.deepEqual(r.layers.map((l) => l.id), ['a']);
  assert.deepEqual(r.features, { layers: true, simulator: true });
  assert.ok(r.problems.length > 0, 'the bad layer is reported');
  const src = toRasterSource(r.layers[0]);
  assert.match(src.tiles[0], /LAYERS=L%201/);
  assert.match(src.tiles[0], /BBOX=\{bbox-epsg-3857\}$/);
});

test('simulator data is never drawn on the map', () => {
  const layer = { kind: 'xyz', url: 'https://x.test/{z}/{x}/{y}.webp', licence: { attribution: 'att' } };
  assert.equal(toRasterSource({ ...layer, role: 'simulator' }), null);
  assert.equal(toRasterSource({ ...layer, role: 'display' }).type, 'raster');
});

test('relief shading comes only from an elevation layer', () => {
  const layer = { kind: 'xyz', url: 'https://x.test/{z}/{x}/{y}.webp', role: 'simulator', variable: 'elevation', licence: { attribution: 'att' } };
  const src = toReliefSource(layer);
  assert.equal(src.type, 'raster-dem');
  assert.equal(src.encoding, 'terrarium');
  assert.equal(src.tileSize, 512);
  assert.equal(src.attribution, 'att');
  assert.equal(toReliefSource({ ...layer, variable: 'weather' }), null);
  assert.equal(toReliefSource({ ...layer, kind: 'wms' }), null);
});

test('network guard: timeout, HTTP error, size and JSON', async () => {
  const resp = (body, status = 200, headers = {}) => async () => new Response(body, { status, headers });
  assert.deepEqual(await fetchJson('https://x.test', { fetchImpl: resp('{"a":1}') }), { a: 1 });
  await assert.rejects(fetchJson('https://x.test', { fetchImpl: resp('nope') }), (e) => e.code === 'NOT_JSON');
  await assert.rejects(fetchJson('https://x.test', { fetchImpl: resp('{}', 500) }), (e) => e.code === 'HTTP');
  await assert.rejects(fetchJson('https://x.test', { fetchImpl: resp('x'.repeat(100)), maxBytes: 10 }), (e) => e.code === 'TOO_LARGE');
  await assert.rejects(fetchJson('https://x.test', { fetchImpl: async () => { throw new TypeError('down'); } }), (e) => e.code === 'NETWORK');
  const hang = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(signal.reason)));
  await assert.rejects(fetchJson('https://x.test', { fetchImpl: hang, timeoutMs: 20 }), (e) => e.code === 'TIMEOUT');
});

test('vendored map library matches the installed version', () => {
  const vendored = readFileSync(new URL('../site/vendor/maplibre/VERSION', import.meta.url), 'utf8').trim();
  const pkg = new URL('../node_modules/maplibre-gl/package.json', import.meta.url);
  assert.ok(existsSync(pkg), 'map library is not installed: run: npm install');
  const installed = JSON.parse(readFileSync(pkg)).version;
  assert.equal(vendored, installed, 'run: npm run vendor');
});

test('page sends its origin to tile servers (OSM blocks requests with no referrer)', () => {
  const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  assert.match(html, /<meta name="referrer" content="strict-origin-when-cross-origin">/);
  assert.doesNotMatch(html, /no-referrer/);
});
