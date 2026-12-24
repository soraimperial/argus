// IPMA's rain radar for mainland Portugal: one see-through picture every 5 minutes, the last 3 hours.
// The server lets a page show the pictures but not read them, so they are laid over the map as plain images
// and there is no value under the pointer. WEATHER.md 6.5.

const BASE = 'https://www.ipma.pt/resources.www/transf/radar/por';
const MINUTE_MS = 60000;
export const EVERY = 5; // minutes
export const WINDOW = 180; // minutes
const SEARCH = 12; // pictures looked for, going back from now, before the radar counts as unavailable
const TIMEOUT_MS = 20000;
const OLD_MS = 20 * MINUTE_MS; // the usual delay is about 3 minutes

// Corners of the pictures in degrees, as on IPMA's page; the pictures are in Web Mercator, like the map.
export const CORNERS = Object.freeze({ west: -12.454795, east: -4.345465, south: 34.011513, north: 43.792862 });
export const SIZE = Object.freeze({ width: 1500, height: 2331 });

// Colours read from the middle of each band of IPMA's legend; limits are the lower ends, mm/h.
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const KEY = Object.freeze({
  limits: [0.05, 0.1, 0.5, 1, 2, 4, 6, 8, 10, 20, 30, 40, 50, 70, 100, 200], unit: 'mm/h', every: 1,
  colours: [null, ...['#0078e7', '#00b8ba', '#00988c', '#008a4f', '#00ac2e', '#00d616', '#15f519', '#91ff21',
    '#fff310', '#ffd300', '#ffa600', '#ff7a00', '#f93d00', '#db0818', '#e400b1', '#ff00ff'].map(hex)],
});

export const CREDIT = '<a href="https://www.ipma.pt" target="_blank" rel="noopener noreferrer"><img src="https://www.ipma.pt/export/sites/ipma/bin/icons/logos/logo_ipma_leaflet_170x40.png" alt="IPMA" height="12"> Radar: IPMA</a>';

/** Address of the picture of a time (ms), which must be a whole 5 minutes. File names are in UTC. */
export function pictureUrl(time) {
  if (!Number.isSafeInteger(time) || time <= 0 || time % (EVERY * MINUTE_MS)) throw new RangeError('no radar picture has this time');
  return `${BASE}/pcr-${new Date(time).toISOString().slice(0, 16).replace(':', '')}.png`;
}

/** Whether the newest picture is much older than usual. */
export const isOld = (time, now) => now - time > OLD_MS;

/** The CSS transform that lays a picture on the flat map. project([lng, lat]) gives { x, y } on screen. */
export function placement(project) {
  const { west, east, south, north } = CORNERS, { width: w, height: h } = SIZE;
  const o = project([west, north]), r = project([east, north]), d = project([west, south]);
  return `matrix(${[(r.x - o.x) / w, (r.y - o.y) / w, (d.x - o.x) / h, (d.y - o.y) / h, o.x, o.y].map((v) => Number(v.toFixed(6))).join(', ')})`;
}

export class RadarError extends Error { constructor(code) { super(`radar: ${code}`); this.code = code; } }

/** Loads one picture as an <img>. A browser does not say why a picture failed: MISSING also stands for "no connection". */
export function loadPicture(url, { signal, timeoutMs = TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const img = document.createElement('img');
    const end = (fn, value) => { clearTimeout(timer); img.onload = img.onerror = null; signal?.removeEventListener('abort', stop); fn(value); };
    const fail = (code) => { end(reject, new RadarError(code)); img.removeAttribute('src'); };
    const stop = () => fail('ABORTED');
    if (signal?.aborted) { reject(new RadarError('ABORTED')); return; }
    signal?.addEventListener('abort', stop);
    const timer = setTimeout(() => fail('TIMEOUT'), timeoutMs);
    img.onerror = () => fail('MISSING');
    img.onload = () => {
      if (img.naturalWidth !== SIZE.width || img.naturalHeight !== SIZE.height) fail('SIZE'); // another picture would land in the wrong place
      else end(resolve, img);
    };
    img.alt = '';
    img.src = url;
  });
}

/** The source of the pictures; it keeps those of the last 3 hours. */
export function createRadar({ load = loadPicture, now = Date.now } = {}) {
  const kept = new Map();
  let newestTime = null;

  async function picture(time, signal) {
    if (!kept.has(time)) kept.set(time, await load(pictureUrl(time), { signal }));
    for (const t of kept.keys()) if (t < now() - (WINDOW + SEARCH * EVERY) * MINUTE_MS) kept.delete(t);
    return kept.get(time);
  }

  /** Time (ms) of the newest picture. */
  async function newest(signal) {
    const step = EVERY * MINUTE_MS, last = Math.floor(now() / step) * step;
    for (let i = 0; i < SEARCH; i++) {
      const time = last - i * step;
      if (newestTime !== null && time <= newestTime) return newestTime;
      try {
        await picture(time, signal);
        newestTime = time;
        return time;
      } catch (err) { if (err.code !== 'MISSING') throw err; }
    }
    throw new RadarError('MISSING');
  }

  return { newest, picture, kept: () => kept.size };
}
