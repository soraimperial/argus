// Argus page: map, layers, point weather and the simulator. All text comes from site/locales.
import { makeT, applyTranslations, compass, LANGS } from './i18n.js';
import { loadRegion, toRasterSource, toReliefSource } from './layers.js';
import { getForecast, currentHourIndex } from './weather.js';
import { gridAround } from './geo.js';
import { zoomFor, MAX_ZOOM } from './elevation.js';
import { gridElevation } from './elevation-load.js';
import { arrivalPixels, hourColours } from './render.js';
import { loadChoices, moisturePercents, buildJob, burntAreaPerHour, reachedEdge, burntBounds, pointSlope } from './simulation.js';
import { fetchJson } from './net.js';
import * as store from './storage.js';

const REGION = 'portugal';
const DATA = Object.freeze({
  portugalFuels: new URL('../../regions/portugal/fuels.json', import.meta.url).href,
  scottBurgan: new URL('../../fuels/scott-burgan-2005.json', import.meta.url).href,
  scenarios: new URL('../../tables/scott-burgan-2005-moisture-scenarios.json', import.meta.url).href,
});
// Simulated area grows with the duration: 3 h = 6 km wide, 24 h = 36 km wide.
const GRIDS = Object.freeze({
  3: { nx: 240, ny: 240, cs: 25 }, 6: { nx: 300, ny: 300, cs: 40 },
  12: { nx: 300, ny: 300, cs: 70 }, 24: { nx: 300, ny: 300, cs: 120 },
});
const BUDGET_MS = 30_000;
const $ = (id) => document.getElementById(id);
const ml = globalThis.maplibregl;

const state = {
  dicts: {}, lang: 'en', t: (k) => k, theme: 'dark',
  region: null, layers: [], map: null, marker: null,
  point: null, weather: null, weatherCtrl: null,
  worker: null, jobId: 0, running: false, result: null, imageUrl: null, choices: null,
  terrain: null, tiles: new Map(), terrainCtrl: null, height: null, slope: null, startMarker: null,
};

function setStatus(text, isError = false) {
  const el = $('status');
  el.textContent = text;
  el.classList.toggle('error', isError);
}

function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

// ---------- language and theme ----------

function setLang(lang) {
  state.lang = LANGS.includes(lang) ? lang : 'en';
  state.t = makeT(state.dicts[state.lang], state.dicts.en);
  document.documentElement.lang = state.lang;
  applyTranslations(document, state.t);
  $('lang').textContent = state.lang === 'en' ? 'PT' : 'EN';
  if (state.region) $('region-name').textContent = state.region.name[state.lang];
  renderLayerList();
  renderThemeButton();
  renderPointInfo();
  if (state.weather) renderWeather();
  if (state.choices) groupLabels();
  renderChoiceNotes();
  if (state.result) renderResult();
  store.save('lang', state.lang);
}

function setTheme(theme) {
  state.theme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = state.theme;
  renderThemeButton();
  store.save('theme', state.theme);
}

function renderThemeButton() {
  $('theme').textContent = state.t(state.theme === 'dark' ? 'ui.theme_light' : 'ui.theme_dark');
}

// ---------- map and layers ----------

function buildStyle(layers) {
  const style = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#1a1d21' } }] };
  for (const l of layers) {
    if (l.role !== 'display' && l.kind !== 'xyz' && l.kind !== 'wms') continue;
    const src = toRasterSource(l);
    if (!src || l.access.via !== 'direct') continue;
    style.sources[l.id] = src;
    const visible = store.load('layer.' + l.id, l.id === 'osm-basemap');
    style.layers.push({ id: l.id, type: 'raster', source: l.id, layout: { visibility: visible ? 'visible' : 'none' },
      paint: { 'raster-opacity': l.id === 'osm-basemap' ? 1 : 0.7 } });
  }
  // Relief shading goes over the pictures and under the fire. Off until switched on.
  for (const l of layers) {
    const src = toReliefSource(l);
    if (!src || l.status !== 'checked' || l.access.via !== 'direct') continue;
    style.sources[l.id] = src;
    const visible = store.load('layer.' + l.id, false);
    style.layers.push({ id: l.id, type: 'hillshade', source: l.id, layout: { visibility: visible ? 'visible' : 'none' } });
  }
  return style;
}

function mapLayers() {
  return state.layers.filter((l) => state.map && state.map.getLayer(l.id));
}

