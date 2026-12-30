// Land cover class of each grid cell, read from the picture a map service (WMS) draws of it: every pixel carries the
// legend colour of its class (crosswalk file, see docs/FORMATS.md). The fetch and the picture reading can be replaced,
// so everything is tested without a browser.
import { maskIrrigated, withIrrigated } from './irrigation.js';
import { readCapped } from './elevation-load.js';
import { readPixels as filePixels } from './picture-reader.js';
import { NetError } from './net.js';

export const PIXEL_M = 30; // ask for pixels no larger than this, where MAX_PIXELS allows
export const MAX_PIXELS = 1200; // most pixels per side of one request
export const MAX_PICTURE_BYTES = 5_000_000;
export const MAX_UNKNOWN_SHARE = 0.01; // above this share of unknown colours the map is not the one expected
export const FILL_CELLS = 2; // how far to look, on both sides, when filling a hole

const NONE = -1; // no class: a see-through pixel, or a cell the map does not cover

function invalid(msg) { throw new RangeError(msg); }
const positive = (v) => Number.isInteger(v) && v > 0;

/** Pixels per cell side for cells of cs metres. */
export function pixelsPerCell(nx, ny, cs) {
  if (!positive(nx) || !positive(ny)) invalid('grid size nx and ny must be positive whole numbers');
  if (!(cs > 0 && Number.isFinite(cs))) invalid('cell size must be more than 0');
  const most = Math.floor(MAX_PIXELS / Math.max(nx, ny));
  if (most < 1) invalid(`the grid is larger than ${MAX_PIXELS} cells a side`);
  return Math.min(most, Math.ceil(cs / PIXEL_M));
}

/** The address of the picture that covers the grid exactly. corners: as gridAround returns them. */
export function mapUrl(base, layer, corners, width, height, filter) {
  const [west, north] = (corners && corners[0]) || [];
  const [east, south] = (corners && corners[2]) || [];
  if (![west, north, east, south].every(Number.isFinite) || !(east > west) || !(north > south)) invalid('grid corners are not valid');
  const url = new URL(base);
  if (url.protocol !== 'https:') invalid('the map address must be https');
  const query = {
    service: 'WMS', version: '1.3.0', request: 'GetMap', layers: layer, styles: '', crs: 'CRS:84',
    bbox: [west, south, east, north].join(','), width, height, format: 'image/png', transparent: 'true',
    format_options: 'antialias:none', // blended edges would have colours of no class
  };
  if (filter) query.CQL_FILTER = filter; // GeoServer: draw only the features that match
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  return url.href;
}

/**
 * Pixels (RGBA) to class numbers (position in classes), NONE where see-through. A picture with too many colours
 * that are in no class is refused: the service has changed its style, and guessing would give wrong fuels.
 */
export function classifyPixels(rgba, width, height, classes) {
  if (!rgba || rgba.length !== width * height * 4) invalid(`the land cover picture must be ${width} x ${height} pixels`);
  if (!Array.isArray(classes) || !classes.length) invalid('a list of classes is needed');
  const byColour = new Map(classes.map((c, k) => [parseInt(c.colour.slice(1), 16), k]));
  const out = new Int16Array(width * height).fill(NONE);
  let seen = 0, unknown = 0;
  for (let i = 0; i < out.length; i++) {
    const a = rgba[4 * i + 3];
    if (a === 0) continue;
    seen++;
    const k = a === 255 ? byColour.get((rgba[4 * i] << 16) | (rgba[4 * i + 1] << 8) | rgba[4 * i + 2]) : undefined;
    if (k === undefined) unknown++;
    else out[i] = k;
  }
  if (unknown > seen * MAX_UNKNOWN_SHARE) invalid(`${unknown} of ${seen} pixels of the land cover map have unknown colours`);
  return out;
}

// The most common class of each cell's n x n pixels; NONE if fewer than half have one. A tie goes to the class
// found nearest the cell centre.
function majority(pixels, nx, ny, n) {
  const centre = (n - 1) / 2;
  const order = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) order.push({ x, y, d: (x - centre) ** 2 + (y - centre) ** 2 });
  order.sort((a, b) => a.d - b.d);
  const out = new Int16Array(nx * ny).fill(NONE);
  const count = new Map();
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      count.clear();
      let known = 0;
      for (const o of order) {
        const k = pixels[(y * n + o.y) * nx * n + x * n + o.x];
        if (k === NONE) continue;
        known++;
        count.set(k, (count.get(k) || 0) + 1);
      }
      if (known * 2 < n * n) continue;
      let best = 0;
      for (const [k, c] of count) if (c > best) { best = c; out[y * nx + x] = k; }
    }
  }
  return out;
}

