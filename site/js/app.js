// Argus page: map, layers, point weather and the simulator. All text comes from site/locales.
import { makeT, applyTranslations, compass, formatLocale, LANGS } from './i18n.js';
import { loadRegion, toRasterSource, toReliefSource, toDatedSource, isDated } from './layers.js';
import { findPictureDay, shiftDate } from './pictures.js';
import { placeAt } from './countries.js';
import { getForecast, getForecasts, currentHourIndex, cleanWeatherModel, PAST_DAYS } from './weather.js';
import { askEnsemble, cleanEnsembleModel, ENSEMBLE_OF } from './ensemble.js';
import { fwiWindow, fireHours, fireSources, withValues } from './fwi-series.js';
import { getAir, alignAir } from './air.js';
import { getModels, COMPARE_MODELS, ALL_MODELS, AROME_ID, cleanSelection, toggleModel, IPMA_FIRE_ID, FIRE_SOURCES, cleanFireSelection, toggleFireSource } from './models.js';
import { getArome, addArome, getFire, alignFire } from './mf2.js';
import { getConvection, convClass } from './convection.js';
import { getHdw, alignHdw } from './hdw-series.js';
import { getPir, loadConcelhos, concelhoAt, pirFor, pirClassKey } from './pir.js';
import { ensembleBlock, modelsBlock, fireBlock, convectionBlock, pirBlock, mergeBlocks, trimFrom, forecastStart, toCsv, csvFileName } from './report.js';
import { cHainesClass } from './chaines.js';
import { chartShape, drawChart, drawLegend, hourAt, readAt, setCursor } from './meteogram.js';
import { gridAround } from './geo.js';
import { firstArea, gridOf, grownArea, coarserArea } from './area.js';
import { zoomFor, MAX_ZOOM } from './elevation.js';
import { gridElevation } from './elevation-load.js';
import { gridFuel, loadFuelMap, sameGround } from './fuel-map.js';
import { checkCrosswalk, checkCountries, checkFwiClasses, checkStands } from './validate.js';
import { askFireWeather } from './fwi-history.js';
import { LIVE_FROM_WEATHER, LIVE_BASE, OWN_LIVE, ownLive, droughtCodeAt } from './live-moisture.js';
import { createWeatherMaps } from './synoptic-view.js';
import { BUILDINGS, BUILT, argusLayers, basemaps, buildingTiles, cleanBasemap, overlays, schemeOf, shows, vectorOf, withTheme } from './basemap.js';
import { createMenus } from './menus.js';
import { createView3d } from './view3d.js';
import { cleanSoundingModel, getSounding, SOUNDING_MODELS } from './sounding.js';
import { cleanKind } from './sounding-chart.js';
import { createSounding } from './sounding-view.js';
import { fwiOfRun } from './fwi-class.js';
import { MAP_LAYERS, layerPicture, fillKey, drawContours, drawPaths, fireThumbnail, PATH_COLOUR, drawEdges, FIRE_LAYERS } from './mapview.js';
import { COMPARED, MODE_COLOURS, BOTH_COLOUR, groundPixels, boundsOfBoth, joinNotes } from './compare.js';
import { modeMark, renderCompareBox, renderComparison } from './compare-view.js';
import { ownQuiet, clockHour } from './quiet-hours.js';
import { loadChoices, codesByNumber, buildJob, heightPlaces, ownDead, OWN_DEAD, ownWind, OWN_WIND, nearestPoint, FROM_WEATHER, burntAreaPerHour, summarise, classAreas, perimeterMetres, edgeSummary, PARTS, INTENSITY_LIMITS, isRunResult, runNotes, burntBounds, pointSlope } from './simulation.js';
import { renderResults, CLASS_COLOURS } from './results.js';
import { fetchJson } from './net.js';
import { createBuildingBox } from './building-box.js';
import { createFires } from './fires-view.js';
import { createHotspots } from './hotspots-view.js';
import { createPerimeters } from './perimeters-view.js';
import { TABS, isBuilt, placeOf, toolFor } from './tabs.js';
import * as store from './storage.js';
import { createOpening } from './opening.js';

const REGION = 'portugal';
const DATA = Object.freeze({
  portugalFuels: new URL('../../regions/portugal/fuels.json', import.meta.url).href,
  concelhos: new URL('../../regions/portugal/concelhos.geojson', import.meta.url).href,
  scenarios: new URL('../../tables/scott-burgan-2005-moisture-scenarios.json', import.meta.url).href,
  moistureTables: new URL('../../tables/rothermel-1983-fine-dead-moisture.json', import.meta.url).href,
  crownFuel: new URL('../../fuels/anderson-1982.json', import.meta.url).href, // model FM10, for fire in the crowns
});
// The first area of a run by its duration: 3 h = 6 km wide, 24 h = 36 km wide. The number of cells is odd, so that the
// clicked point is the centre of the cell where the fire starts.
const GRIDS = Object.freeze({
  3: { nx: 241, ny: 241, cs: 25 }, 6: { nx: 299, ny: 299, cs: 40 },
  12: { nx: 299, ny: 299, cs: 70 }, 24: { nx: 299, ny: 299, cs: 120 },
});
// The area then grows until the whole fire fits. Most cells of a grown area: fewer on a phone.
const MOST = Object.freeze({ wide: { maxCells: 700_000, maxSide: 1199 }, phone: { maxCells: 360_000, maxSide: 799 } });
const COARSEST_M = 1000; // metres; a run too slow in cells of this size is given up
const LARGE_MAP_MS = 60_000; // the land cover service takes longer to draw a large area
const NEWEST_DAYS_BACK = 2; // the newest satellite pictures are about two days old
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const TERRAIN_3D_ZOOM = 11; // finest height tiles for the 3D shape
const PITCH_3D = 60; // tilt of the map when the 3D view is switched on, degrees
const CREDITS_MS = 5000; // the map credits fold away after this, as the OpenStreetMap attribution guidelines allow
const HINT_MS = 5000; // how long the note on turning the 3D view stays
const AROUND = 5; // cells a side read around a clicked point, enough to fill holes as a run does
const BUDGET_MS = 30_000;
const $ = (id) => document.getElementById(id);
const ml = globalThis.maplibregl;

// A saved list of switched-off series: only strings, at most 40.
function cleanOff(raw) {
  return Array.isArray(raw) ? raw.filter((k) => typeof k === 'string').slice(0, 40) : [];
}

const state = {
  ...placeOf(store.load('tab', null), store.load('subtab', null)), // tab, sub (open subtab or null) and built
  view: 'map',
  ensModel: cleanEnsembleModel(store.load('ensModel', null)), // the model shown in the Ensembles tab (one at a time)
  cmpOn: cleanSelection(store.load('cmpModels', null)), // models shown in the Meteograms tab
  fireOn: cleanFireSelection(store.load('fireModels', null)), // sources shown in the Fire tab (ICON alone at first)
  cnvOff: cleanOff(store.load('cnvOff', [])), // Convection lines switched off by a click on the legend
  sndModel: cleanSoundingModel(store.load('sndModel', null)), sndKind: cleanKind(store.load('sndKind', null)), // the Sounding tab: model and diagram
  wxWide: store.load('wxWide', false) === true, // the weather dock is widened
  weatherModel: cleanWeatherModel(store.load('sim.wmodel', null)), // the model whose weather drives a run
  wxTab: 'ensembles', wxPoint: null, // the weather dock: open tab ('ensembles' or 'fire') and the clicked point
  box: { open: true, minimised: false, docked: true }, // the box of fire numbers over the map
  mapLayer: 'hour', mapValues: false, mapPaths: false, fireOpacity: 0.85, contourMarkers: [], thumbnail: null, // what the map shows of a run
  dicts: {}, lang: 'en', t: (k) => k, theme: 'dark',
  region: null, layers: [], map: null, marker: null,
  point: null, weather: null, weatherCtrl: null,
  worker: null, jobId: 0, running: false, result: null, compare: null, imageUrl: null, choices: null,
  countries: null, terrain: null, tiles: new Map(), terrainCtrl: null, height: null, slope: null, startMarker: null,
  basemap: null, names: true, baseNote: '', menus: null, // the map underneath, the place names over it, a line about it in its menu
  pictureDate: daysAgo(NEWEST_DAYS_BACK), pictureNote: '', pictureCtrl: null, overlays: new Map(), mapReady: false, // overlays: layer id -> layer, of those laid over the basemap
  run: null, // { start, hours } of the last run at this point: the weather table then shows those hours
  fwiClasses: null, fwi: null, // fwiClasses: the region's checked class file; fwi: { result, status, run } of the shown run
  land: null, cover: null, // land: { url, crosswalk, irrigated, stands, getMap }; cover: what is at the clicked point
};