function renderLayerList() {
  const list = $('layer-list');
  list.replaceChildren();
  for (const l of mapLayers()) {
    const li = el('li');
    const label = el('label');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = state.map.getLayoutProperty(l.id, 'visibility') !== 'none';
    box.addEventListener('change', () => {
      state.map.setLayoutProperty(l.id, 'visibility', box.checked ? 'visible' : 'none');
      store.save('layer.' + l.id, box.checked);
    });
    label.append(box, ' ', l.variable === 'elevation' ? state.t('layers.relief') : l.title[state.lang]);
    li.append(label, el('span', l.licence.attribution, 'attr'));
    list.append(li);
  }
}

// ---------- point and weather ----------

async function pickPoint(lngLat) {
  if (state.running) return;
  const lon = lngLat.lng, lat = lngLat.lat;
  state.point = { lon, lat };
  state.weather = null;
  $('sim-run').disabled = true;
  $('weather-box').hidden = true;
  if (!state.marker) state.marker = new ml.Marker({ color: '#ff7a1a' });
  state.marker.setLngLat([lon, lat]).addTo(state.map);
  state.height = null;
  state.slope = null;
  renderPointInfo();
  if (state.weatherCtrl) state.weatherCtrl.abort();
  const ctrl = new AbortController();
  state.weatherCtrl = ctrl;
  showHeight(lon, lat, ctrl.signal);
  showSlope(lon, lat, ctrl.signal);
  setStatus(state.t('weather.loading'));
  try {
    const w = await getForecast(lat, lon, { signal: ctrl.signal });
    if (ctrl.signal.aborted) return;
    state.weather = w;
    renderWeather();
    setStatus(w.filled ? state.t('weather.filled', { n: w.filled }) : '');
    $('sim-run').disabled = false;
  } catch (err) {
    if (ctrl.signal.aborted) return;
    console.warn(err);
    setStatus(state.t('weather.error'), true);
  }
}

function renderPointInfo() {
  if (!state.point) return; // the hint from the locale file stays
  const { lat, lon } = state.point, h = state.height;
  const where = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  const height = h === null ? '' : typeof h === 'number' ? state.t('point.height', { m: Math.round(h) }) : state.t('point.height_' + h);
  const s = state.slope;
  let slope = '';
  if (s) {
    const values = { deg: Math.round(s.degrees), pct: Math.round(s.percent) };
    slope = s.faces === null ? state.t('point.flat', values) : state.t('point.slope', { ...values, dir: compass(s.faces, state.t('weather.compass')) });
  }
  $('point-info').textContent = [where, height, slope].filter(Boolean).join(' · ');
}

/** Slope and facing at the clicked point, over cells of the size the chosen duration uses. */
async function showSlope(lon, lat, signal) {
  if (!state.terrain) return;
  const hours = $('sim-hours').value, { cs } = GRIDS[hours];
  let slope = null;
  try {
    const { corners } = gridAround(lon, lat, 3, 3, cs);
    const r = await gridElevation({ template: state.terrain.url, corners, nx: 3, ny: 3, z: zoomFor(cs, lat), cache: state.tiles, signal });
    if (!r.missing) slope = pointSlope(r.Z, cs);
  } catch (err) {
    if (!signal.aborted) console.warn(err);
  }
  if (signal.aborted || $('sim-hours').value !== hours) return; // another point or duration since
  state.slope = slope;
  renderPointInfo();
}

/** Ground height at the clicked point: a number, 'none' (no data there), 'blocked' (browser) or 'error'. */
async function showHeight(lon, lat, signal) {
  if (!state.terrain) return;
  let h;
  try {
    const { corners } = gridAround(lon, lat, 1, 1, 10);
    const r = await gridElevation({ template: state.terrain.url, corners, nx: 1, ny: 1, z: MAX_ZOOM, cache: state.tiles, signal });
    h = r.noData[0] ? 'none' : r.Z[0];
  } catch (err) {
    if (signal.aborted) return;
    console.warn(err);
    h = err.code === 'ALTERED' ? 'blocked' : 'error';
  }
  if (signal.aborted) return;
  state.height = h;
  renderPointInfo();
}

