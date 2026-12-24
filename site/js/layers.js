// Reads region packs and turns their display layers into map sources.
import { checkRegion, checkLayer } from './validate.js';
import { fetchJson } from './net.js';
import { TILE_SIZE, MAX_ZOOM } from './elevation.js';

const DATA_ROOT = new URL('../../regions/', import.meta.url);

/** Loads a region and its parents. Returns { region, chain, layers, problems }. Invalid entries are skipped and reported. */
export async function loadRegion(id, { fetcher = fetchJson } = {}) {
  const chain = [], problems = [];
  const layers = new Map();
  let next = id;
  for (let depth = 0; next && depth < 5; depth++) {
    const reg = await fetcher(new URL(`${next}/region.json`, DATA_ROOT).href);
    let list;
    try { list = await fetcher(new URL(`${next}/layers.json`, DATA_ROOT).href); } catch { list = []; }
    for (const l of Array.isArray(list) ? list : []) {
      const p = checkLayer(l);
      if (p.length) problems.push(...p); else layers.set(l.id, l);
    }
    chain.unshift(reg);
    next = reg && reg.parent;
  }
  for (const reg of chain) {
    const p = checkRegion(reg, new Set(layers.keys()));
    if (p.length) problems.push(...p);
  }
  const region = chain[chain.length - 1];
  // A region switches on its own layers plus everything its parents switch on.
  const ids = [...new Set(chain.flatMap((r) => (Array.isArray(r.layers) ? r.layers : [])))];
  const features = Object.assign({}, ...chain.map((r) => r.features || {}));
  return { region, chain, features, layers: ids.map((i) => layers.get(i)).filter(Boolean), problems };
}

/** Source for one day of a layer of dated pictures (a WMS with params.dated). date: 'YYYY-MM-DD'. */
export function toDatedSource(layer, date) {
  if (!(typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(`${date}T00:00:00Z`)))) {
    throw new RangeError('the date must be like 2026-08-01');
  }
  const source = wmsSource(layer, 512);
  return { ...source, maxzoom: layer.params.maxzoom, tiles: [source.tiles[0].replace('&BBOX=', `&TIME=${date}&BBOX=`)] };
}

export const isDated = (layer) => layer.kind === 'wms' && layer.params?.dated === true;

function wmsSource(layer, size) {
  const base = layer.url + (layer.url.includes('?') ? '&' : '?');
  const q = ['SERVICE=WMS', 'VERSION=1.3.0', 'REQUEST=GetMap', 'STYLES=', 'CRS=EPSG:3857', `WIDTH=${size}`, `HEIGHT=${size}`,
    `FORMAT=${encodeURIComponent(layer.params.format || 'image/png')}`, 'TRANSPARENT=true', 'LAYERS=' + encodeURIComponent(layer.params.layers)].join('&');
  return { type: 'raster', tiles: [base + q + '&BBOX={bbox-epsg-3857}'], tileSize: size, attribution: layer.licence.attribution };
}

// Closer than this the last pictures are enlarged: the service has no finer ones.
const deepest = (layer) => (layer.params?.maxzoom === undefined ? {} : { maxzoom: layer.params.maxzoom });

/** Map source for a display layer, or null if it is not drawn as a picture (simulator data never is). */
export function toRasterSource(layer) {
  if (layer.role === 'simulator' || isDated(layer)) return null;
  if (layer.kind === 'xyz') {
    return { type: 'raster', tiles: [layer.url.replace('{s}', 'a')], tileSize: 256, attribution: layer.licence.attribution, ...deepest(layer) };
  }
  if (layer.kind === 'wms') return { ...wmsSource(layer, 256), ...deepest(layer) };
  return null;
}

/** Map source for relief shading drawn from the elevation tiles, or null if the layer is not elevation. */
export function toReliefSource(layer) {
  if (layer.variable !== 'elevation' || layer.kind !== 'xyz') return null;
  return { type: 'raster-dem', tiles: [layer.url], tileSize: TILE_SIZE, maxzoom: MAX_ZOOM, encoding: 'terrarium', attribution: layer.licence.attribution };
}