/** boxed: a red warning box, for a fire that cannot start where the point is. */
function setStatus(text, isError = false, boxed = false) {
  const el = $('status');
  el.textContent = text;
  el.classList.toggle('error', isError);
  el.classList.toggle('alert', boxed);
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
  closeBoxes(); // their texts are in the other language
  state.opening.render();
  if (state.fires) state.fires.render();
  if (state.hotspots) state.hotspots.render();
  if (state.perimeters) state.perimeters.render();
  renderMapMenus();
  renderThemeButton();
  setPanel(panelIsOpen());
  renderPointInfo();
  if (state.weather) renderWeather();
  if (state.wxPoint) loadTab();
  if (state.weatherMaps) state.weatherMaps.render();
  renderTabs();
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

// ---------- tabs ----------

/** Opens a tab. The map is the same in all of them; what belongs to another tab leaves it (data-in in index.html, the layers here). */
function showTab(tab, sub) {
  Object.assign(state, placeOf(tab, sub));
  store.save('tab', state.tab);
  store.save('subtab', state.sub);
  document.body.dataset.tab = state.tab;
  document.body.dataset.built = String(state.built);
  renderTabs();
  if (state.menus) state.menus.close();
  closeBoxes();
  if (!state.map) return;
  state.map.resize();
  if (state.weatherMaps) state.weatherMaps.setActive(state.tab === 'vigil');
  if (state.fires) state.fires.setActive(state.tab === 'vigil');
  if (state.hotspots) state.hotspots.setActive(state.tab === 'vigil');
  if (state.perimeters) state.perimeters.setActive(state.tab === 'vigil');
  warnLive();
  showFire();
  if (state.tab !== 'ignis') { removeThumbnail(); return; }
  if (state.view === 'results') showResults();
  if (state.zoomLater) zoomToFire();
}

function renderTabs() {
  const focus = document.activeElement?.dataset.place; // the buttons are made anew: the keyboard stays where it was
  const button = (tab, sub) => {
    const b = el('button', state.t(sub ? `tabs.${tab}_${sub}` : `tabs.${tab}`)), here = tab === state.tab && (!sub || sub === state.sub);
    b.type = 'button';
    b.dataset.place = sub ? `${tab}/${sub}` : tab;
    if (here) b.setAttribute('aria-current', 'page');
    if (!isBuilt(tab, sub)) { b.className = 'off'; b.title = state.t('tabs.off'); }
    b.addEventListener('click', () => { if (!here) showTab(tab, sub); });
    return b;
  };
  $('tabs').replaceChildren(...Object.keys(TABS).map((tab) => button(tab)));
  $('subtabs').replaceChildren(...TABS[state.tab].map((sub) => button(state.tab, sub)));
  $('subtabs').hidden = !TABS[state.tab].length;
  $('tab-about').textContent = state.t(`tabs.${state.tab}_about`);
  $('unbuilt').hidden = state.built;
  $('unbuilt').textContent = state.built ? '' : state.t('tabs.unbuilt', { name: [state.t(`tabs.${state.tab}`), state.sub && state.t(`tabs.${state.tab}_${state.sub}`)].filter(Boolean).join(' / ') });
  if (focus) document.querySelector(`[data-place="${focus}"]`)?.focus();
  $('map').classList.toggle('pointing', toolFor(state.tab) === 'ignition'); // the pointer is a cross where a plain click sets a point
}

/** With the panel closed, a small button on the map says that fire data did not come whole. */
function warnLive() {
  $('live-warning').hidden = state.tab !== 'vigil' || panelIsOpen() || ![state.fires, state.hotspots, state.perimeters].some((x) => x?.trouble());
}

/** One box at a time over the map: of a fire, a hotspot, a building or a perimeter. */
function closeBoxes() {
  if (state.fires) state.fires.close();
  if (state.hotspots) state.hotspots.close();
  if (state.perimeters) state.perimeters.close();
  if (state.building) state.building.close();
}

/** What can be chosen on the map in Vigil: the first one under the pointer wins, the largest come last. */
const things = () => [state.fires, state.hotspots, state.building, state.perimeters];

function clickMap(ev, right) {
  if (state.menus.close()) return; // a click beside an open menu only closes it
  const tool = toolFor(state.tab, { right, touch: ev.originalEvent?.pointerType === 'touch' });
  if (tool === 'thing' || tool === 'thing-or-weather') {
    closeBoxes();
    if (!things().some((x) => x.open(ev)) && tool === 'thing-or-weather') pickWeather(ev.lngLat);
    return;
  }
  closeBoxes();
  if (tool === 'weather') pickWeather(ev.lngLat);
  else if (tool === 'ignition') pickPoint(ev.lngLat);
}

/** In Vigil the pointer becomes a hand over a thing that can be chosen. At most one look for each picture drawn. */
function watchPointer(ev) {
  if (state.looking) return;
  state.looking = true;
  requestAnimationFrame(() => {
    state.looking = false;
    $('map').classList.toggle('over-thing', state.tab === 'vigil' && !state.map.isMoving() && things().some((x) => x.over(ev.point)));
  });
}

/** The sources of the data, the font and the program, in one place. */
function openCredits() {
  const used = state.layers.filter((l) => l.status === 'checked');
  const lines = [...new Set(used.map((l) => l.licence.attribution))].map((text) => el('p', text));
  const link = (key, href) => { const p = el('p'), a = el('a', state.t(key)); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.append(a); return p; };
  const about = el('p', `${state.t('app.simulation_warning')} · ${state.t('app.independent')} ${state.t('app.emergency')}`);
  const again = el('button', state.t('opening.again'));
  again.type = 'button';
  again.addEventListener('click', () => { $('credits').close(); state.opening.open(); });
  $('credits-body').replaceChildren(about,
    el('h3', state.t('credits.maps')), ...lines,
    el('h3', state.t('credits.fires')), el('p', state.t('credits.fires_text')), el('p', state.t('credits.hotspots_text')), link('credits.perimeters_link', 'https://github.com/soraimperial/argus/blob/main/PERIMETERS.md'), link('credits.hotspots_link', 'https://www.earthdata.nasa.gov/data/projects/lance/disclaimer'),
    el('h3', state.t('credits.weather')), el('p', state.t('credits.weather_text')), link('credits.data_link', 'https://github.com/soraimperial/argus/blob/main/DATA.md'),
    el('h3', state.t('credits.program')), el('p', state.t('credits.program_text')), el('p', state.t('sim.sample_note')), el('p', state.t('credits.contacts')), link('credits.code_link', 'https://github.com/soraimperial/argus'), el('p', state.t('credits.font')), again);
  $('credits').showModal();
}

// ---------- map and layers ----------

const NAMES = 'names'; // the place names, a layer of the list without an entry in the layer files
const VECTOR = 'argus-map'; // the source of the Argus map

function buildStyle(layers) {
  const vector = vectorOf(layers), scheme = schemeOf(state.basemap), show = shows(state.basemap, state.names);
  const argus = argusLayers(VECTOR, scheme);
  const seen = (l, on) => ({ ...l, layout: { ...l.layout, visibility: on ? 'visible' : 'none' } });
  // No fading between colours: in 3D the map keeps a picture of the ground made at the start of the fade, with the old colours.
  const style = { version: 8, transition: { duration: 0, delay: 0 }, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': argus.background } }] };
  if (vector) { // its credit line comes with the tiles
    style.glyphs = vector.params.glyphs;
    style.sources[VECTOR] = { type: 'vector', url: vector.url };
    style.sources[BUILT] = buildingTiles();
    style.layers.push(...argus.base.map((l) => seen(l, show.base)));
  }
  const add = (l, type, source, on, paint) => {
    style.sources[l.id] = source;
    style.layers.push(seen({ id: l.id, type, source: l.id, paint }, on));
  };
  for (const { id, layer } of basemaps(layers)) {
    if (layer) add(layer, 'raster', isDated(layer) ? toDatedSource(layer, state.pictureDate) : toRasterSource(layer), id === state.basemap, {});
  }
  const over = (l, type, source) => {
    state.overlays.set(l.id, l);
    add(l, type, source, store.load('layer.' + l.id, false) === true, { [STRENGTH[type]]: strengthOf(l.id, type) });
  };
  for (const l of overlays(layers)) over(l, 'raster', toRasterSource(l));
  // Relief shading goes over the pictures and under the names and the fire.
  for (const l of layers) {
    const src = toReliefSource(l);
    if (src && l.status === 'checked' && l.access.via === 'direct') over(l, 'hillshade', src);
  }
  if (vector) { // over any basemap, photographs too
    const { paint } = argus.buildings;
    style.layers.push(seen({ ...argus.buildings, paint: { ...paint, [STRENGTH['fill-extrusion']]: strengthOf(BUILDINGS, 'fill-extrusion') } }, store.load('layer.' + BUILDINGS, false) === true));
  }
  if (vector) style.layers.push(...argus.names.map((l) => seen(l, show.names)));
  // The 3D view has its own copy of the height tiles, apart from the shading. Nothing is fetched until it is on.
  const relief = state.terrain && toReliefSource(state.terrain);
  // Coarser than the run's own heights: less to draw while turning, and nothing in the results depends on it.
  if (relief) style.sources['terrain-3d'] = { ...relief, maxzoom: TERRAIN_3D_ZOOM };
  return style;
}

// What the opacity slider of a layer changes, and where it starts.
const STRENGTH = { raster: 'raster-opacity', hillshade: 'hillshade-exaggeration', 'fill-extrusion': 'fill-extrusion-opacity' };
function strengthOf(id, type) {
  const saved = store.load('opacity.' + id, null);
  return typeof saved === 'number' && saved >= 0 && saved <= 1 ? saved : { raster: 0.7, hillshade: 0.5, 'fill-extrusion': 0.9 }[type];
}

const setVisible = (id, on) => { if (state.map.getLayer(id)) state.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };
const isVisible = (id) => state.map.getLayoutProperty(id, 'visibility') !== 'none';

/** Puts the chosen basemap on the map: its colours, its names, its picture. */
function drawBasemap() {
  const { background, base, buildings, names } = argusLayers(VECTOR, schemeOf(state.basemap)), show = shows(state.basemap, state.names);
  state.map.setPaintProperty('background', 'background-color', background);
  for (const [list, on] of [[base, show.base], [[buildings], null], [names, show.names]]) { // null: only its colours change
    for (const l of list) {
      if (!state.map.getLayer(l.id)) continue;
      for (const [key, value] of Object.entries(l.paint)) state.map.setPaintProperty(l.id, key, value);
      if (on !== null) setVisible(l.id, on);
    }
  }
  for (const { id, layer } of basemaps(state.layers)) if (layer) setVisible(id, id === state.basemap);
}

function chooseBasemap(id, { save = true, note = '' } = {}) {
  closeBoxes(); // the building may not be drawn on the other map
  state.basemap = id;
  state.baseNote = note;
  if (save) store.save('basemap', id);
  drawBasemap();
  state.fires.restyle();
  state.hotspots.restyle();
  state.perimeters.restyle();
  renderMapMenus();
  const layer = state.layers.find((l) => l.id === id);
  if (layer && isDated(layer)) seekPicture(layer, daysAgo(0), -1); // opens on its newest picture
}

/** The tiles of the Argus map cannot be reached: the street map takes its place until the page is opened again. */
function onMapError(ev) {
  console.warn('Map:', ev && ev.error && ev.error.message);
  if (ev?.sourceId !== VECTOR || state.map.getSource(VECTOR)?.tiles || !shows(state.basemap, false).base) return;
  const other = basemaps(state.layers).find((b) => b.layer);
  if (other) chooseBasemap(other.id, { save: false, note: 'base.failed' });
}

/** The basemap and layers menus. They are made anew, so the keyboard is put back where it was. */
function renderMapMenus() {
  if (!state.mapReady) return;
  const focus = document.activeElement?.dataset.key;
  renderBaseMenu();
  renderLayerMenu();
  if (focus) document.querySelector(`[data-key="${focus}"]`)?.focus();
}

function renderBaseMenu() {
  const parts = [el('h3', state.t('base.title'))];
  for (const { id, layer } of basemaps(state.layers)) {
    const b = el('button', layer ? layer.title[state.lang] : state.t(`base.${id.replace('-', '_')}`), 'choice');
    b.type = 'button';
    b.dataset.key = 'base/' + id;
    b.setAttribute('aria-pressed', String(id === state.basemap));
    b.addEventListener('click', () => { if (id !== state.basemap) chooseBasemap(id); });
    parts.push(b);
    if (id === state.basemap && layer && isDated(layer)) parts.push(dateChoice(layer));
  }
  if (state.baseNote) parts.push(el('p', state.t(state.baseNote), 'muted small'));
  $('base-menu').replaceChildren(...parts);
}

/** Things drawn over the basemap: what is on the map first, then the rest. */
function renderLayerMenu() {
  const row = (id, title) => ({
    id, title, on: isVisible(id), set: (on) => { setVisible(id, on); store.save('layer.' + id, on); }, strength: STRENGTH[state.map.getLayer(id).type],
  });
  const rows = [...state.overlays.values()].map((l) => row(l.id, l.variable === 'elevation' ? state.t('layers.relief') : l.title[state.lang]));
  if (vectorOf(state.layers)) rows.push(row(BUILDINGS, state.t('layers.buildings')));
  if (vectorOf(state.layers) && shows(state.basemap, true).names) {
    rows.push({ id: NAMES, title: state.t('layers.names'), on: state.names, set: (on) => { state.names = on; store.save('names', on); drawBasemap(); } });
  }
  const list = (on) => {
    const ul = el('ul', undefined, 'plain');
    ul.append(...rows.filter((r) => r.on === on).map(layerRow));
    return ul.childElementCount ? [el('h3', state.t(on ? 'layers.on' : 'layers.off')), ul] : [];
  };
  $('layers-menu').replaceChildren(...list(true), ...list(false));
  $('layers-button').setAttribute('aria-pressed', String(rows.some((r) => r.on && r.id !== NAMES)));
}

function layerRow({ id, title, on, set, strength }) {
  const li = el('li'), label = el('label'), box = el('input');
  box.type = 'checkbox';
  box.checked = on;
  box.dataset.key = 'layer/' + id;
  box.addEventListener('change', () => { set(box.checked); renderMapMenus(); });
  label.append(box, ' ', title);
  li.append(label);
  if (on && strength) {
    const slider = el('input');
    Object.assign(slider, { type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(100 * state.map.getPaintProperty(id, strength))) });
    slider.setAttribute('aria-label', state.t('layers.opacity', { name: title }));
    slider.title = slider.getAttribute('aria-label');
    slider.addEventListener('input', () => {
      state.map.setPaintProperty(id, strength, Number(slider.value) / 100);
      store.save('opacity.' + id, Number(slider.value) / 100);
    });
    li.append(slider);
  }
  return li;
}

/** Opens or closes the left panel. The map takes the room by itself. */
function setPanel(open) {
  document.body.dataset.panel = open ? 'open' : 'closed';
  const button = $('panel-toggle');
  button.setAttribute('aria-expanded', String(open));
  button.title = state.t(open ? 'ui.panel_close' : 'ui.panel_open');
  button.setAttribute('aria-label', button.title);
  warnLive();
}
const panelIsOpen = () => document.body.dataset.panel !== 'closed';

/** Tilts the map over the real relief, or lays it flat again, facing north. Pictures and the fire follow the ground. */
function toggle3d() {
  const on = state.view3d.toggle();
  $('view3d').setAttribute('aria-pressed', String(on));
  // Fewer pixels to draw while turning; the screen's own sharpness comes back with the flat map.
  state.map.setPixelRatio(on ? Math.min(1, window.devicePixelRatio) : window.devicePixelRatio);
  flashHint(on);
}

/** Closes the map credits, which stay one click away on their "i" button. Moving the map closes them too. */
function foldCredits(map = $('map')) {
  const open = map.querySelector('.maplibregl-ctrl-attrib.maplibregl-compact-show .maplibregl-ctrl-attrib-button');
  if (open) open.click();
}

/** Ends the first showing of the credits, which a phone gives one line only: from here on the "i" button opens them whole. */
function endFirstCredits() {
  if (!$('map').classList.contains('first-credits')) return;
  foldCredits();
  $('map').classList.remove('first-credits');
}

let hintTimer;
function flashHint(on) {
  clearTimeout(hintTimer);
  $('map-hint').hidden = !on;
  if (on) hintTimer = setTimeout(() => { $('map-hint').hidden = true; }, HINT_MS);
}

// One day of pictures at a time: arrows to the previous or next day that has one for the area on screen.
function dateChoice(layer) {
  const row = el('div', undefined, 'days');
  const input = el('input');
  input.type = 'date';
  input.value = state.pictureDate;
  input.max = daysAgo(0);
  input.addEventListener('change', () => { if (input.value) showPicture(layer, input.value); });
  const arrow = (text, key, step) => {
    const b = el('button', text);
    b.type = 'button';
    b.title = state.t(key);
    b.setAttribute('aria-label', state.t(key));
    b.addEventListener('click', () => seekPicture(layer, shiftDate(state.pictureDate, step), step));
    return b;
  };
  row.append(arrow('◀', 'layers.previous_day', -1), ' ', input, ' ', arrow('▶', 'layers.next_day', 1));
  if (state.pictureNote) row.append(el('div', state.t(state.pictureNote)));
  return row;
}

function showPicture(layer, date) {
  if (state.pictureCtrl) state.pictureCtrl.abort();
  state.pictureNote = '';
  state.pictureDate = date;
  state.map.getSource(layer.id).setTiles(toDatedSource(layer, date).tiles);
  renderMapMenus();
}

async function seekPicture(layer, from, step) {
  if (state.pictureCtrl) state.pictureCtrl.abort();
  const ctrl = new AbortController();
  state.pictureCtrl = ctrl;
  state.pictureNote = 'layers.looking';
  renderMapMenus();
  const b = state.map.getBounds();
  let date = null, note = 'layers.no_picture';
  try {
    date = await findPictureDay({ layer, bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], from, step,
      last: daysAgo(0), signal: ctrl.signal });
  } catch (err) {
    if (ctrl.signal.aborted) return;
    console.warn(err);
    note = 'layers.picture_error';
  }
  if (ctrl.signal.aborted) return;
  if (date) { showPicture(layer, date); return; }
  state.pictureNote = note;
  renderMapMenus();
}

// ---------- point and weather ----------

/** A map marker that is seen in one tab only. */
function markerOf(tab, options) {
  const marker = new ml.Marker(options);
  marker.getElement().dataset.in = tab;
  return marker;
}

async function pickPoint(lngLat) {
  if (state.running) return;
  const lon = lngLat.lng, lat = lngLat.lat;
  state.point = { lon, lat };
  state.weather = null;
  state.run = null;
  enableRun(false);
  $('weather-box').hidden = true;
  if (!state.marker) state.marker = markerOf('ignis', { color: '#ff4d4d' });
  state.marker.setLngLat([lon, lat]).addTo(state.map);
  state.height = null;
  state.slope = null;
  state.cover = null;
  renderPointInfo();
  if (state.weatherCtrl) state.weatherCtrl.abort();
  const ctrl = new AbortController();
  state.weatherCtrl = ctrl;
  showHeight(lon, lat, ctrl.signal);
  showSlope(lon, lat, ctrl.signal);
  showCover(lon, lat, ctrl.signal);
  setStatus(state.t('weather.loading'));
  try {
    const w = await getForecast(lat, lon, { signal: ctrl.signal, model: state.weatherModel });
    if (ctrl.signal.aborted) return;
    state.weather = w;
    renderWeather();
    setStatus(w.filled ? state.t('weather.filled', { n: w.filled }) : '');
    enableRun(true);
    prepareDrought({ lon, lat }, ctrl.signal);
  } catch (err) {
    if (ctrl.signal.aborted) return;
    console.warn(err);
    setStatus(state.t('weather.error'), true);
  }
}

/**
 * Starts the long weather download of the Drought Code while the user chooses the settings; a run joins it or finds its result saved.
 * Not for a point outside the region, nor with the user's own live moisture. A failure is silent here: the run asks again and says so.
 */
