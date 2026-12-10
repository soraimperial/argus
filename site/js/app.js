// Argus page: map, layers, point weather and the simulator. All text comes from site/locales.
import { makeT, applyTranslations, compass, LANGS } from './i18n.js';
import { loadRegion, toRasterSource } from './layers.js';
import { getForecast, currentHourIndex } from './weather.js';
import { gridAround } from './geo.js';
import { arrivalPixels, probabilityPixels, hourColours, rampColour } from './render.js';
import { percentiles } from './engine.js';
import { fetchJson } from './net.js';
import * as store from './storage.js';

const REGION = 'portugal';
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
  worker: null, jobId: 0, running: false, result: null, view: 'arrival', imageUrl: null,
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
  if (state.weather) renderWeather();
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
    label.append(box, ' ', l.title[state.lang]);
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
  $('point-info').textContent = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  if (state.weatherCtrl) state.weatherCtrl.abort();
  const ctrl = new AbortController();
  state.weatherCtrl = ctrl;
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

function runSimulation() {
  if (state.running || !state.point || !state.weather) return;
  const hours = Number($('sim-hours').value), runs = Number($('sim-runs').value);
  const w = state.weather, i0 = currentHourIndex(w.time);
  if (i0 < 0 || i0 + hours > w.time.length) { setStatus(state.t('sim.no_weather'), true); return; }
  const size = GRIDS[hours];
  if (!size) { setStatus(state.t('sim.no_weather'), true); return; }
  const { nx, ny, cs } = size;
  const grid = gridAround(state.point.lon, state.point.lat, nx, ny, cs);
  const slice = (a) => a.slice(i0, i0 + hours);
  const args = {
    Z: new Float64Array(nx * ny), fuel: new Float64Array(nx * ny).fill(1), nx, ny, cs, src: [grid.centreCell],
    speed: slice(w.speed), wdir: slice(w.wdir), rh: slice(w.rh), hours, runs, seed: 1, budgetMs: BUDGET_MS,
  };
  if (!state.worker) state.worker = newWorker();
  state.jobId += 1;
  state.running = true;
  state.pending = { grid, hours, runs, nx, ny, start: w.time[i0] };
  $('sim-run').disabled = true;
  $('sim-cancel').hidden = false;
  setStatus(state.t('sim.running', { runs }));
  state.worker.postMessage({ id: state.jobId, kind: 'ensembleDetail', args });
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
  state.result = { ...state.pending, ...msg.result };
  setStatus(touchesEdge(state.result.prob, state.result.nx, state.result.ny) ? state.t('sim.edge') : '');
  renderResult();
  const c = state.result.grid.corners;
  state.map.fitBounds([c[3], c[1]], { padding: 40, maxZoom: 14, duration: 600 });
}

/** True if any run burnt a cell on the border: the fire would have continued outside the simulated area. */
function touchesEdge(prob, nx, ny) {
  for (let x = 0; x < nx; x++) if (prob[x] > 0 || prob[(ny - 1) * nx + x] > 0) return true;
  for (let y = 0; y < ny; y++) if (prob[y * nx] > 0 || prob[y * nx + nx - 1] > 0) return true;
  return false;
}

function cancelSimulation() {
  if (!state.running) return;
  state.worker.terminate();
  state.worker = null;
  state.jobId += 1;
  finishRun();
  setStatus(state.t('sim.cancelled'));
}

function renderResult() {
  const r = state.result;
  const { nx, ny } = r;
  const px = state.view === 'probability' ? probabilityPixels(r.prob, nx, ny) : arrivalPixels(r.central, nx, ny, r.hours);
  drawOverlay(px, nx, ny, r.grid.corners);

  const legend = $('legend');
  legend.replaceChildren();
  if (state.view === 'probability') {
    for (const p of [0.1, 0.5, 0.9]) {
      const sw = el('span', undefined, 'sw');
      sw.style.background = `rgb(${rampColour(p).join(',')})`;
      legend.append(sw, el('span', `${Math.round(p * 100)}%`, 'lab'));
    }
  } else {
    // Long runs: show five steps instead of one swatch per hour.
    const cols = hourColours(r.hours);
    const steps = r.hours <= 6 ? cols.map((_, h) => h)
      : [...new Set([0, r.hours / 4, r.hours / 2, (3 * r.hours) / 4, r.hours - 1].map((h) => Math.round(h)))];
    for (const h of steps) {
      const sw = el('span', undefined, 'sw');
      sw.style.background = `rgb(${cols[h].join(',')})`;
      legend.append(sw, el('span', `${h + 1} h`, 'lab'));
    }
  }

  const rows = $('result-rows');
  rows.replaceChildren();
  const nf = new Intl.NumberFormat(state.lang, { maximumFractionDigits: 0 });
  for (let h = 0; h < r.hours; h++) {
    const q = percentiles(r.areas.map((a) => a[h]));
    const tr = el('tr');
    tr.append(el('td', `+${h + 1} h`), el('td', nf.format(q.p10)), el('td', nf.format(q.p50)), el('td', nf.format(q.p90)));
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

  const browserLang = (navigator.language || '').toLowerCase().startsWith('pt') ? 'pt' : null;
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

  setLang(store.load('lang', browserLang || state.region.defaultLanguage));
  $('lang').addEventListener('click', () => setLang(state.lang === 'en' ? 'pt' : 'en'));
  $('theme').addEventListener('click', () => setTheme(state.theme === 'dark' ? 'light' : 'dark'));
  $('sim-run').addEventListener('click', runSimulation);
  $('sim-cancel').addEventListener('click', cancelSimulation);
  for (const r of document.querySelectorAll('input[name="view"]')) {
    r.addEventListener('change', () => { state.view = r.value; if (state.result) renderResult(); });
  }
}

init().catch((err) => {
  console.error(err);
  setStatus('Argus could not start: ' + String((err && err.message) || err), true);
});
