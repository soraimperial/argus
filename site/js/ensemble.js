// Ensemble forecast for one point from Open-Meteo (all members of one model). Data: model output, not observation.
import { fetchJson } from './net.js';
import { createQueue, patiently } from './queue.js';

const BASE = 'https://ensemble-api.open-meteo.com/v1/ensemble';

// The model of a button (ids of models.js) -> its ensemble, as the ensemble service names it. The single-run ids of GFS
// and ICON are accepted there too, but give one series only.
export const ENSEMBLE_OF = { ecmwf_ifs025: 'ecmwf_ifs025', ncep_gfs_seamless: 'ncep_gefs_seamless', dwd_icon_seamless: 'icon_seamless' };
export const ENSEMBLE_MODELS = Object.values(ENSEMBLE_OF);
const MIN_HOURS = 24; // a variable that ends earlier than this is refused

/** The model button kept in the browser, or ECMWF when nothing valid is kept. */
export const cleanEnsembleModel = (saved) => (typeof saved === 'string' && Object.hasOwn(ENSEMBLE_OF, saved) ? saved : 'ecmwf_ifs025');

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

function hoursHeld(s, n, lo, hi) {
  if (!Array.isArray(s) || s.length !== n) return 0;
  let end = n;
  while (end > 0 && s[end - 1] === null) end--;
  for (let i = 0; i < end; i++) if (typeof s[i] !== 'number' || !(s[i] >= lo && s[i] <= hi)) return 0;
  return end;
}

/**
 * Checks an ensemble answer. Series of a variable are its plain key (the first forecast) and
 * "<variable>_memberNN" keys. A model may give a variable for fewer hours than the others (ICON gusts): it then ends, for
 * every member, at the last hour that at least half of its series reach, and the later hours are null. A series with a value
 * out of range or missing before that end is dropped whole; a variable needs at least 2 good series and 24 hours (or the
 * whole forecast when that is shorter), otherwise the answer is refused.
 * Returns { time (ms), members: { variable: [Array of hourly numbers or null, one per member] }, count, ends } where count =
 * fewest members over variables and ends = { variable: ms of its last hour } for the variables that end early.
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
  const ends = {};
  let count = Infinity;
  for (const [v, [lo, hi]] of Object.entries(ENSEMBLE_VARS)) {
    const keys = Object.keys(h).filter((k) => k === v || (k.startsWith(`${v}_member`) && /^\d+$/.test(k.slice(v.length + 7))));
    // Hours each series holds: all of them, up to a tail of nulls, or none when a value is bad or missing in between.
    const held = keys.map((k) => ({ s: h[k], hours: hoursHeld(h[k], n, lo, hi) })).filter((x) => x.hours > 0);
    const end = held.map((x) => x.hours).sort((a, b) => b - a)[Math.ceil(held.length / 2) - 1] ?? 0;
    const good = held.filter((x) => x.hours >= end).map((x) => x.s);
    if (good.length < 2 || end < Math.min(n, MIN_HOURS)) throw new Error(`ensemble answer has too few usable series for ${v}`);
    members[v] = good.map((s) => s.map((x, i) => (i >= end ? null : v === 'precipitation' ? Math.max(0, x) : x)));
    if (end < n) ends[v] = time[end - 1];
    count = Math.min(count, good.length);
  }
  return { time, members, count, ends };
}

/** Per hour: lowest, 10th, 50th, 90th percentile and highest over the members (nearest-rank, no blending); null at an hour a member has no value for. */
export function spread(series) {
  if (!Array.isArray(series) || series.length < 2) throw new Error('need at least 2 members');
  const n = series[0].length;
  const pick = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
  const out = { min: [], p10: [], p50: [], p90: [], max: [] };
  for (let i = 0; i < n; i++) {
    const col = series.map((s) => s[i]);
    if (col.includes(null)) { for (const k of Object.keys(out)) out[k].push(null); continue; }
    col.sort((a, b) => a - b);
    out.min.push(col[0]); out.p10.push(pick(col, 0.1)); out.p50.push(pick(col, 0.5));
    out.p90.push(pick(col, 0.9)); out.max.push(col[col.length - 1]);
  }
  return out;
}

export async function getEnsemble(lat, lon, { model, days, signal } = {}) {
  return parseEnsemble(await fetchJson(ensembleUrl(lat, lon, model, days), { signal, timeoutMs: 60000, maxBytes: 3_000_000 }));
}

// The service answers one request at a time for each address, and one given up keeps its place there (see queue.js): so
// one download after another, and one that has started is left to finish.
const queue = createQueue();

/** getEnsemble through the queue; `signal` only stops a download that has not started yet. */
export function askEnsemble(lat, lon, { model = ENSEMBLE_MODELS[0], signal } = {}) {
  return queue.add(`${lat},${lon},${model}`, (s) => patiently(() => getEnsemble(lat, lon, { model }), { signal: s }), signal);
}
