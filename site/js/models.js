// Model comparison for one point from Open-Meteo: the plain (single-run) forecast of several models side by side.
import { fetchJson } from './net.js';

const BASE = 'https://api.open-meteo.com/v1/forecast';

// Model ids as the service names them; the order is the order of the colours on screen.
export const COMPARE_MODELS = ['ecmwf_ifs025', 'ncep_gfs_seamless', 'dwd_icon_seamless'];
// IPMA's own AROME (AROME-PT) is not from Open-Meteo: mf2.js fetches it and adds it to an answer. Order = order of the colours on screen.
export const AROME_ID = 'ipma_arome';
export const ALL_MODELS = [...COMPARE_MODELS, AROME_ID];

// Variable: [lowest, highest] plausible value. Anything outside is treated as missing.
export const COMPARE_VARS = {
  temperature_2m: [-80, 60],
  dew_point_2m: [-90, 50],
  relative_humidity_2m: [0, 100],
  wind_speed_10m: [0, 250],
  wind_direction_10m: [0, 360], // where the wind comes from, degrees; shown as an arrow beside the speed, no chart
  wind_gusts_10m: [0, 400],
  pressure_msl: [850, 1100],
  precipitation: [-0.5, 300], // tiny negative values are model rounding: shown as 0
};

export function modelsUrl(lat, lon, days = 7) {
  if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) throw new RangeError('point outside the map');
  if (!Number.isInteger(days) || days < 1 || days > 7) throw new RangeError('forecast days must be 1 to 7');
  const u = new URL(BASE);
  u.searchParams.set('latitude', lat.toFixed(4));
  u.searchParams.set('longitude', lon.toFixed(4));
  u.searchParams.set('hourly', Object.keys(COMPARE_VARS).join(','));
  u.searchParams.set('models', COMPARE_MODELS.join(','));
  u.searchParams.set('wind_speed_unit', 'kmh');
  u.searchParams.set('timeformat', 'unixtime');
  u.searchParams.set('timezone', 'GMT');
  u.searchParams.set('forecast_days', String(days));
  return u.href;
}

/**
 * Checks an answer. A series is named "<variable>_<model>". A model is kept only when all its series are complete and in
 * range, so every chart shows the same models; fewer than 2 such models refuses the answer.
 * Returns { time (ms), models: [kept ids, in COMPARE_MODELS order], values: { variable: { model: [hourly numbers] } } }.
 */
export function parseModels(json) {
  const h = json && json.hourly;
  if (!h || !Array.isArray(h.time) || h.time.length < 1) throw new Error('model answer has no hourly data');
  const n = h.time.length;
  const time = h.time.map((t) => {
    if (!Number.isFinite(t)) throw new Error('model answer has a bad time');
    return t * 1000;
  });
  const models = [];
  const values = Object.fromEntries(Object.keys(COMPARE_VARS).map((v) => [v, {}]));
  for (const m of COMPARE_MODELS) {
    const own = {};
    let good = true;
    for (const [v, [lo, hi]] of Object.entries(COMPARE_VARS)) {
      const s = h[`${v}_${m}`];
      if (!Array.isArray(s) || s.length !== n || !s.every((x) => typeof x === 'number' && x >= lo && x <= hi)) { good = false; break; }
      own[v] = v === 'precipitation' ? s.map((x) => Math.max(0, x)) : s;
    }
    if (!good) continue;
    models.push(m);
    for (const v of Object.keys(COMPARE_VARS)) values[v][m] = own[v];
  }
  if (models.length < 2) throw new Error('model answer has fewer than 2 complete models');
  return { time, models, values };
}

export async function getModels(lat, lon, { days, signal } = {}) {
  return parseModels(await fetchJson(modelsUrl(lat, lon, days), { signal, timeoutMs: 20000, maxBytes: 2_000_000 }));
}

/** The models to show from a saved choice: the known ones in the fixed order; all of them when nothing usable was saved. */
export function cleanSelection(raw) {
  const ok = Array.isArray(raw) ? ALL_MODELS.filter((m) => raw.includes(m)) : [];
  return ok.length ? ok : [...ALL_MODELS];
}

/**
 * A click on a model's button: turns it off, or on when `available` (the models the answer holds) has it.
 * At least one model always stays on, and an unknown model changes nothing. Returns the new list in the fixed order.
 */
export function toggleModel(on, model, available = ALL_MODELS) {
  if (!ALL_MODELS.includes(model) || !Array.isArray(on)) return on;
  let next;
  if (on.includes(model)) next = on.filter((m) => m !== model);
  else if (available.includes(model)) next = [...on, model];
  else return on;
  return next.length ? ALL_MODELS.filter((m) => next.includes(m)) : on;
}

// ---------- the Fire tab: Argus's FWI driven by one weather model each, and IPMA's own daily values ----------

export const IPMA_FIRE_ID = 'ipma';
export const FIRE_SOURCES = [...COMPARE_MODELS, IPMA_FIRE_ID]; // fixed order = order of the buttons and colours
export const DEFAULT_FIRE_SOURCES = ['dwd_icon_seamless']; // one line set at first, more on request

/** The sources to show from a saved choice: the known ones in the fixed order; the default (ICON alone) when nothing usable was saved. */
export function cleanFireSelection(raw) {
  const ok = Array.isArray(raw) ? FIRE_SOURCES.filter((m) => raw.includes(m)) : [];
  return ok.length ? ok : [...DEFAULT_FIRE_SOURCES];
}

/** A click on a source's button: off, or on when `available` has it; at least one source always stays on. */
export function toggleFireSource(on, source, available = FIRE_SOURCES) {
  if (!FIRE_SOURCES.includes(source) || !Array.isArray(on)) return on;
  let next;
  if (on.includes(source)) next = on.filter((m) => m !== source);
  else if (available.includes(source)) next = [...on, source];
  else return on;
  return next.length ? FIRE_SOURCES.filter((m) => next.includes(m)) : on;
}
