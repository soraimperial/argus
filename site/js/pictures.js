// Dated map pictures (satellite passes): which day has a picture of the area on screen. The fetch and the picture
// reading can be replaced, so it is tested without a browser.
import { readCapped } from './elevation-load.js';
import { readPixels as filePixels } from './picture-reader.js';
import { toDatedSource } from './layers.js';
import { NetError } from './net.js';

export const LOOK_PX = 64; // size of the small picture used to look for a day
export const MIN_SHARE = 0.25; // share of it that must hold a picture for the day to count
export const MAX_DAYS = 30; // days looked at before giving up
const MAX_BYTES = 200_000;
const R = 6378137; // Web Mercator

/** 'YYYY-MM-DD' a number of days after (or before, if negative) a date. */
export function shiftDate(date, days) {
  const t = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : NaN;
  if (!Number.isFinite(t)) throw new RangeError('the date must be like 2026-08-01');
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10);
}

/** [west, south, east, north] in degrees to Web Mercator metres. */
export function mercatorBox([west, south, east, north]) {
  const x = (lon) => R * Math.min(180, Math.max(-180, lon)) * Math.PI / 180;
  const y = (lat) => R * Math.log(Math.tan(Math.PI / 4 + Math.min(85, Math.max(-85, lat)) * Math.PI / 360));
  const box = [x(west), y(south), x(east), y(north)];
  if (!box.every(Number.isFinite) || !(box[2] > box[0]) || !(box[3] > box[1])) throw new RangeError('the area on screen is not valid');
  return box;
}

// The layer's own map request, as a small see-through picture of the box: where there is no pass it stays empty.
function lookUrl(layer, date, box) {
  const url = new URL(toDatedSource(layer, date).tiles[0].replace('&BBOX={bbox-epsg-3857}', ''));
  for (const [k, v] of Object.entries({ WIDTH: LOOK_PX, HEIGHT: LOOK_PX, FORMAT: 'image/png', TRANSPARENT: 'true', BBOX: box.join(',') })) {
    url.searchParams.set(k, String(v));
  }
  return url.href;
}

async function hasPicture(url, { fetchImpl, readPixels, signal, timeoutMs }) {
  const ctrl = new AbortController();
  const stop = () => ctrl.abort();
  const timer = setTimeout(stop, timeoutMs);
  if (signal) { if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true }); }
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (res.status === 404) return false;
    if (!res.ok) throw new NetError('HTTP', `server answered ${res.status}`);
    // A day outside what the service holds is answered with a text document.
    if (!(res.headers.get('content-type') || '').startsWith('image/png')) return false;
    const rgba = await readPixels(await readCapped(res, ctrl, MAX_BYTES));
    let covered = 0;
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] > 0) covered++;
    return covered >= MIN_SHARE * LOOK_PX * LOOK_PX;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', stop);
  }
}

/**
 * The first day with a picture of the area, starting at `from` and going back (step -1) or forward (step 1), never
 * after `last`. bounds: [west, south, east, north] in degrees. Returns the date, or null if none was found.
 */
export async function findPictureDay({ layer, bounds, from, step, last, signal, timeoutMs = 15000,
  fetchImpl = globalThis.fetch, readPixels = filePixels }) {
  if (step !== 1 && step !== -1) throw new RangeError('step must be 1 or -1');
  const box = mercatorBox(bounds);
  for (let i = 0; i < MAX_DAYS; i++) {
    const date = shiftDate(from, i * step);
    if (date > last) break;
    if (await hasPicture(lookUrl(layer, date, box), { fetchImpl, readPixels, signal, timeoutMs })) return date;
  }
  return null;
}