function prepareDrought({ lon, lat }, signal) {
  const [west, south, east, north] = state.region?.bbox ?? [];
  if (west === undefined || state.ownLive || lon < west || lon > east || lat < south || lat > north) return;
  askFireWeather(lat, lon, { model: state.weatherModel, signal }).catch((err) => { if (!signal.aborted) console.warn('Drought Code not ready before the run:', err); });
}

// ---------- weather of a point ----------

// Weather tool: charts for the clicked point only; the simulation's point is not touched.
function pickWeather(lngLat) {
  const { lng: lon, lat } = lngLat;
  if (state.ensCtrl) state.ensCtrl.abort();
  const ctrl = new AbortController();
  state.ensCtrl = ctrl;
  state.ens = null; state.fire = null; state.cmp = null; state.cnv = null; state.snd = null; state.wxBusy = {};
  state.wxPoint = { lat, lon };
  if (!state.wxMarker) state.wxMarker = markerOf('vigil', { color: '#2bd4e0' });
  state.wxMarker.setLngLat([lon, lat]).addTo(state.map);
  $('wx-where').textContent = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  $('wx-dock').hidden = false;
  loadTab();
}

function setWxTab(tab) {
  state.wxTab = tab;
  for (const b of document.querySelectorAll('[data-wx-tab]')) b.setAttribute('aria-pressed', String(b.dataset.wxTab === tab));
  $('wx-models').hidden = tab === 'convection';
  if (state.wxPoint) loadTab();
}

// The model buttons: in Ensembles they choose the model of the charts, one at a time (AROME-PT has no ensemble here, so its
// button is hidden); in Meteograms and Fire they switch lines on and off.
function renderModelButtons() {
  const compare = state.wxTab === 'meteograms', fire = state.wxTab === 'fire';
  const have = compare && state.cmp ? state.cmp.data.models : COMPARE_MODELS;
  const fireHave = fireAvailable();
  for (const b of $('wx-models').querySelectorAll('[data-model]')) {
    const m = b.dataset.model;
    b.hidden = state.wxTab === 'sounding' ? !SOUNDING_MODELS.includes(m) : state.wxTab === 'ensembles' && !ENSEMBLE_OF[m];
    if (m === AROME_ID) b.textContent = state.t(fire ? 'fire.model_ipma' : 'cmp.model_ipma_arome'); // the fourth button is AROME-PT in Meteograms, IPMA's own indices in Fire
    if (fire) {
      const id = m === AROME_ID ? IPMA_FIRE_ID : m;
      b.disabled = !fireHave.includes(id);
      b.setAttribute('aria-pressed', String(state.fireOn.includes(id) && !b.disabled));
      continue;
    }
    b.disabled = compare && !have.includes(m);
    b.setAttribute('aria-pressed', String(compare ? state.cmpOn.includes(m) && !b.disabled : m === (state.wxTab === 'sounding' ? state.sndModel : state.ensModel)));
  }
}

function clickModel(m) {
  if (state.wxTab === 'fire') { clickFireSource(m === AROME_ID ? IPMA_FIRE_ID : m); return; }
  if (state.wxTab === 'ensembles') {
    if (!ENSEMBLE_OF[m]) return;
    state.ensModel = m;
    store.save('ensModel', m);
    if (state.wxPoint) loadTab();
    return;
  }
  if (state.wxTab === 'sounding') {
    if (cleanSoundingModel(m) !== m) return;
    state.sndModel = m;
    store.save('sndModel', m);
    if (state.wxPoint) loadTab();
    return;
  }
  if (state.wxTab !== 'meteograms' || !state.cmp) return;
  state.cmpOn = toggleModel(state.cmpOn, m, state.cmp.data.models);
  store.save('cmpModels', state.cmpOn);
  renderCompare();
}

// Locale group of each tab.
const WX_NS = { ensembles: 'ens', fire: 'fire', meteograms: 'cmp', convection: 'cnv', sounding: 'snd' };

// The ensemble of the chosen model, once it has come. state.ens = { model: answer }, one entry for each model asked for this point.
const ensReady = () => state.ens?.[state.ensModel] ?? null;
const sndReady = () => state.snd?.[state.sndModel] ?? null; // the same for the Sounding tab
// What is being loaded: the tab, or in Ensembles and Sounding the tab and its model.
const busyKey = (tab) => (tab === 'ensembles' ? `ensembles ${state.ensModel}` : tab === 'sounding' ? `sounding ${state.sndModel}` : tab);

// Shows the open tab: at once if its data is already here, else after loading it (a tab loads only when opened).
function loadTab() {
  const tab = state.wxTab, ns = WX_NS[tab];
  $('wx-title').textContent = state.t(`${ns}.title`);
  renderModelButtons();
  $('wx-air-credit').hidden = true; $('wx-ipma-credit').hidden = true; $('wx-pir-credit').hidden = true; // the tab's own render shows its credit
  const have = { ensembles: ensReady(), fire: fireReady(), meteograms: state.cmp, convection: state.cnv, sounding: sndReady() }[tab];
  if (have) { ({ ensembles: renderEnsemble, fire: renderFire, meteograms: renderCompare, convection: renderConvection, sounding: renderSounding })[tab](); return; }
  $('wx-charts').replaceChildren();
  $('wx-readout').replaceChildren();
  state.wxCharts = null;
  $('wx-air-credit').hidden = true;
  $('wx-caption').textContent = state.t(`${ns}.loading`);
  const key = busyKey(tab);
  if (state.wxBusy[key]) return;
  state.wxBusy[key] = true;
  ({ ensembles: loadEnsemble, fire: loadFire, meteograms: loadCompare, convection: loadConvection, sounding: loadSounding })[tab](state.wxPoint, state.ensCtrl.signal, state.wxBusy);
}

// The Fire tab object exists as soon as its loading starts; the tab is ready when any part of it has come.
function fireReady() {
  const f = state.fire;
  return f && (f.pir || f.air || Object.keys(fireSeries().series).length) ? f : null;
}

// A failure in a tab never stops the point weather or the simulation.
// An answer that comes after the point was changed (signal aborted) is thrown away, never kept for the new point.
async function loadEnsemble(p, signal, busy) {
  const m = state.ensModel, key = busyKey('ensembles');
  const open = () => state.wxTab === 'ensembles' && state.ensModel === m; // another model may have been chosen meanwhile
  try {
    const data = await askEnsemble(p.lat, p.lon, { model: ENSEMBLE_OF[m], signal });
    if (signal.aborted) return;
    state.ens = { ...state.ens, [m]: data };
    if (open()) renderEnsemble();
  } catch (err) {
    if (signal.aborted) return;
    console.warn(err);
    if (open()) $('wx-caption').textContent = state.t('ens.error');
  } finally { busy[key] = false; }
}

async function loadSounding(p, signal, busy) {
  const m = state.sndModel, key = busyKey('sounding');
  const open = () => state.wxTab === 'sounding' && state.sndModel === m; // another model may have been chosen meanwhile
  try {
    const data = await getSounding(p.lat, p.lon, m, { signal });
    if (signal.aborted) return;
    state.snd = { ...state.snd, [m]: data };
    if (open()) renderSounding();
  } catch (err) {
    if (signal.aborted) return;
    console.warn(err);
    if (open()) $('wx-caption').textContent = state.t('snd.error');
  } finally { busy[key] = false; }
}

let soundingView = null;
function renderSounding() {
  soundingView ??= createSounding({ dom: { charts: $('wx-charts'), readout: $('wx-readout'), caption: $('wx-caption') }, t: (...a) => state.t(...a), lang: () => state.lang,
    kind: () => state.sndKind, setKind: (k) => { state.sndKind = k; store.save('sndKind', k); } });
  state.wxCharts = null; // the hour cursor of the other tabs has nothing to move here
  soundingView.render(sndReady(), state.wxPoint.lat < 0);
}

async function loadCompare(p, signal, busy) {
  try {
    // AROME-PT (IPMA) is an extra: if it fails or is not there, the three models still show.
    const aromeAsk = getArome(p.lat, p.lon, { signal }).catch((err) => { if (!signal.aborted) console.warn('AROME-PT not available:', err); return null; });
    const data = await getModels(p.lat, p.lon, { signal });
    const withArome = addArome(data, await aromeAsk);
    if (signal.aborted) return;
    state.cmp = { data: withArome };
    if (state.wxTab === 'meteograms') renderCompare();
  } catch (err) {
    if (signal.aborted) return;
    console.warn(err);
    if (state.wxTab === 'meteograms') $('wx-caption').textContent = state.t('cmp.error');
  } finally { busy.meteograms = false; }
}

async function loadConvection(p, signal, busy) {
  try {
    const data = await getConvection(p.lat, p.lon, { signal });
    if (signal.aborted) return;
    state.cnv = { data };
    if (state.wxTab === 'convection') renderConvection();
  } catch (err) {
    if (signal.aborted) return;
    console.warn(err);
    if (state.wxTab === 'convection') $('wx-caption').textContent = state.t('cnv.error');
  } finally { busy.convection = false; }
}

// The Fire tab: Argus's FWI driven by the weather of one model at a time (each model its own line), and IPMA's own daily values.
function fireAvailable() {
  const f = state.fire;
  if (!f) return COMPARE_MODELS;
  return [...COMPARE_MODELS, ...(fireSeries().series[IPMA_FIRE_ID] ? [IPMA_FIRE_ID] : [])]; // a model that failed stays: a click asks again
}

async function fetchFireModel(f, m, signal) {
  if (f.windows[m] || f.loading.includes(m) || f.failed.includes(m)) return;
  f.loading.push(m);
  try {
    const { rows } = await askFireWeather(f.p.lat, f.p.lon, { signal, model: m });
    f.windows[m] = fwiWindow(rows, Date.now());
  } catch (err) {
    if (!signal.aborted) { console.warn(`fire weather from ${m} not available:`, err); f.failed.push(m); }
  } finally { f.loading = f.loading.filter((x) => x !== m); }
  refreshFire(f, signal);
}

// Draws the Fire tab again with what has come so far: called after each download, so that nothing waits for the rest.
function refreshFire(f, signal) {
  if (signal.aborted || state.fire !== f || state.wxTab !== 'fire' || !fireReady()) return;
  renderModelButtons();
  renderFire();
}

async function loadFire(p, signal, busy) {
  const f = { p, windows: {}, loading: [], failed: [], air: null, ipmaRaw: null, hdwRaw: null, pir: null };
  state.fire = f;
  try {
    // The air quality and IPMA's indices are extras: if they fail or do not cover the hours, the model lines still show.
    const extra = (name, label, ask) => ask.then((v) => { f[name] = v; if (v) refreshFire(f, signal); })
      .catch((err) => { if (!signal.aborted) console.warn(`${label} not available:`, err); });
    const extras = [
      extra('air', 'air quality', getAir(p.lat, p.lon, { signal })),
      extra('ipmaRaw', 'IPMA fire indices', getFire(p.lat, p.lon, { signal })),
      extra('hdwRaw', 'HDW', getHdw(p.lat, p.lon, { signal })),
      extra('pir', 'rural fire danger', loadPir(p, signal)),
    ];
    const want = state.fireOn.filter((m) => m !== IPMA_FIRE_ID);
    await Promise.all((want.length ? want : [COMPARE_MODELS[2]]).map((m) => fetchFireModel(f, m, signal)));
    if (signal.aborted) return;
    await Promise.all(extras); // each has drawn itself; the report waits for all
    if (!signal.aborted && !fireReady()) throw new Error('nothing came for the Fire tab');
  } catch (err) {
    if (signal.aborted) return;
    console.warn(err);
    if (state.wxTab === 'fire') $('wx-caption').textContent = state.t('fire.error');
  } finally { busy.fire = false; }
}

// A click on a button of the Fire tab: the source goes off or on; a model not yet downloaded is fetched now.
function clickFireSource(id) {
  const f = state.fire;
  if (!f || state.wxTab !== 'fire') return;
  if (f.failed.includes(id)) { // ask again, and leave (or switch) it on
    f.failed = f.failed.filter((m) => m !== id);
    if (!state.fireOn.includes(id)) state.fireOn = toggleFireSource(state.fireOn, id, fireAvailable());
  } else state.fireOn = toggleFireSource(state.fireOn, id, fireAvailable());
  store.save('fireModels', state.fireOn);
  const signal = state.ensCtrl.signal;
  const missing = state.fireOn.filter((m) => m !== IPMA_FIRE_ID && !f.windows[m] && !f.failed.includes(m));
  renderModelButtons();
  renderFire();
  for (const m of missing) fetchFireModel(f, m, signal); // each draws itself when it comes
  if (missing.length) fireCaption(f);
}

// The charts of each tab, one under the other. v = variable; colour index 0 orange, 1 cyan, 2 green; dp = decimals shown.
const WX_CHARTS = [
  { title: 'chart_temp', legend: ['leg_temp', 'leg_dew'], groups: [{ v: 'temperature_2m', dp: 1 }, { v: 'dew_point_2m', dp: 1 }] },
  { title: 'chart_wind', zero: true, legend: ['leg_wind', 'leg_gust'], groups: [{ v: 'wind_speed_10m', dp: 0 }, { v: 'wind_gusts_10m', dp: 0 }] },
  { title: 'chart_pressure', legend: ['leg_pressure'], groups: [{ v: 'pressure_msl', dp: 0 }] },
  { title: 'chart_rain', legend: ['leg_rain_short'], groups: [{ v: 'precipitation', bars: true, colour: 1, dp: 1 }] },
];
// The index charts of the Fire tab: one chart per index, one line per source (colour = source, as in Meteograms). dp = decimals shown.
const FIRE_VARS = [{ v: 'fwi', dp: 1 }, { v: 'isi', dp: 1 }, { v: 'bui', dp: 0 }, { v: 'ffmc', dp: 1 }, { v: 'dmc', dp: 0 }, { v: 'dc', dp: 0 }];
// Only when the air quality came with the fire weather. Carbon monoxide has its own scale at the right edge.
const AIR_CHART = { title: 'chart_air', zero: true, legend: ['leg_pm10', 'leg_pm25', 'leg_co'], groups: [{ v: 'pm10', dp: 0 }, { v: 'pm2_5', dp: 0, colour: 1 }, { v: 'carbon_monoxide', dp: 0, colour: 2, axis: 'right', read: 'read_co' }] };

