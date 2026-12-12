// Fetches the elevation tiles a grid needs and turns them into cell heights (elevation.js). The fetch and the picture
// reading can be replaced, so the handling of errors is tested without a browser.
import { TILE_SIZE, decodeTerrarium, tileUrl, tilesFor, sampleElevation } from './elevation.js';
import { NetError } from './net.js';

export const MAX_TILE_BYTES = 2_000_000;
export const CACHE_TILES = 64; // about 1 MB of memory each

/**
 * True if pixels written to the canvas are read back unchanged. Some browsers alter what a page reads from a canvas,
 * to hinder fingerprinting; heights read that way would be wrong with nothing to show it.
 */
export function canvasIsFaithful(canvas) {
  canvas.width = TILE_SIZE; canvas.height = TILE_SIZE;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const sent = g.createImageData(TILE_SIZE, TILE_SIZE);
  for (let i = 0; i < sent.data.length; i += 4) {
    const p = i / 4;
    sent.data.set([p & 255, (p >> 8) & 255, (p * 7) & 255, 255], i);
  }
  g.putImageData(sent, 0, 0);
  const got = g.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
  return got.length === sent.data.length && sent.data.every((v, i) => got[i] === v);
}

let faithful; // tested once, on the first tile

/** Pixels of a picture, exactly as stored: no colour conversion and no alpha premultiplying (browser only). */
export async function browserReadPixels(blob) {
  if (faithful === undefined) faithful = canvasIsFaithful(document.createElement('canvas'));
  if (!faithful) throw new NetError('ALTERED', 'this browser changes what is read from a canvas');
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width; canvas.height = bmp.height;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    return g.getImageData(0, 0, bmp.width, bmp.height).data;
  } finally { bmp.close(); }
}

// The answer as a Blob, stopping the download as soon as it passes the size limit.
export async function readCapped(res, ctrl, maxBytes = MAX_TILE_BYTES) {
  const parts = [];
  let size = 0;
  const reader = res.body && res.body.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      ctrl.abort();
      throw new NetError('TOO_LARGE', `more than ${maxBytes} bytes`);
    }
    parts.push(value);
  }
  return new Blob(parts, { type: res.headers.get('content-type') || '' });
}

// One tile: its heights, or null if the server has none there (404). Anything else that goes wrong is an error.
async function loadTile(url, { fetchImpl, readPixels, signal, timeoutMs }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const stop = () => ctrl.abort();
  if (signal) { if (signal.aborted) ctrl.abort(); else signal.addEventListener('abort', stop, { once: true }); }
  try {
    let res, blob;
    try {
      res = await fetchImpl(url, { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (res.status === 404) return null;
      if (!res.ok) throw new NetError('HTTP', `server answered ${res.status}`);
      blob = await readCapped(res, ctrl);
    } catch (err) {
      if (err instanceof NetError) throw err;
      if (signal && signal.aborted) throw new NetError('ABORTED', 'cancelled');
      if (ctrl.signal.aborted) throw new NetError('TIMEOUT', 'no answer in time');
      throw new NetError('NETWORK', String((err && err.message) || err));
    }
    return decodeTerrarium(await readPixels(blob));
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', stop);
  }
}

// Tiles being fetched, per cache, so that two requests made together download a tile once.
const pending = new WeakMap();

// One tile through the cache. A fetch is shared only between callers with the same signal, so that one caller
// cancelling never fails another.
function cachedTile(url, cache, options) {
  const known = cache.get(url);
  if (known !== undefined) return known;
  let waiting = pending.get(cache);
  if (!waiting) { waiting = new Map(); pending.set(cache, waiting); }
  const other = waiting.get(url);
  if (other && other.signal === options.signal) return other.promise;
  const entry = { signal: options.signal };
  entry.promise = loadTile(url, options).then((heights) => {
    cache.set(url, heights);
    while (cache.size > CACHE_TILES) cache.delete(cache.keys().next().value);
    return heights;
  }).finally(() => { if (waiting.get(url) === entry) waiting.delete(url); });
  waiting.set(url, entry);
  return entry.promise;
}

/**
 * Heights for a grid: { Z, noData, missing } as sampleElevation returns them.
 * cache: a Map kept by the caller, so a second run over the same area asks the server nothing.
 */
export async function gridElevation({ template, corners, nx, ny, z, signal, cache = new Map(), timeoutMs = 20000,
  fetchImpl = globalThis.fetch, readPixels = browserReadPixels }) {
  const list = tilesFor(corners, nx, ny, z);
  const tiles = new Map();
  await Promise.all(list.map(async (t) => {
    tiles.set(t.key, await cachedTile(tileUrl(template, t), cache, { fetchImpl, readPixels, signal, timeoutMs }));
  }));
  return sampleElevation({ corners, nx, ny, z, tiles });
}