function renderWeather() {
  const w = state.weather, rows = $('weather-rows');
  rows.replaceChildren();
  const i0 = Math.max(0, currentHourIndex(w.time));
  const fmt = new Intl.DateTimeFormat(state.lang, { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (let i = i0; i < Math.min(w.time.length, i0 + 6); i++) {
    const tr = el('tr');
    tr.append(
      el('td', fmt.format(new Date(w.time[i]))),
      el('td', `${Math.round(w.speed[i])} ${compass(w.wdir[i], state.t('weather.compass'))}`),
      el('td', `${Math.round(w.rh[i])}%`),
      el('td', `${Math.round(w.temp[i])}°`),
    );
    rows.append(tr);
  }
  $('weather-box').hidden = false;
}

// ---------- simulation ----------

function newWorker() {
  const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  w.onmessage = onWorkerMessage;
  w.onerror = (e) => {
    e.preventDefault();
    finishRun();
    setStatus(state.t('engine.error.INTERNAL', { detail: 'worker failed to start' }), true);
    state.worker = null;
  };
  return w;
}

function currentMode() {
  const r = document.querySelector('input[name="mode"]:checked');
  return r && r.value === 'argus' ? 'argus' : 'reference';
}

function renderChoiceNotes() {
  $('mode-note').textContent = state.t(currentMode() === 'argus' ? 'sim.mode_note_argus' : 'sim.mode_note_reference');
  if (state.choices) {
    $('moisture-values').textContent = state.t('sim.moisture_values', moisturePercents(state.choices.scenarios, $('sim-dead').value, $('sim-live').value));
  }
}

function fillChoices() {
  const fuelSel = $('sim-fuel');
  const groups = new Map();
  for (const f of state.choices.fuels) {
    if (!groups.has(f.group)) { const g = document.createElement('optgroup'); g.dataset.group = f.group; groups.set(f.group, g); fuelSel.append(g); }
    const o = el('option', `${f.code} (${f.number})`);
    o.value = f.id;
    groups.get(f.group).append(o);
  }
  for (const [id, sel] of [['dead', $('sim-dead')], ['live', $('sim-live')]]) {
    for (const key of Object.keys(state.choices.scenarios[id])) {
      const sc = state.choices.scenarios[id][key];
      const o = el('option', id === 'dead' ? `${key} (${sc.h1}/${sc.h10}/${sc.h100} %)` : `${key} (${sc.herb}/${sc.woody} %)`);
      o.value = key;
      sel.append(o);
    }
  }
  const pick = (sel, saved) => { if ([...sel.options].some((o) => o.value === saved)) sel.value = saved; };
  pick(fuelSel, store.load('sim.fuel', 'scott-burgan:GR4'));
  pick($('sim-dead'), store.load('sim.dead', 'D2'));
  pick($('sim-live'), store.load('sim.live', 'L2'));
  $('sim-notrees').checked = store.load('sim.notrees', false) === true;
  const mode = store.load('sim.mode', 'reference');
  for (const r of document.querySelectorAll('input[name="mode"]')) r.checked = r.value === mode;
  if (!document.querySelector('input[name="mode"]:checked')) document.querySelector('input[name="mode"]').checked = true;
}

function groupLabels() {
  for (const g of document.querySelectorAll('#sim-fuel optgroup')) g.label = state.t('sim.fuel_group_' + g.dataset.group);
}

async function runSimulation() {
  if (state.running || !state.point || !state.weather) return;
  if (!state.choices) { setStatus(state.t('sim.data_error', { detail: state.dataError || '' }), true); return; }
  if (!state.terrain) { setStatus(state.t('sim.terrain_error'), true); return; }
  const hours = Number($('sim-hours').value);
  const w = state.weather, i0 = currentHourIndex(w.time);
  const size = GRIDS[hours];
  if (!size || i0 < 0 || i0 + hours > w.time.length) { setStatus(state.t('sim.no_weather'), true); return; }
  const { nx, ny, cs } = size;
  let grid;
  try {
    grid = gridAround(state.point.lon, state.point.lat, nx, ny, cs);
  } catch {
    setStatus(state.t('sim.too_far_north'), true);
    return;
  }
  const choice = { mode: currentMode(), fuelId: $('sim-fuel').value, dead: $('sim-dead').value, live: $('sim-live').value, hours, noTrees: $('sim-notrees').checked };
  state.jobId += 1;
  const job = state.jobId;
  state.running = true;
  $('sim-run').disabled = true;
  $('sim-cancel').hidden = false;
  setStatus(state.t('sim.loading_terrain'));
  state.terrainCtrl = new AbortController();
  let terrain;
  try {
    terrain = await gridElevation({ template: state.terrain.url, corners: grid.corners, nx, ny, z: zoomFor(cs, state.point.lat),
      cache: state.tiles, signal: state.terrainCtrl.signal });
  } catch (err) {
    if (job !== state.jobId) return; // cancelled
    console.warn(err);
    finishRun();
    setStatus(state.t(err.code === 'ALTERED' ? 'sim.terrain_altered' : 'sim.terrain_error'), true);
    return;
  }
  if (job !== state.jobId) return;
  if (terrain.noData[grid.centreCell[1] * nx + grid.centreCell[0]]) {
    finishRun();
    setStatus(state.t('sim.no_height_here'), true);
    return;
  }
  let args;
  try {
    args = buildJob({ choice, choices: state.choices, grid: { nx, ny, cs, centreCell: grid.centreCell }, terrain, weather: w, startIndex: i0 });
  } catch (err) {
    finishRun();
    setStatus(state.t('engine.error.INVALID_INPUT', { detail: err.message }), true);
    return;
  }
  args.budgetMs = BUDGET_MS;
  for (const [k, v] of [['mode', choice.mode], ['fuel', choice.fuelId], ['dead', choice.dead], ['live', choice.live], ['notrees', choice.noTrees]]) store.save('sim.' + k, v);
  if (!state.worker) state.worker = newWorker();
  state.pending = { grid, hours, nx, ny, cs, start: w.time[i0], origin: state.point, noHeight: terrain.missing };
  setStatus(state.t('sim.running'));
  state.worker.postMessage({ id: state.jobId, kind: 'rothermel', args });
}

function finishRun() {
  state.running = false;
  $('sim-run').disabled = !state.weather;
  $('sim-cancel').hidden = true;
}

function onWorkerMessage(e) {
  const msg = e.data;
  if (!msg || msg.id !== state.jobId) return; // an old, cancelled job
  finishRun();
  if (!msg.ok) {
    setStatus(state.t('engine.error.' + msg.code, { detail: msg.detail }), true);
    return;
  }
  state.result = { ...state.pending, T: msg.result };
  const notes = [];
  if (reachedEdge(state.result.T, state.result.nx, state.result.ny)) notes.push(state.t('sim.edge'));
  if (state.result.noHeight) notes.push(state.t('sim.no_height_cells', { n: state.result.noHeight }));
  setStatus(notes.join(' '));
  markStart();
  renderResult();
  zoomToFire();
}

/** A blue marker where the shown fire started; it stays while other points are clicked. */
function markStart() {
  const { lon, lat } = state.result.origin;
  if (!state.startMarker) state.startMarker = new ml.Marker({ color: '#2563eb' });
  state.startMarker.setLngLat([lon, lat]).addTo(state.map);
}

/** Zooms the map to the burnt area, with some room around it. */
function zoomToFire() {
  const r = state.result;
  const box = burntBounds(r.T, r.nx, r.ny);
  if (!box) return;
  const [[west, north], [east], [, south]] = r.grid.corners;
  const lon = (x) => west + (x / r.nx) * (east - west);
  const lat = (y) => north - (y / r.ny) * (north - south);
  state.map.fitBounds([[lon(box.x0), lat(box.y1 + 1)], [lon(box.x1 + 1), lat(box.y0)]], { padding: 60, maxZoom: 15, duration: 600 });
}

function cancelSimulation() {
  if (!state.running) return;
  if (state.terrainCtrl) state.terrainCtrl.abort();
  if (state.worker) state.worker.terminate();
  state.worker = null;
  state.jobId += 1;
  finishRun();
  setStatus(state.t('sim.cancelled'));
}

function renderResult() {
  const r = state.result;
  const { nx, ny } = r;
  drawOverlay(arrivalPixels(r.T, nx, ny, r.hours), nx, ny, r.grid.corners);
  const legend = $('legend');
  legend.replaceChildren();
  // Long runs: show five steps instead of one swatch per hour.
  const cols = hourColours(r.hours);
  const steps = r.hours <= 6 ? cols.map((_, h) => h)
    : [...new Set([0, r.hours / 4, r.hours / 2, (3 * r.hours) / 4, r.hours - 1].map((h) => Math.round(h)))];
  for (const h of steps) {
    const sw = el('span', undefined, 'sw');
    sw.style.background = `rgb(${cols[h].join(',')})`;
    legend.append(sw, el('span', state.t('sim.hours_mark', { n: h + 1 }), 'lab'));
  }
  const rows = $('result-rows');
  rows.replaceChildren();
  const nf = new Intl.NumberFormat(state.lang, { maximumFractionDigits: 1 });
  const area = burntAreaPerHour(r.T, r.hours, r.cs);
  for (let h = 0; h < r.hours; h++) {
    const tr = el('tr');
    tr.append(el('td', state.t('sim.hours_after', { n: h + 1 })), el('td', nf.format(area[h])));
    rows.append(tr);
  }
  $('result').hidden = false;
}

function drawOverlay(px, nx, ny, corners) {
  const canvas = document.createElement('canvas');
  canvas.width = nx; canvas.height = ny;
  canvas.getContext('2d').putImageData(new ImageData(px, nx, ny), 0, 0);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const old = state.imageUrl;
    state.imageUrl = url;
    const src = state.map.getSource('sim');
    if (src) src.updateImage({ url, coordinates: corners });
    else {
      state.map.addSource('sim', { type: 'image', url, coordinates: corners });
      state.map.addLayer({ id: 'sim', type: 'raster', source: 'sim', paint: { 'raster-resampling': 'nearest', 'raster-opacity': 0.85 } });
    }
    if (old) setTimeout(() => URL.revokeObjectURL(old), 2000);
  });
}

