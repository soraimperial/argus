// Fetches the elevation tiles a grid needs and turns them into cell heights (elevation.js). The fetch and the picture
// reading can be replaced, so the handling of errors is tested without a browser.
import { decodeTerrarium, tileUrl, tilesFor, sampleElevation } from './elevation.js';
import { NetError } from './net.js';

export const MAX_TILE_BYTES = 2_000_000;
export const CACHE_TILES = 64; // about 1 MB of memory each

/** Pixels of a picture, exactly as stored: no colour conversion and no alpha premultiplying (browser only). */
export async function browserReadPixels(blob) {
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width; canvas.height = bmp.height;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    return g.getImageData(0, 0, bmp.width, bmp.height).data;
  } finally { bmp.close(); }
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
      blob = await res.blob();
    } catch (err) {
      if (err instanceof NetError) throw err;
      if (signal && signal.aborted) throw new NetError('ABORTED', 'cancelled');
      if (ctrl.signal.aborted) throw new NetError('TIMEOUT', 'no answer in time');
      throw new NetError('NETWORK', String((err && err.message) || err));
    }
    if (blob.size > MAX_TILE_BYTES) throw new NetError('TOO_LARGE', `${blob.size} bytes`);
    return decodeTerrarium(await readPixels(blob));
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', stop);
  }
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
    const url = tileUrl(template, t);
    let heights = cache.get(url);
    if (heights === undefined) {
      heights = await loadTile(url, { fetchImpl, readPixels, signal, timeoutMs });
      cache.set(url, heights);
      while (cache.size > CACHE_TILES) cache.delete(cache.keys().next().value);
    }
    tiles.set(t.key, heights);
  }));
  return sampleElevation({ corners, nx, ny, z, tiles });
}
