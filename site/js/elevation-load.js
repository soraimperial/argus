// Fetches the elevation tiles a grid needs and turns them into cell heights (elevation.js). The fetch and the picture
// reading can be replaced, so the handling of errors is tested without a browser.
import { decodeTerrarium, tileUrl, tilesFor, sampleElevation } from './elevation.js';
import { NetError } from './net.js';
import { readPixels as filePixels } from './picture-reader.js';

export const MAX_TILE_BYTES = 2_000_000;
export const CACHE_TILES = 64; // about 1 MB of memory each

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
  fetchImpl = globalThis.fetch, readPixels = filePixels }) {
  const list = tilesFor(corners, nx, ny, z);
  const tiles = new Map();
  await Promise.all(list.map(async (t) => {
    tiles.set(t.key, await cachedTile(tileUrl(template, t), cache, { fetchImpl, readPixels, signal, timeoutMs }));
  }));
  return sampleElevation({ corners, nx, ny, z, tiles });
}
