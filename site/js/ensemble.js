// Ensemble forecast for one point from Open-Meteo (all members of one model). Data: model output, not observation.
import { fetchJson } from './net.js';

const BASE = 'https://ensemble-api.open-meteo.com/v1/ensemble';

// Model ids as the service names them (ecmwf_ifs025 was read back by the access test; others are added after a test).
export const ENSEMBLE_MODELS = ['ecmwf_ifs025'];

// Variable: [lowest, highest] plausible value. Anything outside is treated as missing.
export const ENSEMBLE_VARS = {
  temperature_2m: [-80, 60],
  dew_point_2m: [-90, 50],
  wind_speed_10m: [0, 250],
  wind_gusts_10m: [0, 400],
  precipitation: [-0.5, 300], // the model sometimes gives -0.01 to -0.05 mm (rounding): shown as 0, anything below -0.5 is refused
  pressure_msl: [850, 1100],
};

export function ensembleUrl(lat, lon, model = ENSEMBLE_MODELS[0], days = 7) {
  if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) throw new RangeError('point outside the map');
  if (!ENSEMBLE_MODELS.includes(model)) throw new RangeError('unknown ensemble model');
  if (!Number.isInteger(days) || days < 1 || days > 15) throw new RangeError('forecast days must be 1 to 15');
  const u = new URL(BASE);
  u.searchParams.set('latitude', lat.toFixed(4));
  u.searchParams.set('longitude', lon.toFixed(4));
  u.searchParams.set('hourly', Object.keys(ENSEMBLE_VARS).join(','));
  u.searchParams.set('models', model);
  u.searchParams.set('wind_speed_unit', 'kmh');
  u.searchParams.set('timeformat', 'unixtime');
  u.searchParams.set('timezone', 'GMT');
  u.searchParams.set('forecast_days', String(days));
  return u.href;
}

/**
 * Checks an ensemble answer. Series of a variable are its plain key (the first forecast) and
 * "<variable>_memberNN" keys. A series with any value out of range or missing is dropped whole;
 * a variable needs at least 2 good series, otherwise the answer is refused.
 * Returns { time (ms), members: { variable: [Array of hourly numbers, one per member] }, count } where count = fewest members over variables.
 */
export function parseEnsemble(json) {
  const h = json && json.hourly;
  if (!h || !Array.isArray(h.time) || h.time.length < 1) throw new Error('ensemble answer has no hourly data');
  const n = h.time.length;
  const time = h.time.map((t) => {
    if (!Number.isFinite(t)) throw new Error('ensemble answer has a bad time');
    return t * 1000;
  });
  const members = {};
  let count = Infinity;
  for (const [v, [lo, hi]] of Object.entries(ENSEMBLE_VARS)) {
    const keys = Object.keys(h).filter((k) => k === v || (k.startsWith(`${v}_member`) && /^\d+$/.test(k.slice(v.length + 7))));
    const good = keys.map((k) => h[k]).filter((s) => Array.isArray(s) && s.length === n
      && s.every((x) => typeof x === 'number' && x >= lo && x <= hi));
    if (good.length < 2) throw new Error(`ensemble answer has too few usable series for ${v}`);
    members[v] = v === 'precipitation' ? good.map((s) => s.map((x) => Math.max(0, x))) : good;
    count = Math.min(count, good.length);
  }
  return { time, members, count };
}

/** Per hour: lowest, 10th, 50th, 90th percentile and highest over the members (nearest-rank, no blending). */
export function spread(series) {
  if (!Array.isArray(series) || series.length < 2) throw new Error('need at least 2 members');
  const n = series[0].length;
  const pick = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
  const out = { min: [], p10: [], p50: [], p90: [], max: [] };
  for (let i = 0; i < n; i++) {
    const col = series.map((s) => s[i]).sort((a, b) => a - b);
    out.min.push(col[0]); out.p10.push(pick(col, 0.1)); out.p50.push(pick(col, 0.5));
    out.p90.push(pick(col, 0.9)); out.max.push(col[col.length - 1]);
  }
  return out;
}

export async function getEnsemble(lat, lon, { model, days, signal } = {}) {
  return parseEnsemble(await fetchJson(ensembleUrl(lat, lon, model, days), { signal, timeoutMs: 20000, maxBytes: 3_000_000 }));
}