// The model comparison: one chart per variable, one line per model; the colour tells the model, not the variable.
const CMP_VARS = [
  { v: 'temperature_2m', title: 'chart_temp', short: 'short_temp', dp: 1 },
  { v: 'dew_point_2m', title: 'chart_dew', short: 'short_dew', dp: 1 },
  { v: 'relative_humidity_2m', title: 'chart_rh', short: 'short_rh', dp: 0 },
  { v: 'wind_speed_10m', title: 'chart_wind', short: 'short_wind', dp: 0, zero: true },
  { v: 'wind_gusts_10m', title: 'chart_gust', short: 'short_gust', dp: 0, zero: true },
  { v: 'pressure_msl', title: 'chart_pressure', short: 'short_pressure', dp: 0 },
  { v: 'precipitation', title: 'chart_rain', short: 'short_rain', dp: 1, zero: true },
];

function renderCompare() {
  const d = state.cmp.data;
  const chosen = d.models.filter((m) => state.cmpOn.includes(m));
  const shown = chosen.length ? chosen : d.models;
  const specs = CMP_VARS.map((c) => ({ v: c.v, title: c.title, short: c.short, zero: c.zero, legend: shown.map((m) => `model_${m}`),
    groups: shown.map((m) => ({ v: c.v, model: m, dp: c.dp, colour: ALL_MODELS.indexOf(m) })) }));
  renderModelButtons();
  $('wx-ipma-credit').hidden = !shown.includes(AROME_ID);
  $('wx-ipma-credit').firstElementChild.textContent = state.t('cmp.arome_credit');
  const names = shown.map((m) => state.t(`cmp.model_${m}`)).join(' · ');
  renderCharts(specs, 'cmp', d.time, (g) => ({ values: d.values[g.v][g.model], colour: g.colour }), state.t('cmp.caption', { models: names }));
}

// Convection and clouds. Each key is "<variable>_<model>"; a series the model does not give is left out, and a chart
// with no series at all is not drawn. Colour 0 orange, 1 cyan, 2 green: the model's colour in the CAPE and CIN charts.
const CNV_CHARTS = [
  { title: 'chart_cape', zero: true, keys: [['cape_ecmwf_ifs025', 0, 0], ['cape_ncep_gfs_seamless', 1, 0], ['cape_dwd_icon_seamless', 2, 0]] },
  { title: 'chart_cin', zero: true, keys: [['convective_inhibition_ncep_gfs_seamless', 1, 0], ['convective_inhibition_dwd_icon_seamless', 2, 0]] },
  { title: 'chart_cloud', zero: true, keys: [['cloud_cover_low_ecmwf_ifs025', 0, 0], ['cloud_cover_mid_ecmwf_ifs025', 1, 0], ['cloud_cover_high_ecmwf_ifs025', 2, 0]] },
  { title: 'chart_gfs', keys: [['boundary_layer_height_ncep_gfs_seamless', 0, 0], ['lifted_index_ncep_gfs_seamless', 1, 1, 'right']] },
  { title: 'chart_chaines', zero: true, keys: [['chaines_ecmwf_ifs025', 0, 1], ['chaines_ncep_gfs_seamless', 1, 1], ['chaines_dwd_icon_seamless', 2, 1]] },
];

// A click on a legend name switches that line off or on; the last line of a chart stays.
function toggleSeries(avail, key) {
  const off = state.cnvOff.includes(key);
  if (!off && avail.filter((k) => !state.cnvOff.includes(k)).length < 2) return;
  state.cnvOff = off ? state.cnvOff.filter((k) => k !== key) : [...state.cnvOff, key];
  store.save('cnvOff', state.cnvOff);
  renderConvection();
}

function renderConvection() {
  const d = state.cnv.data;
  const specs = [];
  for (const c of CNV_CHARTS) {
    const all = c.keys.filter(([k]) => d.series[k]);
    if (!all.length) continue;
    const on = all.filter(([k]) => !state.cnvOff.includes(k));
    const keys = on.length ? on : all;
    const avail = all.map(([k]) => k);
    specs.push({ title: c.title, zero: c.zero, legend: keys.map(([k]) => `leg_${k}`),
      groups: keys.map(([k, colour, dp, axis]) => ({ v: k, colour, dp, axis, read: axis === 'right' ? `read_${k}` : undefined })),
      legendAll: all.map(([k, colour]) => ({ key: k, colour, label: `leg_${k}`, off: !keys.some(([x]) => x === k), toggle: () => toggleSeries(avail, k) })) });
  }
  const names = COMPARE_MODELS.filter((m) => Object.keys(d.series).some((k) => k.endsWith(`_${m}`))).map((m) => state.t(`cmp.model_${m}`)).join(' · ');
  renderCharts(specs, 'cnv', d.time, (g) => ({ values: d.series[g.v], colour: g.colour, axis: g.axis }), state.t('cnv.caption', { models: names }));
}

// ---------- report: the values as a CSV file and a page to print ----------

const waitFor = (done, ms = 30000) => new Promise((resolve) => {
  const t0 = Date.now();
  const tick = () => (done() || Date.now() - t0 > ms ? resolve() : setTimeout(tick, 200));
  tick();
});

// A tab loads only when opened, so the report loads the ones not yet opened for this point (and waits for those loading now).
async function loadAllTabs() {
  const p = state.wxPoint, signal = state.ensCtrl.signal;
  const tabs = { ensembles: [ensReady, loadEnsemble], meteograms: [() => state.cmp, loadCompare], fire: [fireReady, loadFire], convection: [() => state.cnv, loadConvection] };
  const jobs = [];
  for (const [tab, [have, load]] of Object.entries(tabs)) {
    const key = busyKey(tab);
    if (state.wxBusy[key]) jobs.push(waitFor(() => !state.wxBusy[key]));
    else if (!have()) { state.wxBusy[key] = true; jobs.push(load(p, signal, state.wxBusy)); }
  }
  await Promise.all(jobs);
}

// Every loaded source of every tab on one table of hours (what was downloaded, not only what is switched on).
function reportTable() {
  const fs = state.fire ? fireSeries() : null;
  const air = fs && state.fire.air ? alignAir(state.fire.air, fs.time) : null;
  const forecast = [
    mergeBlocks(Object.entries(state.ens ?? {}).map(([m, data]) => ensembleBlock(data, m))),
    state.cmp ? modelsBlock(state.cmp.data) : null,
    state.cnv ? convectionBlock(state.cnv.data, COMPARE_MODELS) : null,
  ];
  const all = mergeBlocks([forecast[0], forecast[1], fireBlock(fs, air), forecast[2]]);
  if (!all) return null;
  // Rows start at the first hour of the forecast tabs: the past hours of the Fire tab would leave a block of empty cells.
  const start = forecastStart(forecast);
  const merged = start === null ? all : trimFrom(all, start);
  if (!merged) return null;
  const pir = state.fire && state.fire.pir;
  const block = pir && pir.concelho ? pirBlock(merged.time, pirFor(pir.pir, pir.concelho.dtmn)) : null;
  return block ? mergeBlocks([merged, block]) : merged;
}

async function whileMakingReport(work) {
  if (!state.wxPoint || state.reportBusy) return;
  state.reportBusy = true;
  const buttons = [$('wx-csv'), $('wx-print')];
  for (const b of buttons) b.disabled = true;
  try { await work(); } catch (err) {
    console.warn(err);
    $('wx-caption').textContent = state.t('report.error');
  } finally {
    state.reportBusy = false;
    for (const b of buttons) b.disabled = false;
  }
}

