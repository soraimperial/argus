// IPMA's AROME model (AROME-PT, 48 hours, runs at 00 and 12 UTC) at one point, from IPMA's MF2 map service
// (mf2.ipma.pt): a WMS "GetFeatureInfo" request for the six variables of the model comparison.
// The service is IPMA's and may change or go away: every caller must treat a failure as "no AROME-PT", not as an error.
import { fetchJson } from './net.js';
import { COMPARE_VARS, AROME_ID } from './models.js';

const BASE = 'https://mf2.ipma.pt/services';
const HOUR = 3_600_000;
const RUN_STEP = 12 * HOUR; // runs at 00 and 12 UTC
export const AROME_HOURS = 48;
const MIN_HOURS = 24; // fewer usable temperature hours than this and the answer is refused
const R = 6378137; // Web Mercator sphere radius, metres

// Layer of each comparison variable (the names IPMA's own map uses). Units match the Open-Meteo request: °C, km/h, hPa, mm per hour.
export const AROME_LAYERS = {
  temperature_2m: 'arome.2m.temperature.continent',
  dew_point_2m: 'arome.2m.dewpoint.continent',
  relative_humidity_2m: 'arome.2m.relative_humidity.continent',
  wind_speed_10m: 'arome.10m.windintensity.continent',
  wind_gusts_10m: 'arome.10m.gustintensity.continent',
  pressure_msl: 'arome.2m.pressure.continent',
  precipitation: 'arome.0m.precipitation.continent',
};

