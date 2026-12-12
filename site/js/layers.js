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

/** Map source for a display layer, or null if it is not drawn as a picture (simulator data never is). */
export function toRasterSource(layer) {
  if (layer.role === 'simulator') return null;
  if (layer.kind === 'xyz') {
    return { type: 'raster', tiles: [layer.url.replace('{s}', 'a')], tileSize: 256, attribution: layer.licence.attribution };
  }
  if (layer.kind === 'wms') {
    const base = layer.url + (layer.url.includes('?') ? '&' : '?');
    const q = ['SERVICE=WMS', 'VERSION=1.3.0', 'REQUEST=GetMap', 'STYLES=', 'CRS=EPSG:3857', 'WIDTH=256', 'HEIGHT=256',
      'FORMAT=image%2Fpng', 'TRANSPARENT=true', 'LAYERS=' + encodeURIComponent(layer.params.layers)].join('&');
    return { type: 'raster', tiles: [base + q + '&BBOX={bbox-epsg-3857}'], tileSize: 256, attribution: layer.licence.attribution };
  }
  return null;
}

/** Map source for relief shading drawn from the elevation tiles, or null if the layer is not elevation. */
export function toReliefSource(layer) {
  if (layer.variable !== 'elevation' || layer.kind !== 'xyz') return null;
  return { type: 'raster-dem', tiles: [layer.url], tileSize: TILE_SIZE, maxzoom: MAX_ZOOM, encoding: 'terrarium', attribution: layer.licence.attribution };
}
