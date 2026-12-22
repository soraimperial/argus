// Rural fire danger (PIR, "Perigo de Incêndio Rural") by municipality, from IPMA's open-data files
// (api.ipma.pt/open-data/forecast/meteorology/rcm/rcm-d0.json, d1, d2; the files and the data field call it "rcm").
// One class from 1 to 5 per municipality and day, keyed by the 4-digit DICO code. The outlines of the municipalities
// (regions/portugal/concelhos.geojson, made by tools/pir/prepare.py from CAOP 2025) tell which municipality holds a point.
// The five class names are those of IPMA's PIR page, lowest first; that number 1 is the lowest is an inference, not
// stated on the page.
import { fetchJson } from './net.js';

const BASE = 'https://api.ipma.pt/open-data/forecast/meteorology/rcm/';
export const PIR_DAYS = 3; // rcm-d0, rcm-d1, rcm-d2 (d3 does not exist)
export const PIR_CLASSES = ['reduzido', 'moderado', 'elevado', 'muito_elevado', 'maximo']; // ends of locale keys, class 1 to 5
const MIN_VALID_SHARE = 0.5; // a feed with fewer valid municipalities than this share of its entries is refused

/** The end of the locale key of a class number (1 to 5), or null. */
export function pirClassKey(n) {
  return Number.isInteger(n) && n >= 1 && n <= PIR_CLASSES.length ? PIR_CLASSES[n - 1] : null;
}

export function pirUrl(day) {
  if (!Number.isInteger(day) || day < 0 || day >= PIR_DAYS) throw new RangeError(`day must be 0 to ${PIR_DAYS - 1}`);
  return `${BASE}rcm-d${day}.json`;
}

/**
 * Checks one daily file. Returns { date ("YYYY-MM-DD", the day the classes are for), run, classes: { "<dico>": 1..5 } }.
 * An entry with a bad code or a class outside 1 to 5 is left out (never guessed); the file is refused when it has no
 * date, no entries, or fewer valid entries than half of them.
 */
export function parsePir(json) {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) throw new Error('PIR answer is not an object');
  if (typeof json.dataPrev !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(json.dataPrev) || Number.isNaN(Date.parse(json.dataPrev))) throw new Error('PIR answer has no valid date');
  const local = json.local;
  if (local === null || typeof local !== 'object' || Array.isArray(local)) throw new Error('PIR answer has no municipalities');
  const classes = {};
  let total = 0;
  for (const [code, entry] of Object.entries(local)) {
    total += 1;
    const c = entry && entry.data && entry.data.rcm;
    if (/^\d{4}$/.test(code) && Number.isInteger(c) && c >= 1 && c <= PIR_CLASSES.length) classes[code] = c;
  }
  const valid = Object.keys(classes).length;
  if (total === 0 || valid === 0 || valid < total * MIN_VALID_SHARE) throw new Error('PIR answer has too few valid municipalities');
  return { date: json.dataPrev, run: typeof json.dataRun === 'string' ? json.dataRun : null, classes };
}

/**
 * The days of the feed (today, tomorrow, the day after), each null when its file could not be read.
 * Throws when none could.
 */
export async function getPir({ signal, fetchImpl } = {}) {
  const days = await Promise.all(Array.from({ length: PIR_DAYS }, (_, d) => (
    fetchJson(pirUrl(d), { signal, timeoutMs: 15000, maxBytes: 500_000, fetchImpl }).then(parsePir).catch((err) => {
      if (signal && signal.aborted) throw err;
      return null;
    })
  )));
  if (!days.some(Boolean)) throw new Error('no PIR file could be read');
  return { days };
}

// ---------- which municipality holds a point ----------

const validPoint = (p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;

function checkRing(ring) {
  if (!Array.isArray(ring) || ring.length < 4 || !ring.every(validPoint)) throw new Error('an outline has a bad ring');
  return ring;
}

/**
 * Checks the outline file (GeoJSON, features with properties dtmn and name, Polygon or MultiPolygon) and prepares it for
 * lookups. Returns { items: [{ dtmn, name, polygons: [[ring, hole, ...], ...], box: [minLon, minLat, maxLon, maxLat] }] }.
 */
export function parseConcelhos(json) {
  if (json === null || typeof json !== 'object' || json.type !== 'FeatureCollection' || !Array.isArray(json.features) || !json.features.length) throw new Error('outlines are not a feature collection');
  const seen = new Set();
  const items = json.features.map((f) => {
    const p = f && f.properties, g = f && f.geometry;
    if (!p || typeof p.dtmn !== 'string' || !/^\d{4}$/.test(p.dtmn) || typeof p.name !== 'string' || !p.name) throw new Error('an outline has no valid code and name');
    if (seen.has(p.dtmn)) throw new Error(`municipality ${p.dtmn} is repeated`);
    seen.add(p.dtmn);
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon') || !Array.isArray(g.coordinates) || !g.coordinates.length) throw new Error(`municipality ${p.dtmn} has no polygon`);
    const polygons = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((poly) => {
      if (!Array.isArray(poly) || !poly.length) throw new Error(`municipality ${p.dtmn} has an empty polygon`);
      return poly.map(checkRing);
    });
    let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
    for (const poly of polygons) for (const [x, y] of poly[0]) { minLon = Math.min(minLon, x); maxLon = Math.max(maxLon, x); minLat = Math.min(minLat, y); maxLat = Math.max(maxLat, y); }
    return { dtmn: p.dtmn, name: p.name, polygons, box: [minLon, minLat, maxLon, maxLat] };
  });
  return { items };
}

function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The municipality that holds the point: { dtmn, name }, or null (outside mainland Portugal, or a bad point). */
export function concelhoAt(index, lon, lat) {
  if (!index || !Array.isArray(index.items) || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  for (const it of index.items) {
    const [x0, y0, x1, y1] = it.box;
    if (lon < x0 || lon > x1 || lat < y0 || lat > y1) continue;
    for (const poly of it.polygons) {
      if (inRing(poly[0], lon, lat) && !poly.slice(1).some((hole) => inRing(hole, lon, lat))) return { dtmn: it.dtmn, name: it.name };
    }
  }
  return null;
}

/** The class of a municipality on each day of the feed: [{ date, cls (1 to 5 or null) }, ...] (null days are left out). */
export function pirFor(pir, dtmn) {
  if (!pir || !Array.isArray(pir.days)) return [];
  return pir.days.filter(Boolean).map((d) => ({ date: d.date, cls: d.classes[dtmn] ?? null }));
}

export async function loadConcelhos(url, { signal } = {}) {
  return parseConcelhos(await fetchJson(url, { signal, timeoutMs: 20000, maxBytes: 3_000_000 }));
}