// The wind direction comes from the wind layer that gives [u, v] (east and north parts, m/s): direction = where it blows from.
export const AROME_WIND_LAYER = 'arome.10m.windbarbs.continent';
export const AROME_VARS = [...Object.keys(AROME_LAYERS), 'wind_direction_10m'];
/** Compass degrees (0 = from the north, 90 = from the east) the wind blows FROM, for east/north parts u, v; null for a calm or bad pair. */
export function windFrom(u, v) {
  if (!Number.isFinite(u) || !Number.isFinite(v) || Math.hypot(u, v) < 0.05) return null;
  return (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360;
}

// Area of the mainland layers, from the service's own capabilities (degrees).
const AREA = { west: -12.8, east: -1.2015, south: 33.9936, north: 44.8 };

const iso = (ms) => new Date(ms).toISOString().slice(0, 19); // UTC, no milliseconds, no Z: as IPMA's own page writes it

/** The two newest possible runs, newest first (the newest may not be published yet). now: ms. */
export function runCandidates(now = Date.now()) {
  const newest = Math.floor(now / RUN_STEP) * RUN_STEP;
  return [newest, newest - RUN_STEP];
}

/** The address of the point request for a run (ms, on 00 or 12 UTC). */
export function aromeUrl(lat, lon, runMs) {
  if (!(lat >= AREA.south && lat <= AREA.north) || !(lon >= AREA.west && lon <= AREA.east)) throw new RangeError('point outside the AROME-PT area');
  if (!Number.isFinite(runMs) || runMs % RUN_STEP !== 0) throw new RangeError('run must be 00 or 12 UTC');
  const x = lon * Math.PI / 180 * R;
  const y = Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * R;
  const half = 500; // a box of 1 km around the point, the pixel in its middle is asked
  const times = Array.from({ length: AROME_HOURS }, (_, k) => iso(runMs + k * HOUR));
  const u = new URL(BASE);
  const p = u.searchParams;
  p.set('service', 'WMS'); p.set('version', '1.3.0'); p.set('request', 'GetFeatureInfo');
  p.set('srs', 'EPSG:3857'); p.set('info_format', 'application/json');
  p.set('reference_time', iso(runMs)); p.set('time', times.join(','));
  p.set('width', '101'); p.set('height', '101');
  p.set('bbox', [x - half, y - half, x + half, y + half].map((v) => v.toFixed(1)).join(','));
  p.set('i', '50'); p.set('j', '50');
  p.set('query_layers', [...Object.values(AROME_LAYERS), AROME_WIND_LAYER].join(','));
  return u.href;
}

/**
 * Checks an answer. The service lists the hours in no order and may add stray ones, so rows are placed by time:
 * only the 48 hours of the run count. A value that is not a number or is out of range is missing (null), tiny negative
 * rain is 0. Fewer than 24 usable temperature hours refuses the answer.
 * Returns { run (ms), time: [48 ms], values: { variable: [48 numbers or null] } }.
 */
export function parseArome(json, runMs) {
  const rows = json && Array.isArray(json.data) ? json.data : null;
  if (!rows) throw new Error('AROME-PT answer has no data');
  const time = Array.from({ length: AROME_HOURS }, (_, k) => runMs + k * HOUR);
  const slot = new Map(time.map((t, k) => [t, k]));
  const values = Object.fromEntries(AROME_VARS.map((v) => [v, new Array(AROME_HOURS).fill(null)]));
  for (const r of rows) {
    if (!r || typeof r.datetime !== 'string') continue;
    const k = slot.get(Date.parse(`${r.datetime}:00Z`));
    if (k === undefined) continue;
    for (const [v, layer] of Object.entries(AROME_LAYERS)) {
      const x = r[layer];
      const [lo, hi] = COMPARE_VARS[v];
      if (typeof x === 'number' && x >= lo && x <= hi) values[v][k] = v === 'precipitation' ? Math.max(0, x) : x;
    }
    const w = r[AROME_WIND_LAYER];
    if (Array.isArray(w) && w.length === 2) values.wind_direction_10m[k] = windFrom(w[0], w[1]);
  }
  if (values.temperature_2m.filter((x) => x !== null).length < MIN_HOURS) throw new Error('AROME-PT answer has too few hours');
  return { run: runMs, time, values };
}

/**
 * The series on the hours of another time axis (ms): null where AROME-PT has no hour (it stops after 48 hours).
 * Returns { values: { variable: [numbers or null] }, hours } or null when fewer than 12 hours overlap.
 */
export function alignArome(arome, time) {
  const at = (t) => {
    const k = (t - arome.time[0]) / HOUR;
    return Number.isInteger(k) && k >= 0 && k < AROME_HOURS ? k : -1;
  };
  const values = Object.fromEntries(AROME_VARS.map((v) => [v, time.map((t) => { const k = at(t); return k < 0 ? null : arome.values[v][k]; })]));
  const hours = values.temperature_2m.filter((x) => x !== null).length;
  return hours < 12 ? null : { values, hours };
}

/**
 * A model-comparison answer (see models.js parseModels) with AROME-PT added as one more model, on the same hours.
 * Returns the answer unchanged when there is no AROME-PT or too little of it overlaps.
 */
export function addArome(data, arome) {
  const al = arome ? alignArome(arome, data.time) : null;
  if (!al) return data;
  // A chart cannot draw a line with no number at all (the whole tab would fail): AROME-PT is left out unless every charted
  // variable has at least one value on these hours. The wind direction is an arrow in the readout, not a chart.
  const charted = Object.keys(data.values).filter((v) => v !== 'wind_direction_10m');
  if (!charted.every((v) => al.values[v] && al.values[v].some((x) => x !== null))) return data;
  return {
    ...data,
    models: [...data.models, AROME_ID],
    values: Object.fromEntries(Object.keys(data.values).map((v) => [v, { ...data.values[v], [AROME_ID]: al.values[v] }])),
  };
}

// ---------- IPMA fire indices (LSA SAF, from the same service): one value per day ----------

const DAY = 24 * HOUR;
export const FIRE_BACK = 7; // days before the reference day
export const FIRE_AHEAD = 3; // days after it
export const FIRE_DAYS = FIRE_BACK + 1 + FIRE_AHEAD;
// Layer and plausible range of each index (a value outside the range is treated as missing).
export const FIRE_LAYERS = {
  ffmc: ['lsasaf.ffmc.continent', 0, 101], dmc: ['lsasaf.dmc.continent', 0, 1000], dc: ['lsasaf.dc.continent', 0, 2000],
  isi: ['lsasaf.isi.continent', 0, 200], bui: ['lsasaf.bui.continent', 0, 1000], fwi: ['lsasaf.fwi.continent', 0, 300],
};
const MIN_FIRE_DAYS = 3; // fewer days with an FWI than this and the answer is refused

/** The two newest reference days (00:00 UTC), newest first. now: ms. */
export function fireDayCandidates(now = Date.now()) {
  const today = Math.floor(now / DAY) * DAY;
  return [today, today - DAY];
}

/** The address of the fire-index request for a reference day (ms, 00:00 UTC): 7 days before, that day, 3 after. */
export function fireUrl(lat, lon, dayMs) {
  if (!(lat >= AREA.south && lat <= AREA.north) || !(lon >= AREA.west && lon <= AREA.east)) throw new RangeError('point outside the IPMA area');
  if (!Number.isFinite(dayMs) || dayMs % DAY !== 0) throw new RangeError('reference day must be 00:00 UTC');
  const x = lon * Math.PI / 180 * R;
  const y = Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * R;
  const half = 500;
  const times = Array.from({ length: FIRE_DAYS }, (_, k) => iso(dayMs + (k - FIRE_BACK) * DAY));
  const u = new URL(BASE);
  const p = u.searchParams;
  p.set('service', 'WMS'); p.set('version', '1.3.0'); p.set('request', 'GetFeatureInfo');
  p.set('srs', 'EPSG:3857'); p.set('info_format', 'application/json');
  p.set('reference_time', iso(dayMs)); p.set('time', times.join(','));
  p.set('width', '101'); p.set('height', '101');
  p.set('bbox', [x - half, y - half, x + half, y + half].map((v) => v.toFixed(1)).join(','));
  p.set('i', '50'); p.set('j', '50');
  p.set('query_layers', Object.values(FIRE_LAYERS).map((l) => l[0]).join(','));
  return u.href;
}

/**
 * Checks an answer: one list per index, each entry { "<layer>": number or null, datetime }. Entries are placed by day
 * (stray days are dropped); a value that is not a number or out of range is missing (null). Fewer than 3 days with an
 * FWI (city pixels are masked by IPMA) refuses the answer.
 * Returns { day (ms), time: [11 ms, 00:00 UTC of each day], values: { ffmc, dmc, dc, isi, bui, fwi: [11 numbers or null] } }.
 */
export function parseFire(json, dayMs) {
  if (!json || typeof json !== 'object') throw new Error('IPMA fire answer is empty');
  const time = Array.from({ length: FIRE_DAYS }, (_, k) => dayMs + (k - FIRE_BACK) * DAY);
  const slot = new Map(time.map((t, k) => [t, k]));
  const values = {};
  for (const [name, [layer, lo, hi]] of Object.entries(FIRE_LAYERS)) {
    values[name] = new Array(FIRE_DAYS).fill(null);
    const rows = json[name];
    if (!Array.isArray(rows)) continue;
    for (const r of rows) {
      if (!r || typeof r.datetime !== 'string') continue;
      const k = slot.get(Date.parse(`${r.datetime}:00Z`));
      const x = r[layer];
      if (k !== undefined && typeof x === 'number' && x >= lo && x <= hi) values[name][k] = x;
    }
  }
  if (values.fwi.filter((x) => x !== null).length < MIN_FIRE_DAYS) throw new Error('IPMA fire answer has too few days');
  return { day: dayMs, time, values };
}

/**
 * The daily values on the hours of another time axis (ms): each value stands for the whole UTC day of its stamp.
 * Returns { ffmc, dmc, dc, isi, bui, fwi: [numbers or null per hour] }, or null when no hour gets an FWI.
 */
export function alignFire(fire, time) {
  const out = {};
  for (const name of Object.keys(FIRE_LAYERS)) {
    out[name] = time.map((t) => {
      const k = (Math.floor(t / DAY) * DAY - fire.time[0]) / DAY;
      return k >= 0 && k < FIRE_DAYS ? fire.values[name][k] : null;
    });
  }
  return out.fwi.some((x) => x !== null) ? out : null;
}

/** IPMA's fire indices at a point: tries today, then yesterday as reference day. Throws when neither gives enough. */
export async function getFire(lat, lon, { signal, now, fetchImpl } = {}) {
  let last = new Error('no IPMA fire answer');
  for (const day of fireDayCandidates(now)) {
    try {
      return parseFire(await fetchJson(fireUrl(lat, lon, day), { signal, timeoutMs: 20000, maxBytes: 1_000_000, fetchImpl }), day);
    } catch (err) {
      if (signal && signal.aborted) throw err;
      last = err;
    }
  }
  throw last;
}

/** AROME-PT at a point: tries the newest run, then the one before it. Throws when neither gives enough. */
export async function getArome(lat, lon, { signal, now, fetchImpl } = {}) {
  let last = new Error('no AROME-PT run');
  for (const run of runCandidates(now)) {
    try {
      return parseArome(await fetchJson(aromeUrl(lat, lon, run), { signal, timeoutMs: 20000, maxBytes: 1_000_000, fetchImpl }), run);
    } catch (err) {
      if (signal && signal.aborted) throw err;
      last = err;
    }
  }
  throw last;
}