function downloadCsv() {
  return whileMakingReport(async () => {
    await loadAllTabs();
    const table = reportTable();
    if (!table) { $('wx-caption').textContent = state.t('report.nothing'); return; }
    const url = URL.createObjectURL(new Blob([toCsv(table)], { type: 'text/csv;charset=utf-8' }));
    const a = el('a');
    a.href = url;
    a.download = csvFileName(state.wxPoint.lat, state.wxPoint.lon, Date.now());
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
}

// The page to print: the charts of every tab as they are drawn now (sources switched on), the rural fire danger of the
// municipality first, then the credits. It is built in #report, shown only while printing.
function printReport() {
  return whileMakingReport(async () => {
    await loadAllTabs();
    const keep = state.wxTab;
    const root = $('report');
    root.replaceChildren();
    const p = state.wxPoint;
    root.append(el('h1', state.t('report.title')), el('p', state.t('report.point', { lat: p.lat.toFixed(4), lon: p.lon.toFixed(4) }), 'report-meta'),
      el('p', state.t('report.made', { time: new Date().toISOString().slice(0, 16).replace('T', ' ') }), 'report-meta'));
    const sections = [], credits = new Map();
    const tabs = [['meteograms', 'cmp', renderCompare, state.cmp], ['ensembles', 'ens', renderEnsemble, ensReady()],
      ['fire', 'fire', renderFire, state.fire && fireSeries()], ['convection', 'cnv', renderConvection, state.cnv], ['sounding', 'snd', renderSounding, sndReady()]]; // the sounding only when it was opened: one hour of it is printed
    let pirSection = null;
    for (const [tab, ns, render, have] of tabs) {
      if (!have) continue;
      state.wxTab = tab;
      render();
      const box = $('wx-charts').cloneNode(true);
      box.removeAttribute('id');
      for (const x of box.querySelectorAll('.snd-kinds, .snd-controls')) x.remove();
      const pir = box.querySelector('.wx-pir');
      if (pir) { pirSection = pir; pir.remove(); }
      const sec = el('section', undefined, 'report-tab');
      sec.append(el('h2', state.t(`${ns}.title`)), box, el('p', $('wx-caption').textContent, 'muted small'));
      sections.push(sec);
      for (const id of ['wx-air-credit', 'wx-pir-credit', 'wx-ipma-credit']) {
        if (!$(id).hidden) { const c = $(id).cloneNode(true); c.removeAttribute('id'); c.hidden = false; credits.set(c.textContent.trim(), c); } // keyed by text: two tabs may use one element for different credits
      }
    }
    state.wxTab = keep;
    loadTab();
    if (!sections.length) { $('wx-caption').textContent = state.t('report.nothing'); return; }
    if (pirSection) root.append(pirSection);
    root.append(...sections);
    const open = $('wx-dock').querySelector('[data-i18n="weather.credit"]').parentElement.cloneNode(true);
    const credit = el('div', undefined, 'report-credits');
    credit.append(open, ...credits.values(), el('p', state.t('report.note'), 'muted small'),
      el('p', `${state.t('app.simulation_warning')} · ${state.t('app.independent')}`, 'muted small'));
    root.append(credit);
    const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(done, 120000); // if a browser never says the printing is over, the page comes back anyway
    document.body.classList.add('printing');
    window.print();
  });
}

function renderEnsemble() {
  const data = ensReady();
  const caption = [state.t('ens.caption', { model: state.t(`cmp.model_${state.ensModel}`), n: data.count })];
  const when = new Intl.DateTimeFormat(formatLocale(state.lang), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' });
  for (const c of WX_CHARTS) c.groups.forEach((g, i) => { if (data.ends[g.v]) caption.push(state.t('ens.ends', { what: state.t(`ens.${c.legend[i]}`), time: when.format(new Date(data.ends[g.v])) })); });
  renderCharts(WX_CHARTS, 'ens', data.time, (g) => ({ members: data.members[g.v], bars: g.bars, colour: g.colour }), caption.join(' · '));
}

// The series of every loaded source on one time axis (the first loaded model's hours). IPMA's daily values are one more source
// when they came and every index has at least one value.
function fireSeries() {
  const f = state.fire;
  const models = [COMPARE_MODELS[2], COMPARE_MODELS[0], COMPARE_MODELS[1]]; // ICON first
  const first = models.find((m) => f.windows[m]);
  const time = first ? f.windows[first].time : fireHours(Date.now());
  const series = fireSources({ time, models, windows: f.windows, ipmaId: IPMA_FIRE_ID,
    ipma: f.ipmaRaw ? alignFire(f.ipmaRaw, time) : null, hdw: f.hdwRaw ? alignHdw(f.hdwRaw, time) : null });
  return { time, series };
}

// The line under the charts: which models still load or did not answer; otherwise the sources shown.
function fireCaption(f, shown = []) {
  const names = (list) => list.map((m) => state.t(`fire.model_${m}`)).join(' · ');
  const failed = f.failed.filter((m) => state.fireOn.includes(m));
  $('wx-caption').textContent = f.loading.length ? state.t('fire.loading_fwi', { models: names(f.loading) })
    : failed.length ? state.t('fire.busy', { models: names(failed) }) : shown.length ? state.t('fire.caption', { models: names(shown) }) : '';
}

const fireColour = (m) => ALL_MODELS.indexOf(m === IPMA_FIRE_ID ? AROME_ID : m); // IPMA shares the magenta of its AROME-PT line

// Rural fire danger (IPMA's PIR) of the municipality holding the point: an extra of the Fire tab, left out when either
// file cannot be read. The outlines are downloaded once.
async function loadPir(p, signal) {
  try {
    state.concelhos = state.concelhos || loadConcelhos(DATA.concelhos).catch((err) => { state.concelhos = null; throw err; });
    const [pir, index] = await Promise.all([getPir({ signal }), state.concelhos]);
    return { pir, concelho: concelhoAt(index, p.lon, p.lat) };
  } catch (err) {
    if (!signal.aborted) console.warn('rural fire danger not available:', err);
    return null;
  }
}

// The block above the charts: the class of today, tomorrow and the day after, as IPMA gives them for the municipality.
function renderPir() {
  const credit = $('wx-pir-credit');
  credit.hidden = true;
  const f = state.fire;
  if (!f || !f.pir) return;
  const sec = el('section', undefined, 'wx-pir');
  sec.append(el('h3', state.t('fire.pir_title')));
  const { concelho, pir } = f.pir;
  if (!concelho) {
    sec.append(el('p', state.t('fire.pir_outside'), 'muted small'));
  } else {
    sec.append(el('p', state.t('fire.pir_where', { name: concelho.name }), 'small'));
    const when = new Intl.DateTimeFormat(formatLocale(state.lang), { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });
    const row = el('div', undefined, 'pir-days');
    for (const d of pirFor(pir, concelho.dtmn)) {
      const key = pirClassKey(d.cls);
      const chip = el('div', undefined, `pir-day${key ? ` pir${d.cls}` : ''}`);
      chip.append(el('span', when.format(new Date(`${d.date}T00:00:00Z`)), 'pir-date'), el('strong', key ? state.t(`fire.pir_${key}`) : '–'));
      row.append(chip);
    }
    sec.append(row);
  }
  $('wx-charts').prepend(sec);
  credit.hidden = false;
}

function renderFire() {
  const f = state.fire, fs = fireSeries();
  let shown = FIRE_SOURCES.filter((m) => state.fireOn.includes(m) && fs.series[m]);
  if (!shown.length) shown = Object.keys(fs.series).slice(0, 1); // the one chosen is still downloading: keep what is here
  // One chart per index and one for the HDW, each with the sources that have a value for it (IPMA has no HDW; a model's FWI may still be on its way).
  const specs = [...FIRE_VARS, { v: 'hdw', dp: 0 }].map((c) => [c, withValues(shown, fs.series, c.v)]).filter(([, on]) => on.length)
    .map(([c, on]) => ({ title: `chart_${c.v}`, short: `short_${c.v}`, zero: true, v: c.v, legend: on.map((m) => `model_${m}`),
      groups: on.map((m) => ({ v: c.v, model: m, dp: c.dp, colour: fireColour(m), dashed: m === IPMA_FIRE_ID })) }));
  const air = f.air ? alignAir(f.air, fs.time) : null;
  renderCharts(air ? [...specs, AIR_CHART] : specs, 'fire', fs.time,
    (g) => (g.model ? { values: fs.series[g.model][g.v], colour: g.colour, dashed: g.dashed } : { values: air[g.v], colour: g.colour, axis: g.axis }), '');
  if (!specs.length && !air) $('wx-readout').replaceChildren(); // only the danger class so far: no hour to read
  fireCaption(f, withValues(shown, fs.series, 'fwi'));
  $('wx-air-credit').hidden = !air;
  renderPir();
  $('wx-ipma-credit').hidden = !shown.includes(IPMA_FIRE_ID);
  $('wx-ipma-credit').firstElementChild.textContent = state.t('fire.ipma_credit');
}

// specs: charts; ns: locale group of the labels; groupOf: group of a chart spec -> what meteogram.js draws.
function renderCharts(specs, ns, time, groupOf, caption) {
  const box = $('wx-charts');
  box.replaceChildren();
  state.wxCharts = [];
  state.wxTime = time;
  state.wxNs = ns;
  for (const c of specs) {
    const title = state.t(`${ns}.${c.title}`);
    const shape = chartShape(time, c.groups.map(groupOf), { zero: c.zero, now: Date.now() });
    const svg = drawChart(document, shape, title);
    const sec = el('section', undefined, 'wx-chart');
    sec.append(el('h3', title), svg,
      drawLegend(document, c.legendAll
        ? c.legendAll.map((l) => ({ group: l.colour, label: state.t(`${ns}.${l.label}`), off: l.off, onToggle: l.toggle }))
        : c.legend.map((k, i) => ({ group: c.groups[i].colour ?? i, label: state.t(`${ns}.${k}`) }))));
    box.append(sec);
    state.wxCharts.push({ c, shape, svg });
    const move = (ev) => {
      const r = svg.getBoundingClientRect();
      if (r.width > 0) showHour(hourAt(shape, (ev.clientX - r.left) / r.width * shape.width));
    };
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerdown', move);
    svg.addEventListener('pointerleave', () => showHour(idleHour()));
  }
  $('wx-caption').textContent = caption;
  showHour(idleHour());
}

// The hour shown when the pointer is away: the one we are in now, or the first one.
function idleHour() {
  const time = state.wxTime;
  let best = 0;
  for (let i = 1; i < time.length; i++) if (Math.abs(time[i] - Date.now()) < Math.abs(time[best] - Date.now())) best = i;
  return best;
}

// Cursor line on every chart and the values of that hour in the readout above them.
function showHour(i) {
  if (!state.wxCharts || !state.wxTime) return;
  state.wxHour = i;
  const nf = (dp) => new Intl.NumberFormat(formatLocale(state.lang), { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const when = new Intl.DateTimeFormat(formatLocale(state.lang), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' });
  const when1 = `${when.format(new Date(state.wxTime[i]))} UTC`;
  // Charts that have one line per source (Meteograms, Fire) are read as a table: a row per variable, a column per source,
  // coloured like its lines. The others (ensembles, convection, air quality) are read as a list.
  const byModel = state.wxCharts.filter(({ c }) => c.groups[0].model !== undefined);
  const parts = [el('div', when1, 'when')];
  if (byModel.length) {
    const models = [...new Set(byModel.flatMap(({ c }) => c.groups.map((g) => g.model)))]; // a source may be missing from some charts
    const table = el('div', undefined, `grid cmp cols${models.length}`);
    table.append(el('span', ''), ...models.map((m) => el('strong', state.t(`${state.wxNs}.model_${m}`), `c${fireColour(m)}`)));
    for (const { c, shape, svg } of byModel) {
      setCursor(svg, shape, i);
      const f = nf(c.groups[0].dp);
      // One cell per column; a chart that has no line for a source (HDW has none for IPMA) leaves a dash there.
      const reads = readAt(shape, i);
      table.append(el('span', state.t(`${state.wxNs}.${c.short}`), 'muted'), ...models.map((m) => {
        const k = c.groups.findIndex((g) => g.model === m);
        const r = k < 0 ? null : reads[k];
        const cell = el('span', r && Number.isFinite(r.p50) ? f.format(r.p50) : '–', `c${k < 0 ? fireColour(m) : c.groups[k].colour}`);
        if (state.wxNs === 'cmp' && c.v === 'wind_speed_10m' && r && Number.isFinite(r.p50)) addWindDirection(cell, state.cmp.data.values.wind_direction_10m?.[m]?.[i]);
        return cell;
      }));
    }
    parts.push(table);
  }
  const grid = el('div', undefined, state.wxNs === 'fire' ? 'grid row' : 'grid'); // the air quality values of the Fire tab share one line
  for (const { c, shape, svg } of state.wxCharts.filter(({ c: x }) => x.groups[0].model === undefined)) {
    setCursor(svg, shape, i);
    readAt(shape, i).forEach((r, k) => {
      const f = nf(c.groups[k].dp);
      const item = el('div', undefined, 'item');
      item.append(el('span', readName(c, k), 'muted'), el('strong', Number.isFinite(r.p50) ? f.format(r.p50) : '–'));
      if (state.wxNs === 'ens' && Number.isFinite(r.p50)) item.append(el('span', `(${f.format(r.p10)}–${f.format(r.p90)})`, 'muted'));
      if (state.wxNs === 'cnv') { const w = wordFor(c.groups[k].v, r.p50); if (w) item.append(el('span', `(${w})`, 'muted')); }
      grid.append(item);
    });
  }
  if (grid.children.length) parts.push(grid);
  $('wx-readout').replaceChildren(...parts);
}

// The way the wind blows, as an arrow after the speed (the arrow points downwind); the wide dock also gets the compass letters.
function addWindDirection(cell, from) {
  if (!Number.isFinite(from)) return;
  if (state.wxWide) cell.append(` ${compass(from, state.t('weather.compass'))}`);
  const arrow = el('span', '↑', 'wind-arrow');
  arrow.style.transform = `rotate(${Math.round(from + 180)}deg)`;
  cell.append(' ', arrow);
}

// The narrow dock gets short names and words so that no readout line wraps (a wrapping line makes the charts jump when the hour changes);
// the wide dock gets the long ones.
function readName(c, k) {
  const g = c.groups[k];
  if (state.wxNs === 'cnv' && !state.wxWide && g.v.startsWith('chaines_')) return `${state.t('cnv.haines')} ${state.t(`cmp.model_${g.v.slice('chaines_'.length)}`)}`;
  return state.t(`${state.wxNs}.${g.read || c.legend[k]}`);
}

// Convection tab: the word after a number, e.g. "(Stable)". key = "<variable>_<model>".
function wordFor(key, value) {
  const s = state.wxWide ? '' : 'short_';
  if (key.startsWith('chaines_')) { const c = cHainesClass(value); return c ? state.t(`cnv.ch_${s}${c}`) : null; }
  const v = ['cape', 'convective_inhibition', 'lifted_index'].find((x) => key.startsWith(`${x}_`));
  const cls = v && convClass(v, value);
  return cls ? state.t(`cnv.cls_${s}${cls}`) : null;
}

function applyWide() {
  $('wx-dock').classList.toggle('wide', state.wxWide);
  const b = $('wx-wide');
  b.setAttribute('aria-pressed', String(state.wxWide));
  b.title = state.t(state.wxWide ? 'ens.narrow' : 'ens.widen');
  b.setAttribute('aria-label', b.title);
  if (state.map) state.map.resize();
}

function toggleWide() {
  state.wxWide = !state.wxWide;
  store.save('wxWide', state.wxWide);
  applyWide();
  if ((state.wxNs === 'cnv' || state.wxNs === 'cmp') && Number.isInteger(state.wxHour)) showHour(state.wxHour); // names, words and compass letters change with the width
}

function closeWeather() {
  if (state.ensCtrl) state.ensCtrl.abort();
  state.ens = null; state.fire = null; state.cmp = null; state.cnv = null; state.snd = null; state.wxCharts = null; state.wxPoint = null;
  $('wx-dock').hidden = true;
  if (state.wxMarker) state.wxMarker.remove();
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
  $('point-info').textContent = [where, height, slope, coverText()].filter(Boolean).join(' · ');
}

// Class names come from the crosswalk file, in the map's own language (Portuguese).
function coverText() {
  const c = state.cover;
  if (!c) return '';
  if (typeof c === 'string') return state.t('point.cover_' + c);
  if (c.irrigated) return state.t('point.cover_irrigated', { name: c.name });
  const text = c.fuel === null ? state.t('point.cover_no_fuel', { name: c.name }) : state.t('point.cover', { name: c.name, fuel: c.fuel });
  return c.reason ? `${text} (${state.t('point.why_' + c.reason)})` : text;
}

/** Land cover where a fire started at the clicked point would begin: a class, 'outside' or 'error'. */
async function showCover(lon, lat, signal) {
  if (!state.land) return;
  const hours = $('sim-hours').value, { cs } = GRIDS[hours];
  let cover;
  try {
    const { corners } = gridAround(lon, lat, AROUND, AROUND, cs);
    const { cls, classes } = await gridFuel({ getMap: state.land.getMap, land: state.land, corners, nx: AROUND, ny: AROUND, cs, signal });
    const k = cls[(cls.length - 1) / 2];
    cover = k < 0 ? 'outside' : classes[k];
  } catch (err) {
    if (signal.aborted) return;
    console.warn(err);
    cover = 'error';
  }
  if (signal.aborted || $('sim-hours').value !== hours) return; // another point or duration since
  state.cover = cover;
  renderPointInfo();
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

/** Ground height at the clicked point: a number, 'none' (no data there) or 'error'. */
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
    h = 'error';
  }
  if (signal.aborted) return;
  state.height = h;
  renderPointInfo();
}

function renderWeather() {
  const w = state.weather, rows = $('weather-rows');
  rows.replaceChildren();
  // Before a run, the next six hours; after it, every hour the run used.
  const now = currentHourIndex(w.time), i0 = state.run ? state.run.start : now < 0 ? PAST_DAYS * 24 : now; // never the days before today
  const shown = state.run ? state.run.hours : 6;
  $('weather-model').textContent = state.t('weather.model', { name: state.t(`cmp.model_${state.weatherModel}`) });
  const fmt = new Intl.DateTimeFormat(formatLocale(state.lang), { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (let i = i0; i < Math.min(w.time.length, i0 + shown); i++) {
    const tr = el('tr');
    const wind = el('td', `${Math.round(w.speed[i])} ${compass(w.wdir[i], state.t('weather.compass'))}`);
    wind.append(windArrow(w.wdir[i]));
    tr.append(
      el('td', fmt.format(new Date(w.time[i]))),
      wind,
      el('td', `${Math.round(w.rh[i])}%`),
      el('td', `${Math.round(w.temp[i])}°`),
    );
    rows.append(tr);
  }
  $('weather-box').hidden = false;
}

// The forecast gives where the wind comes from; the arrow points where it blows to (north is up, as on the map).
function windArrow(fromDeg) {
  const arrow = el('span', '↑', 'wind-arrow');
  arrow.style.transform = `rotate(${(fromDeg + 180) % 360}deg)`;
  arrow.setAttribute('aria-hidden', 'true');
  return arrow;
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

/** The compass points of the wind list, in the page's language. */
function nameWindPoints() {
  for (const o of $('wind-from').options) o.textContent = compass(Number(o.value), state.t('weather.compass'));
}

function renderChoiceNotes() {
  nameWindPoints();
  if (state.choices) {
    const { live } = state.choices.scenarios, base = live[LIVE_BASE], green = typedLive();
    $('live-source').textContent = currentMode() === 'argus' ? state.t('sim.dead_auto') : state.t('sim.live_standard', base);
    $('live-source').title = state.t('sim.live_auto_note', base);
    for (const b of $('live-presets').children) {
      const sc = live[b.value];
      b.title = state.t('sim.live_values', sc);
      b.setAttribute('aria-pressed', String(OWN_LIVE.keys.every((k) => Number(green[k]) === sc[k])));
    }
    const typed = typedDead();
    for (const b of $('dead-presets').children) {
      const sc = state.choices.scenarios.dead[b.value];
      b.title = state.t('sim.dead_values', sc);
      b.setAttribute('aria-pressed', String(OWN_DEAD.keys.every((k) => Number(typed[k]) === sc[k])));
    }
  }
}

const typedLive = () => Object.fromEntries(OWN_LIVE.keys.map((k) => [k, $('live-' + k).value]));
const typeLive = (values) => { for (const k of OWN_LIVE.keys) $('live-' + k).value = String(values[k]); };
const typedDead = () => Object.fromEntries(OWN_DEAD.keys.map((k) => [k, $('dead-' + k).value]));
const typeDead = (values) => { for (const k of OWN_DEAD.keys) $('dead-' + k).value = String(values[k]); };

/** Dead fuel moisture from the weather (false) or from the three boxes (true). Every visit starts with the weather. */
function setOwnDead(own) {
  state.ownDead = own;
  $('dead-auto').hidden = own;
  $('dead-own').hidden = !own;
  $('dead-open').setAttribute('aria-expanded', String(own));
  renderChoiceNotes();
}

/** The same for live fuel moisture and its two boxes. */
function setOwnLive(own) {
  state.ownLive = own;
  $('live-auto').hidden = own;
  $('live-own').hidden = !own;
  $('live-open').setAttribute('aria-expanded', String(own));
  renderChoiceNotes();
}

const typedWind = () => ({ speed: $('wind-speed').value, from: $('wind-from').value });

/** Wind from the forecast (false) or from the two boxes (true), like the moisture. Empty boxes start with the forecast of this hour. */
function setOwnWind(own) {
  state.ownWind = own;
  $('wind-auto').hidden = own;
  $('wind-own').hidden = !own;
  $('wind-open').setAttribute('aria-expanded', String(own));
  const w = state.weather, i = w ? currentHourIndex(w.time) : -1;
  if (own && $('wind-speed').value === '' && i >= 0) {
    $('wind-speed').value = String(Math.round(w.speed[i]));
    $('wind-from').value = String(nearestPoint(w.wdir[i]));
  }
}

function fillWind() {
  for (let k = 0; k < OWN_WIND.points; k++) {
    const o = el('option');
    o.value = String(k * 360 / OWN_WIND.points);
    $('wind-from').append(o);
  }
  const saved = ownWind(store.load('sim.own_wind', null));
  if (saved) {
    $('wind-speed').value = String(saved.speed);
    $('wind-from').value = String(nearestPoint(saved.from));
  }
  nameWindPoints();
}

const typedQuiet = () => ({ from: $('quiet-from').value, to: $('quiet-to').value });

/** The hours of the day in the two lists. No hours are suggested; those of an earlier run come back, but the box starts empty. */
function fillQuiet() {
  const saved = ownQuiet(store.load('sim.own_quiet', null));
  for (const key of ['from', 'to']) {
    const list = $('quiet-' + key);
    for (let h = 0; h < 24; h++) {
      const o = el('option', clockHour(h));
      o.value = String(h);
      list.append(o);
    }
    if (saved) list.value = String(saved[key]);
  }
}

function fillChoices() {
  const { dead, live } = state.choices.scenarios;
  for (const key of ['L1', 'L2', 'L3', 'L4']) {
    const b = el('button', key);
    b.type = 'button';
    b.value = key;
    b.addEventListener('click', () => { typeLive(live[key]); renderChoiceNotes(); });
    $('live-presets').append(b);
  }
  typeLive(ownLive(store.load('sim.own_live', null)) ?? live[LIVE_BASE]);
  for (const key of ['D1', 'D2', 'D3', 'D4']) {
    const b = el('button', key);
    b.type = 'button';
    b.value = key;
    b.addEventListener('click', () => { typeDead(dead[key]); renderChoiceNotes(); });
    $('dead-presets').append(b);
  }
  typeDead(ownDead(store.load('sim.own_dead', null)) ?? dead.D2);
  renderChoiceNotes();
}

/** Weather of several places for a run, or null if it cannot be had: the run then uses one point and says so. Kept for the next run of the same hour. */
async function weatherAt(places, hour, signal) {
  const model = state.weatherModel;
  const key = JSON.stringify([model, hour, places.map((p) => [p.latitude.toFixed(4), p.longitude.toFixed(4)])]);
  if (state.heights?.key === key) return state.heights.list;
  try {
    const list = await getForecasts(places, { signal, model });
    state.heights = { key, list };
    return list;
  } catch (err) {
    if (!signal.aborted) console.warn(err);
    return null;
  }
}

function enableRun(on) {
  for (const id of ['sim-run', 'sim-compare']) $(id).disabled = !on;
}

/** Simulates the fire in each of the modes given, one after the other, with the same ground and weather. */
async function runSimulation(modes) {
  if (state.running || !state.point || !state.weather) return;
  if (!state.choices) { setStatus(state.t('sim.data_error', { detail: state.dataError || '' }), true); return; }
  if (!state.terrain) { setStatus(state.t('sim.terrain_error'), true); return; }
  if (!state.land) { setStatus(state.t('sim.landcover_error'), true); return; }
  // Far from the region nothing is fetched: there is no land cover map to ask for.
  const [west, south, east, north] = state.region.bbox;
  if (state.point.lon < west || state.point.lon > east || state.point.lat < south || state.point.lat > north) {
    setStatus('');
    showOutside(state.point);
    return;
  }
  const hours = Number($('sim-hours').value);
  const w = state.weather, i0 = currentHourIndex(w.time);
  const size = GRIDS[hours];
  if (!size || i0 < 0 || i0 + hours > w.time.length) { setStatus(state.t('sim.no_weather'), true); return; }
  const own = state.ownDead ? ownDead(typedDead()) : null;
  if (state.ownDead && !own) { setStatus(state.t('sim.dead_bad', OWN_DEAD), true); return; }
  const wind = state.ownWind ? ownWind(typedWind()) : null;
  if (state.ownWind && !wind) { setStatus(state.t('sim.wind_bad', OWN_WIND), true); return; }
  const live = state.ownLive ? ownLive(typedLive()) : LIVE_FROM_WEATHER;
  if (!live) { setStatus(state.t('sim.live_bad', OWN_LIVE), true); return; }
  const quiet = $('quiet-on').checked ? ownQuiet(typedQuiet()) : null;
  if ($('quiet-on').checked && !quiet) { setStatus(state.t('sim.quiet_bad'), true); return; }
  const choice = { mode: modes.includes('argus') ? 'argus' : modes[0], dead: own ?? FROM_WEATHER, live, hours, wind, quiet };
  state.run = { start: i0, hours };
  renderWeather();
  if (state.ownLive) store.save('sim.own_live', live);
  if (own) store.save('sim.own_dead', own);
  if (wind) store.save('sim.own_wind', wind);
  if (quiet) store.save('sim.own_quiet', quiet);
  await simulateArea({ modes, choice, model: state.weatherModel, w, i0, hours, point: state.point }, firstArea(size));
}

/** One run of a plan on an area. Where the fire reaches a side, onWorkerMessage calls it again with a larger area: a cut fire is never shown. */
async function simulateArea(plan, area) {
  const { modes, choice, w, i0, hours, point } = plan;
  let grid;
  try {
    grid = gridOf(point.lon, point.lat, area);
  } catch {
    finishRun();
    setStatus(state.t('sim.too_far_north'), true);
    return;
  }
  const { nx, ny, cs } = grid;
  state.jobId += 1;
  const job = state.jobId;
  state.running = true;
  enableRun(false);
  $('sim-cancel').hidden = false;
  const km = Math.round(Math.max(nx, ny) * cs / 1000);
  setStatus(state.t(plan.grown ? 'sim.growing' : 'sim.loading_terrain', { km }));
  state.terrainCtrl = new AbortController();
  const { signal } = state.terrainCtrl;
  // Heights and land cover are fetched together; the first failure says which one is missing.
  const failed = (key) => (err) => { err.messageKey = key; throw err; };
  let terrain, land;
  try {
    [terrain, land] = await Promise.all([
      gridElevation({ template: state.terrain.url, corners: grid.corners, nx, ny, z: zoomFor(cs, point.lat), cache: state.tiles, signal })
        .catch(failed('sim.terrain_error')),
      gridFuel({ getMap: state.land.getMap, land: state.land, corners: grid.corners, nx, ny, cs, signal, ...(plan.grown && { timeoutMs: LARGE_MAP_MS }) }).catch(failed('sim.landcover_error')),
    ]);
  } catch (err) {
    if (job !== state.jobId) return; // cancelled
    console.warn(err);
    finishRun();
    setStatus(state.t(err.messageKey), true);
    return;
  }
  if (job !== state.jobId) return;
  const centre = grid.centreCell[1] * nx + grid.centreCell[0];
  if (terrain.noData[centre]) {
    finishRun();
    if (land.cls[centre] < 0) showOutside(point);
    else setStatus(state.t('sim.no_height_here'), true);
    return;
  }
  // In larger cells the start could fall on ground that does not burn: it keeps the class of the first, finest area.
  if (plan.startClass === undefined) plan.startClass = land.classes[land.cls[centre]] ?? null;
  else if (plan.startClass) land.cls[centre] = sameGround(plan.startClass, land.classes);
  const landcover = { cls: land.cls, classes: land.classes, group: REGION, stands: state.land.stands };
  const other = heightPlaces({ choice, choices: state.choices, grid: { nx, ny, centreCell: grid.centreCell, corners: grid.corners }, terrain, landcover, pointM: w.elevation });
  let heights = null;
  if (other.length) { // the fire's own point goes along, so that every place comes from the same run of the model
    setStatus(state.t('sim.loading_heights'));
    heights = await weatherAt([{ latitude: point.lat, longitude: point.lon }, ...other], w.time[i0], signal);
    if (job !== state.jobId) return; // cancelled
  }
  if (plan.fwiRows === undefined && choice.live === LIVE_FROM_WEATHER && modes.includes('argus')) {
    setStatus(state.t('sim.loading_drought'));
    try {
      plan.fwiRows = (await askFireWeather(point.lat, point.lon, { model: plan.model, signal })).rows;
    } catch (err) {
      console.warn('Drought Code not available:', err);
      plan.fwiRows = null; // the run uses the scenario and says so
    }
    if (job !== state.jobId) return; // cancelled
  }
  let jobs;
  try {
    jobs = modes.map((mode) => buildJob({ choice: { ...choice, mode }, choices: state.choices, grid: { nx, ny, cs, centreCell: grid.centreCell }, terrain, weather: w, startIndex: i0,
      landcover, heights, droughtCode: droughtCodeAt(plan.fwiRows, w.time[i0]),
      place: { latitude: point.lat, longitude: point.lon } }));
  } catch (err) {
    finishRun();
    if (err.code === 'OUTSIDE_MAP') showOutside(point);
    else if (err.code === 'NO_FUEL') setStatus(state.t('sim.no_fuel_here'), false, true);
    else if (err.code === 'ALL_QUIET') setStatus(state.t('sim.quiet_all'), true);
    else if (err.code === 'NO_MOISTURE_WEATHER') setStatus(state.t('sim.no_moisture_weather'), true);
    else setStatus(state.t('engine.error.INVALID_INPUT', { detail: err.message }), true);
    return;
  }
  const run = { grid, rh: w.rh.slice(i0, i0 + hours), temp: w.temp.slice(i0, i0 + hours), hours, nx, ny, cs, start: w.time[i0], origin: point, noHeight: terrain.missing, noIrrigation: land.noIrrigation, fuelFrom: land.from, fuelMapFailed: land.mapFailed, quietHours: choice.quiet };
  state.pending = { plan, area, done: [], queue: jobs.map((args) => ({
    args: { ...args, budgetMs: BUDGET_MS, details: true },
    run: { ...run, mode: args.mode, heightsFailed: args.mode === 'argus' && other.length > 0 && !heights, moisture: args.moisture, moistureNotes: args.moistureNotes, liveNotes: args.liveNotes, wind: args.weather },
  })) };
  startNext();
}

/** Sends the next waiting run to the worker. */
function startNext() {
  const { queue, done } = state.pending;
  const { args } = queue[done.length];
  if (!state.worker) state.worker = newWorker();
  setStatus(queue.length > 1 ? state.t('sim.running_mode', { mode: state.t('sim.mode_' + args.mode), n: done.length + 1 }) : state.t('sim.running'));
  state.worker.postMessage({ id: state.jobId, kind: 'rothermel', args });
}

/** Says why there is no fire where the point is outside the land cover map, naming the people of the country. */
async function showOutside(point) {
  const job = state.jobId;
  let key = 'sim.outside_map', values;
  try {
    if (!state.countries) {
      const data = await fetchJson(new URL('../../regions/world/countries.geojson', import.meta.url).href, { timeoutMs: 15000 });
      const problems = checkCountries(data);
      if (problems.length) throw new Error(problems[0]);
      state.countries = data;
    }
    const place = placeAt(state.countries, point.lon, point.lat);
    if (place === 'sea') key = 'sim.outside_sea';
    else if (place === 'islands') key = 'sim.outside_islands';
    else if (place !== 'mainland' && state.dicts.en.people[place]) {
      key = 'sim.outside_country';
      values = { people: state.t('people.' + place) };
    }
  } catch (err) {
    console.warn(err); // the general line still says why
  }
  if (state.point === point && state.jobId === job && !state.running) setStatus(state.t(key, values), false, true);
}

function finishRun() {
  state.running = false;
  enableRun(Boolean(state.weather));
  $('sim-cancel').hidden = true;
}

function onWorkerMessage(e) {
  const msg = e.data;
  if (!msg || msg.id !== state.jobId) return; // an old, cancelled job
  const { plan, area, queue, done } = state.pending;
  const { run } = queue[done.length];
  if (!msg.ok && msg.code === 'TIMEOUT' && area.cs < COARSEST_M) {
    simulateArea({ ...plan, grown: true }, coarserArea(area));
    return;
  }
  if (!msg.ok) {
    finishRun();
    setStatus(state.t('engine.error.' + msg.code, { detail: msg.detail }), true);
    return;
  }
  if (!isRunResult(msg.result, run.nx * run.ny)) {
    finishRun();
    state.worker.terminate();
    state.worker = null;
    setStatus(state.t('sim.old_files'), true);
    return;
  }
  const larger = grownArea({ area, T: msg.result.T, minutes: plan.hours * 60, lon: plan.point.lon, lat: plan.point.lat, bbox: state.region.bbox,
    ...(matchMedia('(max-width: 760px)').matches ? MOST.phone : MOST.wide) });
  if (larger) { // both modes of a comparison start again, on the same ground
    simulateArea({ ...plan, grown: true }, larger);
    return;
  }
  done.push({ ...run, ...msg.result });
  if (done.length < queue.length) { startNext(); return; }
  finishRun();
  state.pending = null;
  state.result = done[0];
  state.compare = done.length > 1 ? { runs: Object.fromEntries(done.map((r) => [r.mode, r])), on: { argus: true, reference: true } } : null;
  startFwi(state.result, plan.fwiRows);
  markStart();
  Object.assign(state.box, { open: true, minimised: matchMedia('(max-width: 760px)').matches });
  setStatus(state.box.minimised ? shortNotes() : ''); // an open box says it itself
  renderResult();
  zoomToFire();
}

/**
 * Asks for the weather since the season start at the run's place (saved in the browser, so later runs are quick) and
 * works out the run's Fire Weather Index. known: those rows, when the run already asked for them. A newer run makes an older answer useless, so it is dropped.
 */
async function startFwi(r, known) {
  if (!state.fwiClasses) { state.fwi = null; return; }
  const mine = { result: r, status: 'loading', run: null };
  state.fwi = mine;
  try {
    const rows = known ?? (await askFireWeather(r.origin.lat, r.origin.lon, { model: state.weatherModel })).rows;
    mine.run = fwiOfRun(state.fwiClasses.classes, rows, r.start, r.hours);
    mine.status = 'ok';
  } catch (err) {
    console.warn('Fire Weather Index not available:', err);
    mine.status = 'failed';
  }
  if (state.fwi === mine && state.view === 'results') showResults();
}

/** The two runs of a comparison while both are on the map, or null. */
const bothShown = () => (state.compare && COMPARED.every((mode) => state.compare.on[mode]) ? state.compare.runs : null);

/** What a person must know before reading the numbers on the page: of the run, or of both runs of a comparison. */
function notesNow(t = state.t) {
  if (!state.compare) return runNotes(state.result, t);
  const { runs } = state.compare;
  return joinNotes(Object.fromEntries(COMPARED.map((mode) => [mode, runNotes(runs[mode], t)])), (mode) => state.t('sim.mode_' + mode));
}

/** The same in a few words each, for the box and the panel; the results page has the whole sentences. */
const shortNotes = () => notesNow((key, values) => state.t(key + '_short', values)).join(' · ');

/** Shows or hides one mode of the comparison on the map. The last one cannot be hidden. */
function showMode(mode, on) {
  if (!state.compare) return;
  state.compare.on[mode] = on;
  const shown = COMPARED.filter((m) => state.compare.on[m]);
  if (!shown.length) { state.compare.on[mode] = true; return; }
  state.result = state.compare.runs[shown[0]];
  renderResult();
}

/** A blue marker where the shown fire started; it stays while other points are clicked. */
function markStart() {
  const { lon, lat } = state.result.origin;
  if (!state.startMarker) state.startMarker = markerOf('ignis', { color: '#2563eb', opacityWhenCovered: '1' });
  state.startMarker.setLngLat([lon, lat]).addTo(state.map);
}

/** South west and north east corners of the burnt area (of both fires in a comparison), or null. */
function fireBounds(r) {
  const box = state.compare ? boundsOfBoth(state.compare.runs) : burntBounds(r.T, r.nx, r.ny);
  if (!box) return null;
  const [[west, north], [east], [, south]] = r.grid.corners;
  const lon = (x) => west + (x / r.nx) * (east - west);
  const lat = (y) => north - (y / r.ny) * (north - south);
  return [[lon(box.x0), lat(box.y1 + 1)], [lon(box.x1 + 1), lat(box.y0)]];
}

/** Zooms the map to the burnt area, with some room around it. */
function zoomToFire() {
  state.zoomLater = state.tab !== 'ignis'; // the run ended while another tab was open: the map stays put until Ignis opens
  if (state.zoomLater) return;
  const bounds = fireBounds(state.result);
  if (!bounds) return;
  state.map.fitBounds(bounds, { padding: { top: 60, right: 60, bottom: 60, left: 60 + boxCover() }, maxZoom: 15, duration: 600, bearing: state.map.getBearing(), freezeElevation: true });
}

/** Width of the map hidden behind the docked box, so the fire is not framed under it; 0 on a narrow map. */
function boxCover() {
  const box = $('fire-box');
  if (box.hidden || !state.box.docked || box.parentElement.clientWidth < 2 * box.offsetWidth) return 0;
  return box.offsetLeft + box.offsetWidth;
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
  renderMap();
  const nf = new Intl.NumberFormat(formatLocale(state.lang), { maximumFractionDigits: 1 });
  const area = burntAreaPerHour(r.T, r.hours, r.cs);
  const { compare } = state;
  $('compare-modes').hidden = $('compare-numbers').hidden = !compare;
  $('single-numbers').hidden = Boolean(compare);
  if (compare) renderBothRuns(compare, nf);
  else {
    renderBehaviour(r);
    renderSectors(r);
  }
  if (!compare) $('box-summary').textContent = state.t('sim.summary', {
    ha: nf.format(area[r.hours - 1]), km: nf.format(perimeterMetres(r.T, r.nx, r.ny, r.cs) / 1000), h: r.hours,
  });
  const notes = notesNow();
  $('box-notes').textContent = shortNotes();
  $('box-notes').title = notes.join('\n');
  $('box-notes').hidden = !notes.length;
  renderBox();
  $('view-results').disabled = false;
}

/** The box of a comparison: which modes are on the map, and the numbers of both. */
function renderBothRuns({ runs, on }, nf) {
  const shown = COMPARED.filter((mode) => on[mode]);
  for (const mode of COMPARED) {
    const box = $(`show-${mode}`);
    box.checked = on[mode];
    box.disabled = shown.length === 1 && on[mode];
    $(`mark-${mode}`).replaceChildren(modeMark(mode));
  }
  $('behaviour-title').textContent = state.t('compare.title');
  const ha = Object.fromEntries(COMPARED.map((mode) => [mode, nf.format(burntAreaPerHour(runs[mode].T, runs[mode].hours, runs[mode].cs)[runs[mode].hours - 1])]));
  $('box-summary').textContent = state.t('compare.summary', { h: runs.argus.hours, ...ha });
  renderCompareBox($('compare-numbers'), runs, { t: state.t, lang: state.lang });
}

/** The picture on the map and its key: the chosen layer of the run, or the ground of both runs. */
function pictureNow(tools) {
  const runs = bothShown();
  if (!runs) return layerPicture(state.result, state.mapLayer, tools);
  const only = COMPARED.map((mode) => [MODE_COLOURS[mode], state.t('compare.only', { mode: state.t('sim.mode_' + mode) })]);
  return { px: groundPixels(runs), key: [[BOTH_COLOUR, state.t('compare.both')], ...only] };
}

/** What the map shows of the fire, in words. */
function pictureTitle() {
  if (bothShown()) return state.t('compare.map_title', { h: state.result.hours });
  const layer = `${state.t('map.shows')}: ${state.t('map.layer_' + state.mapLayer)}`;
  return state.compare ? `${state.t('sim.mode_' + state.result.mode)} · ${layer}` : layer;
}

/** Draws the chosen layer of the run on the map, with its title, key and contour values. */
function renderMap() {
  const r = state.result;
  const tools = { t: state.t, lang: state.lang };
  $('map-layer').replaceChildren(...MAP_LAYERS.map((id) => new Option(state.t('map.layer_' + id), id, false, id === state.mapLayer)));
  $('map-values').checked = state.mapValues;
  $('map-paths').checked = state.mapPaths;
  $('layer-tools').hidden = Boolean(bothShown());
  const { px, key } = pictureNow(tools);
  drawOverlay(px, r.nx, r.ny, r.grid.corners);
  fillKey($('legend'), mapKey(key));
  fillKey($('map-title-legend'), mapKey(key));
  $('map-title-text').textContent = pictureTitle();
  drawMapValues();
}

/** Contour lines and values. They need the fire picture's layer to exist, so that they are drawn over it. */
function drawMapValues() {
  if (!state.map.getLayer('sim')) return; // drawOverlay calls again once it has added the layer
  const both = bothShown(); // the hour lines and routes belong to one run
  drawPaths(state.map, state.result, state.mapPaths && !both);
  drawContours({ map: state.map, ml, markers: state.contourMarkers }, state.result, state.mapLayer, state.mapValues && !both,
    { t: state.t, lang: state.lang });
  drawEdges(state.map, both);
  showFire();
}

/** The simulated fire is on the map in Ignis only. */
function showFire() {
  const visibility = state.tab === 'ignis' ? 'visible' : 'none';
  for (const id of FIRE_LAYERS) if (state.map.getLayer(id)) state.map.setLayoutProperty(id, 'visibility', visibility);
}

/** Switches between the map and the results of the last run. */
function setView(view) {
  state.view = view;
  $('view-map').setAttribute('aria-pressed', String(view === 'map'));
  $('view-results').setAttribute('aria-pressed', String(view === 'results'));
  $('results').hidden = view !== 'results';
  if (view === 'results') showResults();
  else removeThumbnail();
}

function removeThumbnail() {
  if (state.thumbnail) state.thumbnail.remove();
  state.thumbnail = null;
}

/** The results view, with a small map of the fire so that it is clear which run the numbers belong to. */
function showResults() {
  const r = state.result;
  if (state.tab !== 'ignis') return; // drawn when the tab opens
  removeThumbnail();
  const picture = el('div'), where = el('div', undefined, 'fire-crop'), key = el('div', undefined, 'legend');
  picture.append(where, el('p', `${pictureTitle()}. ${state.t('results.north_up')}`, 'muted small'), key);
  fillKey(key, mapKey(pictureNow({ t: state.t, lang: state.lang }).key));
  const fwi = state.fwi && (state.compare || state.fwi.result === r) && state.fwiClasses ? { classes: state.fwiClasses.classes, status: state.fwi.status, run: state.fwi.run } : null;
  const parts = { t: state.t, lang: state.lang, picture, notes: notesNow(), fwi };
  if (state.compare) renderComparison($('results'), state.compare.runs, parts);
  else renderResults($('results'), r, parts);
  const bounds = fireBounds(r);
  if (!bounds) return;
  state.thumbnail = fireThumbnail({ map: state.map, ml, into: where, bounds, start: [r.origin.lon, r.origin.lat], url: state.imageUrl, corners: r.grid.corners });
  // Closed from the start on this small picture: the main map has already shown the same credits.
  state.thumbnail.once('load', () => {
    foldCredits(where);
    where.classList.add('folded');
  });
}

/** The key of the map layer, with the travel paths when they are drawn. */
function mapKey(key) {
  return state.mapPaths && !bothShown() ? [...key, [PATH_COLOUR, state.t('map.paths'), true]] : key;
}

/** The head, flanks and back of the edge at the end of the run. */
function renderSectors(r) {
  const rows = $('sector-rows');
  rows.replaceChildren();
  const { parts } = edgeSummary(r, r.nx, r.ny, r.cs);
  const fmt = (v, digits) => new Intl.NumberFormat(formatLocale(state.lang), { maximumFractionDigits: digits }).format(v);
  for (const key of PARTS) {
    const p = parts[key];
    const tr = el('tr');
    tr.append(el('td', state.t('sim.sector_' + key)),
      ...[['metres', 1, 1000], ['rate', 1, 1], ['flame', 1, 1], ['intensity', 0, 1]].map(([k, digits, per]) => el('td', p ? fmt(p[k] / per, digits) : '–')));
    rows.append(tr);
  }
}

/** Shows the box of fire numbers as the person left it: open, minimised, docked in the corner or moved. */
function renderBox() {
  const { open, minimised, docked } = state.box;
  const box = $('fire-box');
  box.hidden = !open || !state.result;
  $('box-show').hidden = open || !state.result;
  // The map always says what it shows; it carries the key too when the box, which has one, is not showing it.
  $('map-title').hidden = !state.result;
  $('map-title-legend').hidden = open && !minimised;
  box.classList.toggle('docked', docked);
  box.classList.toggle('minimised', minimised);
  if (docked) { box.style.left = ''; box.style.top = ''; }
  $('box-body').hidden = minimised;
  $('box-min').textContent = minimised ? '+' : '–';
  $('box-min').title = state.t(minimised ? 'sim.box_expand' : 'sim.box_minimise');
  $('box-dock').textContent = state.t(docked ? 'sim.box_undock' : 'sim.box_dock');
}

/** Puts an undocked box at x, y, kept inside the map. */
function moveBox(x, y) {
  const box = $('fire-box'), area = box.parentElement;
  const keep = (v, max) => Math.max(0, Math.min(v, max));
  box.style.left = `${keep(x, area.clientWidth - box.offsetWidth)}px`;
  box.style.top = `${keep(y, area.clientHeight - box.offsetHeight)}px`;
}

function setUpBox() {
  const box = $('fire-box'), head = $('box-head');
  const change = (patch) => () => {
    const { offsetLeft, offsetTop } = box;
    Object.assign(state.box, patch());
    renderBox();
    if (!state.box.docked && !box.hidden) moveBox(offsetLeft, offsetTop);
  };
  $('box-dock').addEventListener('click', change(() => ({ docked: !state.box.docked })));
  $('box-min').addEventListener('click', change(() => ({ minimised: !state.box.minimised })));
  $('box-close').addEventListener('click', change(() => ({ open: false })));
  $('box-show').addEventListener('click', () => { state.box.open = true; renderBox(); });
  let grab = null;
  head.addEventListener('pointerdown', (e) => {
    if (state.box.docked || e.button !== 0 || e.target.closest('button')) return;
    grab = { x: e.clientX - box.offsetLeft, y: e.clientY - box.offsetTop };
    head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', (e) => { if (grab) moveBox(e.clientX - grab.x, e.clientY - grab.y); });
  for (const type of ['pointerup', 'pointercancel']) head.addEventListener(type, () => { grab = null; });
  window.addEventListener('resize', () => { if (!state.box.docked && !box.hidden) moveBox(box.offsetLeft, box.offsetTop); });
}

/** Average, high and maximum of the fire behaviour over the burnt cells. */
function renderBehaviour(r) {
  $('behaviour-title').textContent = state.t('sim.behaviour_title', { mode: state.t('sim.mode_' + r.mode) });
  const rows = $('behaviour-rows');
  rows.replaceChildren();
  for (const [key, digits] of [['rate', 1], ['flame', 1], ['intensity', 0], ['heat', 0]]) {
    const s = summarise(r[key]);
    const nf = new Intl.NumberFormat(formatLocale(state.lang), { maximumFractionDigits: digits });
    const tr = el('tr');
    tr.append(el('td', state.t('sim.behaviour_' + key)), ...['mean', 'high', 'max'].map((k) => el('td', s ? nf.format(s[k]) : '–')));
    rows.append(tr);
  }
  renderClasses(r);
}

/** Burnt area in each intensity class. */
function renderClasses(r) {
  const rows = $('class-rows');
  rows.replaceChildren();
  const areas = classAreas(r.intensity, r.cs);
  const nf = new Intl.NumberFormat(formatLocale(state.lang), { maximumFractionDigits: 1 });
  const whole = new Intl.NumberFormat(formatLocale(state.lang), { maximumFractionDigits: 0 });
  const limits = [0, ...INTENSITY_LIMITS];
  for (let c = 0; c < limits.length; c++) {
    const name = el('td');
    const sw = el('span', undefined, 'sw');
    sw.style.background = CLASS_COLOURS[c];
    name.append(sw, state.t('sim.class_' + c));
    const range = c === INTENSITY_LIMITS.length ? `≥ ${whole.format(limits[c])}` : `${whole.format(limits[c])}–${whole.format(limits[c + 1])}`;
    const tr = el('tr');
    tr.append(name, el('td', range), el('td', areas ? nf.format(areas[c].ha) : '–'), el('td', areas ? whole.format(areas[c].percent) : '–'));
    rows.append(tr);
  }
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
      state.map.addLayer({ id: 'sim', type: 'raster', source: 'sim', paint: { 'raster-resampling': 'nearest', 'raster-opacity': state.fireOpacity } });
      drawMapValues();
    }
    if (old) setTimeout(() => URL.revokeObjectURL(old), 2000);
    if (state.view === 'results') showResults(); // only now is this run's picture there to copy
  });
}

// ---------- start ----------

/** The opening screen: by itself on the first visit only (js/first-visit.js), and from the credits. */
function setUpOpening() {
  const ids = ['boot', 'list', 'bar', 'percent', 'skip', 'welcome', 'rows', 'warning', 'note', 'go', 'lang'];
  state.opening = createOpening({
    dom: { dialog: $('opening'), ...Object.fromEntries(ids.map((id) => [id, $(`opening-${id}`)])) },
    t: () => state.t, place: () => state.region?.name[state.lang] ?? '',
    still: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
    onLang: () => $('lang').click(), onClose: () => store.save('opened', true),
  });
}

async function init() {
  setUpOpening();
  const loc = (l) => fetchJson(new URL(`../locales/${l}.json`, import.meta.url).href, { timeoutMs: 10000 });
  const [en, pt] = await Promise.all([loc('en'), loc('pt')]);
  state.dicts = { en, pt };
  state.t = makeT(en);
  if (document.documentElement.dataset.opening) state.opening.open();
  delete document.documentElement.dataset.opening; // the plain cover is no longer needed

  const loaded = await loadRegion(REGION);
  if (loaded.problems.length) console.warn('Region data problems:', loaded.problems);
  state.region = loaded.region;
  state.layers = loaded.layers;
  const lang = store.load('lang', state.region.defaultLanguage);
  state.lang = LANGS.includes(lang) ? lang : 'en';
  state.t = makeT(state.dicts[state.lang], en);
  state.opening.done('languages');
  state.opening.done('region');
  state.terrain = loaded.layers.find((l) => l.variable === 'elevation' && l.status === 'checked') || null;
  const irrigatedId = state.region.fuel?.irrigated;
  const fuelLayers = loaded.layers.filter((l) => l.variable === 'fuel' && l.status === 'checked');
  const landLayer = fuelLayers.find((l) => l.id !== irrigatedId) || null;
  const wetLayer = fuelLayers.find((l) => l.id === irrigatedId) || null;

  try {
    const [pt, sc, tables, us] = await Promise.all([DATA.portugalFuels, DATA.scenarios, DATA.moistureTables, DATA.crownFuel].map((u) => fetchJson(u, { timeoutMs: 10000 })));
    state.choices = loadChoices([{ group: REGION, file: pt, variant: 'simulation-files' }], sc, tables, us);
    fillWind();
    fillQuiet();
    fillChoices();
    if (landLayer && state.region.fuel) {
      const file = new URL(`../../regions/${REGION}/${state.region.fuel.crosswalk}`, import.meta.url).href;
      const crosswalk = await fetchJson(file, { timeoutMs: 10000 });
      const problems = checkCrosswalk(crosswalk, new Set(state.choices.fuels.map((f) => f.code)));
      if (problems.length) throw new Error(`land cover table refused: ${problems.slice(0, 3).join('; ')}`);
      let stands;
      if (state.region.fuel.stands) {
        const trees = await fetchJson(new URL(`../../regions/${REGION}/${state.region.fuel.stands}`, import.meta.url).href, { timeoutMs: 10000 });
        const wrong = checkStands(trees, crosswalk.classes);
        if (wrong.length) throw new Error(`forest stands refused: ${wrong.slice(0, 3).join('; ')}`);
        stands = trees.stands;
      }
      const irrigated = wetLayer && { url: wetLayer.url, layer: wetLayer.params.layers, filter: wetLayer.params.filter };
      const { map } = state.region.fuel;
      let known = null; // the index of the fuel map, asked for when first needed and again if that failed
      const getMap = map === undefined ? null : async () => (known ??= await loadFuelMap(new URL(map, file).href, crosswalk.classes, codesByNumber(state.choices)));
      state.land = { url: landLayer.url, crosswalk, irrigated, stands, getMap };
    }
  } catch (err) {
    console.error(err);
    state.dataError = String((err && err.message) || err);
  }
  state.opening.done('fuels', { n: state.choices?.fuels.length }, Boolean(state.choices));
  state.opening.done('land', {}, Boolean(state.land && state.terrain));
  if (state.region.fwiClasses) {
    try { // without the class file the page simply shows no Fire Weather Index table
      const file = await fetchJson(new URL(`../../regions/${REGION}/${state.region.fwiClasses}`, import.meta.url).href, { timeoutMs: 10000 });
      const problems = checkFwiClasses(file);
      if (problems.length) throw new Error(`fire danger classes refused: ${problems.slice(0, 3).join('; ')}`);
      state.fwiClasses = file;
    } catch (err) {
      console.error(err);
    }
  }
  setTheme(store.load('theme', 'dark'));
  state.basemap = cleanBasemap(store.load('basemap', null), state.layers, state.theme);
  state.names = store.load('names', true) !== false;
  document.body.dataset.panel = store.load('panel', true) === false ? 'closed' : 'open';

  if (!ml) throw new Error('map library did not load');
  ml.setWorkerUrl(new URL('../vendor/maplibre/maplibre-gl-csp-worker.js', import.meta.url).href);
  const [w, s, e, n] = state.region.bbox;
  state.map = new ml.Map({
    container: 'map', style: buildStyle(state.layers), bounds: [[w, s], [e, n]],
    attributionControl: { compact: true }, maxZoom: 21, maxPitch: 65,
  });
  $('map').classList.add('first-credits');
  $('map').addEventListener('click', endFirstCredits);
  state.map.addControl(new ml.NavigationControl({ visualizePitch: true }), 'top-right');
  state.map.addControl(new ml.ScaleControl({ unit: 'metric' }), 'bottom-right');
  state.view3d = createView3d(state.map, { source: 'terrain-3d', pitch: PITCH_3D });
  state.menus = createMenus([['base-button', 'base-menu'], ['layers-button', 'layers-menu'], ['syn-button', 'syn-picker']].map(([b, m]) => ({ button: $(b), menu: $(m) })));
  state.building = createBuildingBox({
    map: state.map, ml, t: () => state.t, lang: () => state.lang, colour: () => (schemeOf(state.basemap) === 'light' ? '#0a0a0a' : '#e8eef0'),
  });
  state.fires = createFires({
    onState: warnLive, onList: () => state.perimeters.refresh(),
    map: state.map, ml, t: () => state.t, lang: () => state.lang, scheme: () => schemeOf(state.basemap), bbox: state.region.bbox, onShow: () => { for (const x of [state.building, state.hotspots, state.perimeters]) x.close(); },
    dom: Object.fromEntries(Object.entries({ status: 'status', list: 'list', quiet: 'quiet', quietTitle: 'quiet-title', quietList: 'quiet-list', credit: 'credit' }).map(([k, id]) => [k, $(`fires-${id}`)])),
  });
  const live = (name) => ({
    onState: warnLive,
    map: state.map, ml, t: () => state.t, lang: () => state.lang, scheme: () => schemeOf(state.basemap), bbox: state.region.bbox,
    shown: store.load(`layer.${name}`, true) !== false, onSwitch: (on) => store.save(`layer.${name}`, on),
    dom: Object.fromEntries(['on', 'status', 'legend', 'credit'].map((k) => [k, $(`${name}-${k}`)])),
  });
  state.hotspots = createHotspots(live('hotspots'));
  state.perimeters = createPerimeters({ ...live('perimeters'), occurrences: () => state.fires.current() });
  state.map.on('mousemove', watchPointer);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBoxes(); });
  state.map.on('click', (ev) => clickMap(ev, false));
  state.map.on('contextmenu', (ev) => clickMap(ev, true)); // not sent after the map was turned with the right button
  $('wx-close').addEventListener('click', closeWeather);
  $('wx-wide').addEventListener('click', toggleWide);
  $('wx-csv').addEventListener('click', downloadCsv);
  $('wx-print').addEventListener('click', printReport);
  applyWide();
  for (const b of document.querySelectorAll('[data-wx-tab]')) b.addEventListener('click', () => setWxTab(b.dataset.wxTab));
  for (const b of $('wx-models').querySelectorAll('[data-model]')) b.addEventListener('click', () => clickModel(b.dataset.model));
  state.map.on('error', onMapError);
  state.map.once('style.load', () => { state.mapReady = true; renderMapMenus(); for (const x of [state.perimeters, state.hotspots, state.fires]) x.styled(); });
  state.map.once('load', () => {
    state.opening.done('map');
    $('view3d').disabled = !state.terrain;
    setTimeout(endFirstCredits, CREDITS_MS);
    const dom = Object.fromEntries(Object.entries({ button: 'button', picker: 'picker', bar: 'bar', title: 'title', time: 'when', slider: 'slider', play: 'play',
      back: 'back', next: 'next', key: 'key', status: 'status', close: 'close' }).map(([k, id]) => [k, $(`syn-${id}`)]));
    state.weatherMaps = createWeatherMaps({ map: state.map, ml, dom, t: (...a) => state.t(...a), lang: () => state.lang });
    state.weatherMaps.setActive(state.tab === 'vigil');
    state.weatherMaps.render();
    const dated = state.layers.find((l) => l.id === state.basemap && isDated(l));
    if (dated) seekPicture(dated, daysAgo(0), -1); // left chosen: it opens on its newest picture
  });

  setLang(store.load('lang', state.region.defaultLanguage));
  showTab(state.tab, state.sub);
  $('credits-open').addEventListener('click', openCredits);
  $('credits-close').addEventListener('click', () => $('credits').close());
  $('lang').addEventListener('click', () => setLang(state.lang === 'en' ? 'pt' : 'en'));
  $('theme').addEventListener('click', () => {
    setTheme(state.theme === 'dark' ? 'light' : 'dark');
    const basemap = withTheme(state.basemap, state.theme);
    if (state.mapReady && basemap !== state.basemap) chooseBasemap(basemap);
  });
  $('panel-toggle').addEventListener('click', () => { setPanel(!panelIsOpen()); store.save('panel', panelIsOpen()); });
  $('live-warning').addEventListener('click', () => setPanel(true));
  $('view3d').addEventListener('click', toggle3d);
  $('sim-run').addEventListener('click', () => runSimulation([currentMode()]));
  $('sim-compare').addEventListener('click', () => runSimulation(COMPARED));
  for (const mode of COMPARED) $(`show-${mode}`).addEventListener('change', (e) => showMode(mode, e.target.checked));
  $('sim-cancel').addEventListener('click', cancelSimulation);
  setUpBox();
  $('map-layer').addEventListener('change', (e) => {
    state.mapLayer = e.target.value;
    state.mapValues = state.mapLayer !== 'hour'; // a behaviour map opens with its values written on it
    renderMap();
  });
  const opacity = store.load('sim.opacity', state.fireOpacity);
  if (typeof opacity === 'number' && opacity >= 0 && opacity <= 1) state.fireOpacity = opacity;
  $('map-opacity').value = String(Math.round(100 * state.fireOpacity));
  $('map-opacity').addEventListener('input', (e) => {
    state.fireOpacity = Number(e.target.value) / 100;
    if (state.map.getLayer('sim')) state.map.setPaintProperty('sim', 'raster-opacity', state.fireOpacity);
    store.save('sim.opacity', state.fireOpacity);
  });
  $('map-paths').addEventListener('change', (e) => { state.mapPaths = e.target.checked; renderMap(); });
  $('map-values').addEventListener('change', (e) => { state.mapValues = e.target.checked; renderMap(); });
  $('view-map').addEventListener('click', () => setView('map'));
  $('view-results').addEventListener('click', () => setView('results'));
  // The model that drives a run: a new choice gets the weather of the same point again (not while a run is going).
  $('sim-wmodel').value = state.weatherModel;
  $('sim-wmodel').addEventListener('change', (e) => {
    if (state.running) { e.target.value = state.weatherModel; return; }
    state.weatherModel = cleanWeatherModel(e.target.value);
    store.save('sim.wmodel', state.weatherModel);
    if (state.point) pickPoint({ lng: state.point.lon, lat: state.point.lat });
  });
  $('sim-hours').addEventListener('change', () => {
    if (!state.point || !state.weatherCtrl) return;
    state.slope = null;
    state.cover = null;
    renderPointInfo();
    showSlope(state.point.lon, state.point.lat, state.weatherCtrl.signal);
    showCover(state.point.lon, state.point.lat, state.weatherCtrl.signal);
  });
  for (const r of document.querySelectorAll('input[name="mode"]')) r.addEventListener('change', renderChoiceNotes);
  for (const k of OWN_LIVE.keys) $('live-' + k).addEventListener('input', renderChoiceNotes);
  $('live-open').addEventListener('click', () => { setOwnLive(true); $('live-herb').focus(); });
  $('live-close').addEventListener('click', () => { setOwnLive(false); $('live-open').focus(); });
  for (const k of OWN_DEAD.keys) $('dead-' + k).addEventListener('input', renderChoiceNotes);
  $('dead-open').addEventListener('click', () => { setOwnDead(true); $('dead-h1').focus(); });
  $('dead-close').addEventListener('click', () => { setOwnDead(false); $('dead-open').focus(); });
  $('wind-open').addEventListener('click', () => { setOwnWind(true); $('wind-speed').focus(); });
  $('wind-close').addEventListener('click', () => { setOwnWind(false); $('wind-open').focus(); });
  $('quiet-on').addEventListener('change', () => { $('quiet-own').hidden = !$('quiet-on').checked; });
  if (state.dataError) setStatus(state.t('sim.data_error', { detail: state.dataError }), true);
}

init().catch((err) => {
  console.error(err);
  delete document.documentElement.dataset.opening;
  state.opening?.abandon();
  $('start-error').textContent = 'Argus could not start: ' + String((err && err.message) || err);
  $('start-error').hidden = false;
  document.body.dataset.panel = 'open'; // the message is in it
});
