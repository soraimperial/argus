// The maps under everything else: Argus's own dark and light drawing of the OpenStreetMap vector tiles, and the pictures of others.
// Pure: it says what to draw; app.js puts it on the map.
import { isDated, toRasterSource } from './layers.js';

export const ARGUS = Object.freeze(['argus-dark', 'argus-light']);
export const STREETS = 'osm-basemap'; // the one basemap with names of its own

// Cool colours only: red, yellow and bright blue belong to real fires, satellite detections and simulated fires.
const DARK = {
  land: '#07090a', wood: '#0b1613', farm: '#0a0e0f', town: '#10171a', water: '#0a2027', river: '#12404b', building: '#162024', block: '#2b4a52',
  glow: '#1fb6c4', motorway: '#4fa9b3', major: '#2f6870', minor: '#223439', track: '#2b3b3d', rail: '#37454a', border: '#70858c',
  place: '#dbe6e9', small: '#93a4aa', road: '#7fb4bb', peak: '#a9b8a4', wet: '#4f9aa6', halo: '#07090a',
};
const LIGHT = {
  land: '#f5f6f6', wood: '#e2eae4', farm: '#f0f2f0', town: '#e9ebec', water: '#cddde1', river: '#a9c6cd', building: '#dcdfe0', block: '#b9c6ca',
  glow: '#8fc4cb', motorway: '#3f7f88', major: '#7ea6ac', minor: '#c3cbcd', track: '#b3b9ad', rail: '#a9afb1', border: '#5b6a6f',
  place: '#0a0a0a', small: '#44535a', road: '#255f68', peak: '#4c5a46', wet: '#2b6b77', halo: '#ffffff',
};
export const COLOURS = Object.freeze({ dark: Object.freeze(DARK), light: Object.freeze(LIGHT) });

const is = (...classes) => ['match', ['get', 'class'], classes, true, false];
const grow = (...stops) => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops];
const NAME = ['coalesce', ['get', 'name:latin'], ['get', 'name']];
const FONT = ['Noto Sans Regular'];
/** The map source of our own buildings: mainland Portugal, made by tools/buildings (EXPOSURE.md). */
export const BUILT = 'built';
const PUBLISHED = 'https://soraimperial.github.io/wildfire-exposed-assets/';

/** Where the buildings are read from: the published files, or, on a page served from this computer, the folder where the tool writes them. */
export function buildingTiles(page) {
  const here = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(page).hostname);
  const base = here ? new URL('../sources/buildings/portugal/', page).href : PUBLISHED;
  return {
    type: 'vector', tiles: [base + 'tiles/{z}/{x}/{y}.pbf'], minzoom: 13, maxzoom: 13, bounds: [-9.6, 36.9, -6.1, 42.2],
    attribution: 'Buildings: © OpenStreetMap contributors, Microsoft, DGT, Turismo de Portugal, Rede Escolar',
  };
}

const MAJOR = ['trunk', 'primary', 'secondary', 'tertiary'];

/** The drawing without names, from the bottom up. */
function drawing(c) {
  const area = (id, from, filter, colour, minzoom = 0) => ({ id, type: 'fill', 'source-layer': from, minzoom, ...(filter && { filter }), paint: { 'fill-color': colour } });
  const line = (id, from, filter, minzoom, paint, round = true) => ({
    id, type: 'line', 'source-layer': from, minzoom, filter, paint, layout: round ? { 'line-cap': 'round', 'line-join': 'round' } : {},
  });
  return [
    area('base-farm', 'landcover', is('farmland'), c.farm),
    area('base-wood', 'landcover', is('wood'), c.wood),
    area('base-town', 'landuse', is('residential', 'industrial', 'commercial'), c.town),
    area('base-water', 'water', null, c.water),
    line('base-river', 'waterway', is('river', 'canal', 'stream'), 8, { 'line-color': c.river, 'line-width': grow(8, 0.6, 14, 1.8, 17, 4) }),
    { ...area('base-building', 'buildings', null, c.building, 13), source: BUILT, paint: { 'fill-color': c.building, 'fill-opacity': ['case', ['has', 'doubt'], 0.4, 1] } },
    line('base-track', 'transportation', is('track', 'path'), 12, { 'line-color': c.track, 'line-width': grow(12, 0.6, 17, 2.2), 'line-dasharray': [3, 2] }, false),
    line('base-minor', 'transportation', is('minor', 'service'), 11, { 'line-color': c.minor, 'line-width': grow(11, 0.4, 14, 1.8, 17, 7) }),
    line('base-rail', 'transportation', is('rail'), 9, { 'line-color': c.rail, 'line-width': grow(9, 0.6, 16, 2), 'line-dasharray': [4, 3] }, false),
    line('base-major', 'transportation', is(...MAJOR), 7, { 'line-color': c.major, 'line-width': grow(7, 0.5, 12, 1.8, 17, 10) }),
    line('base-glow', 'transportation', is('motorway'), 5, { 'line-color': c.glow, 'line-width': grow(5, 3, 12, 10, 17, 30), 'line-blur': grow(5, 3, 12, 9, 17, 24), 'line-opacity': 0.35 }),
    line('base-motorway', 'transportation', is('motorway'), 5, { 'line-color': c.motorway, 'line-width': grow(5, 0.6, 12, 2.2, 17, 11) }),
    line('base-border', 'boundary', ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], 0,
      { 'line-color': c.border, 'line-width': grow(3, 0.7, 12, 2), 'line-dasharray': [5, 3] }, false),
  ];
}

