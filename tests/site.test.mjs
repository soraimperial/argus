// Page helpers: weather parsing, translations, grid placement, colours, layers, network guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseForecast, forecastUrl, currentHourIndex, cleanWeatherModel, PAST_DAYS, WEATHER_MODELS, DEFAULT_WEATHER_MODEL } from '../site/js/weather.js';
import { makeT, compass } from '../site/js/i18n.js';
import { gridAround } from '../site/js/geo.js';
import { arrivalPixels, probabilityPixels, rampColour } from '../site/js/render.js';
import { loadRegion, toRasterSource, toReliefSource, toDatedSource, isDated } from '../site/js/layers.js';
import { countryAt, placeAt } from '../site/js/countries.js';
import { findPictureDay, mercatorBox, shiftDate, LOOK_PX, MAX_DAYS } from '../site/js/pictures.js';
import { checkLayer, checkCountries } from '../site/js/validate.js';
import { fetchJson, NetError } from '../site/js/net.js';

const hourly = (n, f = {}) => ({ hourly: {
  time: Array.from({ length: n }, (_, i) => 1_800_000_000 + i * 3600),
  wind_speed_10m: Array(n).fill(20), wind_direction_10m: Array(n).fill(270),
  relative_humidity_2m: Array(n).fill(40), temperature_2m: Array(n).fill(25), ...f } });

test('weather model: the run asks for one named model, ICON by default; unknown names are refused or fall back', () => {
  assert.equal(DEFAULT_WEATHER_MODEL, 'dwd_icon_seamless');
  assert.deepEqual([...WEATHER_MODELS].sort(), ['dwd_icon_seamless', 'ecmwf_ifs025', 'ncep_gfs_seamless']);
  assert.equal(new URL(forecastUrl(38.7, -9.1)).searchParams.get('models'), 'dwd_icon_seamless');
  for (const m of WEATHER_MODELS) assert.equal(new URL(forecastUrl(38.7, -9.1, 3, m)).searchParams.get('models'), m);
  for (const bad of ['best_match', 'icon_eu', '', null, 5, 'ecmwf_ifs025,ncep_gfs_seamless']) {
    assert.throws(() => forecastUrl(38.7, -9.1, 3, bad), RangeError, String(bad));
    assert.equal(cleanWeatherModel(bad), DEFAULT_WEATHER_MODEL, String(bad));
  }
  assert.equal(cleanWeatherModel('ecmwf_ifs025'), 'ecmwf_ifs025');
  assert.equal(cleanWeatherModel(undefined), DEFAULT_WEATHER_MODEL);
});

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
  assert.deepEqual(rampColour(0), [0, 204, 51]); // green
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

const layerFile = (r) => JSON.parse(readFileSync(new URL(`../regions/${r}/layers.json`, import.meta.url)));

const dated = () => layerFile('world').find((l) => l.id === 'nasa-hls-recent');

test('dated pictures: one request for both satellites, for one day', () => {
  const layer = dated();
  assert.ok(isDated(layer));
  const src = toDatedSource(layer, '2026-03-02');
  assert.equal(src.tileSize, 512);
  assert.equal(src.tiles.length, 1);
  assert.match(src.tiles[0], /LAYERS=HLS_L30_\w+%2CHLS_S30_\w+&TIME=2026-03-02&BBOX=\{bbox-epsg-3857\}$/);
  for (const bad of ['', '2026-13-01', '2026-3-2', null]) assert.throws(() => toDatedSource(layer, bad), RangeError, String(bad));
  for (const change of [{ maxzoom: 'x' }, { dated: 'yes' }]) assert.ok(checkLayer({ ...layer, params: { ...layer.params, ...change } }).length);
});

test('dated pictures: the arrows find the nearest day with a picture of the area', async () => {
  const has = new Set(['2026-03-01', '2026-03-06']);
  const asked = [];
  const picture = (share) => Uint8ClampedArray.from({ length: LOOK_PX * LOOK_PX * 4 }, (_, i) => (i % 4 === 3 && i / 4 < share * LOOK_PX * LOOK_PX ? 255 : 0));
  const run = (over) => findPictureDay({
    layer: dated(), bounds: [-8, 40, -7, 41], last: '2026-03-08', ...over,
    fetchImpl: async (url) => {
      const u = new URL(url);
      assert.equal(u.searchParams.get('WIDTH'), String(LOOK_PX));
      assert.equal(u.searchParams.get('FORMAT'), 'image/png');
      asked.push(u.searchParams.get('TIME'));
      return new Response(u.searchParams.get('TIME'), { headers: { 'content-type': 'image/png' } });
    },
    readPixels: async (blob) => picture(has.has(await blob.text()) ? 0.6 : 0.1),
  });
  assert.equal(await run({ from: '2026-03-04', step: -1 }), '2026-03-01');
  assert.deepEqual(asked, ['2026-03-04', '2026-03-03', '2026-03-02', '2026-03-01']);
  assert.equal(await run({ from: '2026-03-02', step: 1 }), '2026-03-06');
  asked.length = 0;
  assert.equal(await run({ from: '2026-03-07', step: 1 }), null);
  assert.equal(asked.length, 2); // never past the last day
  asked.length = 0;
  assert.equal(await run({ from: '2025-12-31', step: -1 }), null);
  assert.equal(asked.length, MAX_DAYS);
});