// Fills the narrow gaps the service leaves between neighbouring areas: an empty cell gets the nearest class only if
// there are classes on two opposite sides of it, so that the edge of the mapped country does not move outwards.
function fillHoles(cells, nx, ny) {
  const out = cells.slice();
  let filled = 0;
  const along = (x, y, dx, dy) => {
    for (let d = 1; d <= FILL_CELLS; d++) {
      const cx = x + d * dx, cy = y + d * dy;
      if (cx < 0 || cy < 0 || cx >= nx || cy >= ny) return null;
      if (cells[cy * nx + cx] !== NONE) return { k: cells[cy * nx + cx], d: d * Math.hypot(dx, dy) };
    }
    return null;
  };
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      if (cells[y * nx + x] !== NONE) continue;
      let best = null;
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        const a = along(x, y, dx, dy), b = a && along(x, y, -dx, -dy);
        if (!b) continue;
        const near = a.d <= b.d ? a : b;
        if (!best || near.d < best.d) best = near;
      }
      if (best) { out[y * nx + x] = best.k; filled++; }
    }
  }
  return { cells: out, filled };
}

/** Class of every cell from the picture's pixels (n x n per cell): { cls, filled, outside }. */
export function cellClasses(rgba, nx, ny, n, classes) {
  if (!positive(nx) || !positive(ny) || !positive(n)) invalid('grid size and pixels per cell must be positive whole numbers');
  const pixels = classifyPixels(rgba, nx * n, ny * n, classes);
  const { cells, filled } = fillHoles(majority(pixels, nx, ny, n), nx, ny);
  return { cls: cells, filled, outside: cells.reduce((sum, k) => sum + (k === NONE ? 1 : 0), 0) };
}

/** The PNG at an address, with a time limit and a size cap. */
export async function fetchPicture(url, { fetchImpl, signal, timeoutMs }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const stop = () => ctrl.abort();
  if (signal) { if (signal.aborted) ctrl.abort(); else signal.addEventListener('abort', stop, { once: true }); }
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new NetError('HTTP', `server answered ${res.status}`);
    const type = res.headers.get('content-type') || '';
    // A map service reports its errors as a text document, often with status 200.
    if (!type.startsWith('image/png')) throw new NetError('NOT_IMAGE', 'the answer is not a PNG picture');
    return await readCapped(res, ctrl, MAX_PICTURE_BYTES);
  } catch (err) {
    if (err instanceof NetError) throw err;
    if (signal && signal.aborted) throw new NetError('ABORTED', 'cancelled');
    if (ctrl.signal.aborted) throw new NetError('TIMEOUT', 'no answer in time');
    throw new NetError('NETWORK', String((err && err.message) || err));
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', stop);
  }
}

/**
 * Land cover classes for a grid. crosswalk: an already checked crosswalk file (its layer and classes are used);
 * corners and cs as for gridAround. Returns cellClasses' result: cls[i] is a position in crosswalk.classes, or -1
 * where the map has nothing (sea, another country): the caller must not let such a cell burn.
 * irrigated: optional { url, layer, filter } of a map that draws only irrigated land. Cells on it take positions past
 * the end of crosswalk.classes, those of withIrrigated(). If that map fails, noIrrigation is true and nothing changes.
 */
export async function gridLandcover({ url, crosswalk, irrigated, corners, nx, ny, cs, signal, timeoutMs = 20000,
  fetchImpl = globalThis.fetch, readPixels = filePixels }) {
  const n = pixelsPerCell(nx, ny, cs);
  const picture = async (address) => readPixels(await fetchPicture(address, { fetchImpl, signal, timeoutMs }));
  const [rgba, wet] = await Promise.all([
    picture(mapUrl(url, crosswalk.layer, corners, nx * n, ny * n)),
    irrigated && picture(mapUrl(irrigated.url, irrigated.layer, corners, nx, ny, irrigated.filter)).catch((err) => {
      if (signal?.aborted) throw err;
      console.warn(err);
      return null;
    }),
  ]);
  const cover = cellClasses(rgba, nx, ny, n, crosswalk.classes);
  if (wet) cover.cls = maskIrrigated(cover.cls, wet, withIrrigated(crosswalk.classes).twin);
  if (irrigated && !wet) cover.noIrrigation = true;
  return cover;
}