/** The names: over the Argus drawing, and over photographs. */
function names(c) {
  const label = (id, from, filter, minzoom, size, colour, text = NAME, layout = {}) => ({
    id, type: 'symbol', 'source-layer': from, minzoom, filter,
    layout: { 'text-field': text, 'text-font': FONT, 'text-size': size, 'text-max-width': 8, ...layout },
    paint: { 'text-color': colour, 'text-halo-color': c.halo, 'text-halo-width': 1.5 },
  });
  const along = { 'symbol-placement': 'line', 'text-letter-spacing': 0.05 };
  const caps = { 'text-transform': 'uppercase', 'text-letter-spacing': 0.12 };
  return [
    label('name-river', 'waterway', is('river', 'canal', 'stream'), 12, 11, c.wet, NAME, along),
    label('name-street', 'transportation_name', is('minor', 'service', 'track', 'path', ...MAJOR), 14, 10, c.small, NAME, along),
    label('name-road', 'transportation_name', ['all', ['has', 'ref'], is('motorway', ...MAJOR)], 8, 10, c.road, ['get', 'ref'], { ...along, 'symbol-spacing': 350 }),
    label('name-peak', 'mountain_peak', ['has', 'name'], 10, 10, c.peak,
      ['concat', '▲ ', NAME, ['case', ['has', 'ele'], ['concat', '\n', ['to-string', ['get', 'ele']], ' m'], '']]),
    label('name-hamlet', 'place', is('hamlet', 'suburb', 'neighbourhood', 'isolated_dwelling'), 12, 11, c.small),
    label('name-village', 'place', is('village'), 10, 11, c.small),
    label('name-town', 'place', is('town'), 7, grow(7, 10, 14, 15), c.place),
    label('name-city', 'place', is('city'), 4, grow(4, 10, 12, 17), c.place, NAME, caps),
    label('name-country', 'place', is('country'), 1, 12, c.small, NAME, caps),
  ];
}

/** Buildings standing up: the height of the source, else 3 m for each floor, else 5 m, which is only an assumption. Shapes in doubt and car parks stay flat. */
export const BUILDINGS = 'buildings-3d';
const blocks = (c) => ({
  id: BUILDINGS, type: 'fill-extrusion', 'source-layer': 'buildings', source: BUILT, minzoom: 14, filter: ['all', ['!', ['has', 'doubt']], ['!=', ['get', 'use'], 'parking']],
  paint: { 'fill-extrusion-color': c.block, 'fill-extrusion-height': ['case', ['has', 'height'], ['get', 'height'], ['has', 'floors'], ['*', 3, ['get', 'floors']], 5] },
});

/** Which colours a basemap needs. Photographs are dark ground: light names with a dark edge. */
export const schemeOf = (id) => (id === 'argus-light' ? 'light' : 'dark');

/** Every layer of the Argus map, in one colour scheme, reading the map source `source`, and BUILT for the buildings: { background, base, buildings, names }. */
export function argusLayers(source, scheme) {
  const c = COLOURS[scheme], put = (l) => ({ source, ...l });
  return { background: c.land, base: drawing(c).map(put), buildings: put(blocks(c)), names: names(c).map(put) };
}

/** What is drawn for a basemap: the Argus drawing, the names (streets have their own), or neither. */
export const shows = (id, wantNames) => ({ base: ARGUS.includes(id), names: wantNames && id !== STREETS });

const usable = (l) => l.status === 'checked' && l.access.via === 'direct';

/** The vector tiles behind the Argus map, or null. */
export const vectorOf = (layers) => layers.find((l) => l.kind === 'vector' && usable(l)) ?? null;

/** A picture that is a map by itself (streets, photographs), not something laid over one. */
export const isBase = (l) => l.id === STREETS || l.params?.photo === true;

const isPicture = (l) => usable(l) && (isDated(l) || toRasterSource(l) !== null);

/** The basemaps to choose from: ids, each with its layer (null for the Argus maps). */
export function basemaps(layers) {
  return [...(vectorOf(layers) ? ARGUS.map((id) => ({ id, layer: null })) : []),
    ...layers.filter((l) => isBase(l) && isPicture(l)).map((l) => ({ id: l.id, layer: l }))];
}

/** Pictures laid over a basemap (land cover). */
export const overlays = (layers) => layers.filter((l) => !isBase(l) && isPicture(l));

/** The saved choice if it is still offered; else the Argus map of the page's theme; else the first there is, or null. */
export function cleanBasemap(id, layers, theme) {
  const ids = basemaps(layers).map((b) => b.id);
  return [id, `argus-${theme}`].find((x) => ids.includes(x)) ?? ids[0] ?? null;
}

/** The page changed theme: the Argus map goes with it, any other choice stays. */
export const withTheme = (id, theme) => (ARGUS.includes(id) ? `argus-${theme}` : id);