test('dated pictures: a failing service is an error, a text answer is a day without picture', async () => {
  const run = (fetchImpl) => findPictureDay({ layer: dated(), bounds: [-8, 40, -7, 41], from: '2026-03-01', step: 1, last: '2026-03-01', fetchImpl });
  await assert.rejects(run(async () => new Response('', { status: 500 })), (e) => e.code === 'HTTP');
  assert.equal(await run(async () => new Response('<x/>', { headers: { 'content-type': 'text/xml' } })), null);
  await assert.rejects(findPictureDay({ layer: dated(), bounds: [0, 0, 0, 0], from: '2026-03-01', step: 1, last: '2026-03-01' }), RangeError);
  assert.equal(shiftDate('2026-03-01', -1), '2026-02-28');
  assert.throws(() => shiftDate('x', 1), RangeError);
  assert.ok(mercatorBox([-180, -90, 180, 90]).every(Number.isFinite));
});

test('aerial photos are asked for as JPEG, and only known formats pass', () => {
  const photo = layerFile('portugal').find((l) => l.id === 'dgt-ortos-2025');
  assert.match(toRasterSource(photo).tiles[0], /FORMAT=image%2Fjpeg.*LAYERS=Ortos2025-RGB/);
  assert.ok(checkLayer({ ...photo, params: { ...photo.params, format: 'text/html' } }).length);
});

const countries = JSON.parse(readFileSync(new URL('../regions/world/countries.geojson', import.meta.url), 'utf8'));

test('outside the map: the outline file says which country, sea or island a click is in', () => {
  assert.deepEqual(checkCountries(countries), []);
  for (const [lon, lat, place] of [[-7.6, 40.2, 'mainland'], [-3.7, 40.4, 'ESP'], [2.35, 48.85, 'FRA'], [-47.9, -15.8, 'BRA'],
    [-16.95, 32.75, 'islands'], [-25.67, 37.75, 'islands'], [-12.5, 40, 'sea'], [-140, -40, 'sea'],
    [27.5, -29.5, 'LSO'], [12.453, 41.903, 'VAT']]) assert.equal(placeAt(countries, lon, lat), place, `${lon}, ${lat}`);
  assert.equal(countryAt(countries, -8.6, 41.15), 'PRT');
});

test('outside the map: both languages name the same people, all of them countries in the file', () => {
  const codes = new Set(countries.features.map((f) => f.properties.code));
  const [en, pt] = ['en', 'pt'].map((l) => JSON.parse(readFileSync(new URL(`../site/locales/${l}.json`, import.meta.url), 'utf8')).people);
  assert.deepEqual(Object.keys(en), Object.keys(pt));
  for (const code of Object.keys(en)) assert.ok(codes.has(code), code);
});

test('outside the map: a broken outline file is refused', () => {
  const f = countries.features[0];
  for (const bad of [null, {}, { type: 'FeatureCollection', features: [] },
    { type: 'FeatureCollection', features: [{ ...f, properties: { code: 'x' } }] },
    { type: 'FeatureCollection', features: [{ ...f, geometry: { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 'a'], [1, 1], [0, 0]]]] } }] }]) {
    assert.ok(checkCountries(bad).length);
  }
});

test('outside the map: the Portuguese jokes are European Portuguese, addressed with "tu"', () => {
  const { sim } = JSON.parse(readFileSync(new URL('../site/locales/pt.json', import.meta.url), 'utf8'));
  for (const line of [sim.outside_country, sim.outside_sea]) assert.match(line, /^Porque é que estás /);
});

test('weather: rain and cloud come with the past days, a missing hour stays missing and does not stop the forecast', () => {
  const p = new URL(forecastUrl(38.7, -9.1)).searchParams;
  assert.equal(p.get('past_days'), '5'); assert.equal(p.get('forecast_days'), '3'); assert.equal(PAST_DAYS, 5);
  for (const v of ['precipitation', 'cloud_cover', 'temperature_2m']) assert.ok(p.get('hourly').split(',').includes(v), v);
  const w = parseForecast(hourly(5, { precipitation: [0, 1.5, null, -1, 'x'], cloud_cover: [0, 100, 101, null, 50] }));
  assert.deepEqual(w.rain, [0, 1.5, null, null, null]);
  assert.deepEqual(w.cloud, [0, 100, null, null, 50]);
  assert.equal(w.filled, 0);
  for (const bad of [undefined, null, [1], 'rain']) assert.deepEqual(parseForecast(hourly(3, { precipitation: bad })).rain, [null, null, null]);
});

test('weather: the limit on missing hours does not loosen because past days were added', () => {
  const holes = (n) => ({ wind_speed_10m: Array.from({ length: 192 }, (_, i) => (i >= 192 - n ? null : 20)) });
  assert.equal(parseForecast(hourly(192, holes(14))).filled, 14);
  assert.throws(() => parseForecast(hourly(192, holes(15))), /missing hours/);
});
