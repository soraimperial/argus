// Hot-Dry-Windy index series for one point from Open-Meteo: the plain (single-run) forecast of several models.
// The calculation itself is in hdw.js. Not every model has every pressure level (ECMWF IFS 0.25 has 1000, 925 and
// 850 hPa but not 975, 950 or 900), so a level is kept or dropped on its own; a model needs the surface values complete.
import { fetchJson } from './net.js';
import { hdw } from './hdw.js';

const BASE = 'https://api.open-meteo.com/v1/forecast';

export const HDW_MODELS = ['ecmwf_ifs025', 'ncep_gfs_seamless', 'dwd_icon_seamless'];
export const HDW_LEVELS = [1000, 975, 950, 925, 900, 850]; // hPa
const SURFACE_VARS = ['surface_pressure', 'temperature_2m', 'dew_point_2m', 'wind_speed_10m'];
const LEVEL_VARS = ['temperature', 'dew_point', 'wind_speed'];
const P_RANGE = [300, 1100]; // hPa, plausible surface pressure

export function hdwUrl(lat, lon, days = 7) {
  if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) throw new RangeError('point outside the map');
  if (!Number.isInteger(days) || days < 1 || days > 7) throw new RangeError('forecast days must be 1 to 7');
  const vars = [...SURFACE_VARS, ...HDW_LEVELS.flatMap((p) => LEVEL_VARS.map((v) => `${v}_${p}hPa`))];
  const u = new URL(BASE);
  u.searchParams.set('latitude', lat.toFixed(4));
  u.searchParams.set('longitude', lon.toFixed(4));
  u.searchParams.set('hourly', vars.join(','));
  u.searchParams.set('models', HDW_MODELS.join(','));
  u.searchParams.set('wind_speed_unit', 'ms');
  u.searchParams.set('timeformat', 'unixtime');
  u.searchParams.set('timezone', 'GMT');
  u.searchParams.set('forecast_days', String(days));
  return u.href;
}

const isSeries = (s, n) => Array.isArray(s) && s.length === n;

/**
 * Checks an answer and computes the hourly HDW of each model.
 * Returns { time (ms), series: { "hdw_<model>": [hourly HDW in hPa m/s, null where it cannot be computed] },
 *           levels: { "<model>": [pressure levels used] } }.
 * A model is kept only when its four surface series have the right length and at least one hour gives a value.
 * An hour with a missing or out-of-range number gives null (never a guess). A level whose three series are not all
 * arrays of the right length is dropped for that model. Throws when no model is left.
 */
export function parseHdw(json) {
  const h = json && json.hourly;
  if (!h || !Array.isArray(h.time) || h.time.length < 1) throw new Error('HDW answer has no hourly data');
  const n = h.time.length;
  const time = h.time.map((t) => {
    if (!Number.isFinite(t)) throw new Error('HDW answer has a bad time');
    return t * 1000;
  });
  const series = {};
  const levels = {};
  for (const m of HDW_MODELS) {
    const sfc = SURFACE_VARS.map((v) => h[`${v}_${m}`]);
    if (!sfc.every((s) => isSeries(s, n))) continue;
    const lv = HDW_LEVELS
      .map((p) => ({ p, s: LEVEL_VARS.map((v) => h[`${v}_${p}hPa_${m}`]) }))
      // Open-Meteo answers a level a model does not have as a series of null: that level is absent, not a gap.
      .filter((l) => l.s.every((s) => isSeries(s, n) && s.some((x) => x !== null)));
    const values = time.map((_, i) => {
      const [p0, t, td, wind] = sfc.map((s) => s[i]);
      if (!(p0 >= P_RANGE[0] && p0 <= P_RANGE[1])) return null;
      const r = hdw(
        { p: p0, t, td, wind },
        lv.map((l) => ({ p: l.p, t: l.s[0][i], td: l.s[1][i], wind: l.s[2][i] })),
      );
      return r ? r.hdw : null;
    });
    if (!values.some((x) => x !== null)) continue;
    series[`hdw_${m}`] = values;
    levels[m] = lv.map((l) => l.p);
  }
  if (!Object.keys(series).length) throw new Error('HDW answer has no usable series');
  return { time, series, levels };
}

/**
 * The HDW of one model at exactly the hours of `time` (ms, hourly): { "<model>": [value or null] } for every model of the
 * answer. An hour the answer does not cover is null (a gap in the chart, never a guess). Returns null for a bad input.
 */
export function alignHdw(hdwData, time) {
  if (!hdwData || !Array.isArray(hdwData.time) || !hdwData.series || !Array.isArray(time)) return null;
  const at = new Map(hdwData.time.map((t, i) => [t, i]));
  const out = {};
  for (const m of HDW_MODELS) {
    const s = hdwData.series[`hdw_${m}`];
    if (!s) continue;
    out[m] = time.map((t) => (at.has(t) && Number.isFinite(s[at.get(t)]) ? s[at.get(t)] : null));
  }
  return out;
}

/**
 * Of the sources shown in the Fire tab, those with at least one HDW value (IPMA has none, and a model may lack it).
 * A chart cannot draw a line with no value at all, so only these go into the HDW chart.
 * series: { "<source>": { hdw: [numbers or null] } }.
 */
export function hdwSources(shown, series) {
  if (!Array.isArray(shown) || !series) return [];
  return shown.filter((m) => series[m] && Array.isArray(series[m].hdw) && series[m].hdw.some(Number.isFinite));
}

export async function getHdw(lat, lon, { days, signal } = {}) {
  return parseHdw(await fetchJson(hdwUrl(lat, lon, days), { signal, timeoutMs: 20000, maxBytes: 3_000_000 }));
}