// ---------- start ----------

async function init() {
  const loc = (l) => fetchJson(new URL(`../locales/${l}.json`, import.meta.url).href, { timeoutMs: 10000 });
  const [en, pt] = await Promise.all([loc('en'), loc('pt')]);
  state.dicts = { en, pt };
  state.t = makeT(en);

  const loaded = await loadRegion(REGION);
  if (loaded.problems.length) console.warn('Region data problems:', loaded.problems);
  state.region = loaded.region;
  state.layers = loaded.layers;
  state.terrain = loaded.layers.find((l) => l.variable === 'elevation' && l.status === 'checked') || null;
  $('terrain-credit').textContent = state.terrain ? state.terrain.licence.attribution : '';

  try {
    const [pt, sb, sc] = await Promise.all([DATA.portugalFuels, DATA.scottBurgan, DATA.scenarios].map((u) => fetchJson(u, { timeoutMs: 10000 })));
    state.choices = loadChoices([{ group: 'portugal', file: pt, variant: 'simulation-files' }, { group: 'scott-burgan', file: sb }], sc);
    fillChoices();
  } catch (err) {
    console.error(err);
    state.dataError = String((err && err.message) || err);
  }
  setTheme(store.load('theme', 'dark'));

  if (!ml) throw new Error('map library did not load');
  ml.setWorkerUrl(new URL('../vendor/maplibre/maplibre-gl-csp-worker.js', import.meta.url).href);
  const [w, s, e, n] = state.region.bbox;
  state.map = new ml.Map({
    container: 'map', style: buildStyle(state.layers), bounds: [[w, s], [e, n]],
    attributionControl: { compact: true }, maxZoom: 17,
  });
  state.map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
  state.map.addControl(new ml.ScaleControl({ unit: 'metric' }), 'bottom-left');
  state.map.on('click', (ev) => pickPoint(ev.lngLat));
  state.map.on('error', (ev) => console.warn('Map:', ev && ev.error && ev.error.message));
  state.map.once('load', () => renderLayerList());

  setLang(store.load('lang', state.region.defaultLanguage));
  $('lang').addEventListener('click', () => setLang(state.lang === 'en' ? 'pt' : 'en'));
  $('theme').addEventListener('click', () => setTheme(state.theme === 'dark' ? 'light' : 'dark'));
  $('sim-run').addEventListener('click', runSimulation);
  $('sim-cancel').addEventListener('click', cancelSimulation);
  $('sim-hours').addEventListener('change', () => {
    if (!state.point || !state.weatherCtrl) return;
    state.slope = null;
    renderPointInfo();
    showSlope(state.point.lon, state.point.lat, state.weatherCtrl.signal);
  });
  for (const r of document.querySelectorAll('input[name="mode"]')) r.addEventListener('change', renderChoiceNotes);
  for (const id of ['sim-dead', 'sim-live']) $(id).addEventListener('change', renderChoiceNotes);
  if (state.dataError) setStatus(state.t('sim.data_error', { detail: state.dataError }), true);
}

init().catch((err) => {
  console.error(err);
  setStatus('Argus could not start: ' + String((err && err.message) || err), true);
});
