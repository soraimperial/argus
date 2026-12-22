// Convection and cloud series for one point from Open-Meteo: the plain (single-run) forecast of several models.
// Not every model gives every variable (e.g. lifted index and boundary-layer height come from GFS only),
// so each series is kept or dropped on its own.
import { fetchJson } from './net.js';
import { cHaines } from './chaines.js';

const BASE = 'https://api.open-meteo.com/v1/forecast';

export const CONV_MODELS = ['ecmwf_ifs025', 'ncep_gfs_seamless', 'dwd_icon_seamless'];

// Variable: [lowest, highest] plausible value. A series with anything outside is dropped.
export const CONV_VARS = {
  cape: [-1, 10000], // J/kg; tiny negative values are rounding, shown as 0
  convective_inhibition: [-1, 5000], // J/kg, same
  cloud_cover_low: [0, 100],
  cloud_cover_mid: [0, 100],
  cloud_cover_high: [0, 100],
  lifted_index: [-20, 40],
  boundary_layer_height: [0, 10000], // m
};
// Upper-air inputs of the C-Haines index (chaines.js). They are asked for, checked, turned into the series
// "chaines_<model>" and not kept: a model needs all three, complete and in range, or it has no C-Haines.
export const CHAINES_INPUTS = {
  temperature_850hPa: [-60, 45], // °C
  temperature_700hPa: [-70, 35],
  dew_point_850hPa: [-90, 40],
};
const CLAMP_AT_ZERO = new Set(['cape', 'convective_inhibition']);

/**
 * A plain word for a value, after the National Weather Service Louisville page "Env Parameters and Indices"
 * (weather.gov/lmk/indices, read 2026-12-22). The page gives limits for CAPE and the lifted index and none for CIN,
 * so CIN is only "no cap" (0) or "cap". A value exactly on a limit goes to the less stable class (CAPE 1000 is "moderate", lifted index -3 is "moderate"); 0 CAPE is stable.
 * Returns the end of a locale key (stable, marginal, moderate, very, extreme, nocap, cap) or null for a variable
 * or value that has no word.
 */
export function convClass(variable, value) {
  if (!Number.isFinite(value)) return null;
  if (variable === 'cape') {
    if (value < 0) return null;
    if (value <= 0) return 'stable';
    return value < 1000 ? 'marginal' : value < 2500 ? 'moderate' : value < 3500 ? 'very' : 'extreme';
  }
  if (variable === 'lifted_index') {
    if (value > 0) return 'stable';
    return value > -3 ? 'marginal' : value > -6 ? 'moderate' : value > -9 ? 'very' : 'extreme';
  }
  if (variable === 'convective_inhibition') return value < 0 ? null : value === 0 ? 'nocap' : 'cap';
  return null;
}

export function convectionUrl(lat, lon, days = 7) {
  if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) throw new RangeError('point outside the map');
  if (!Number.isInteger(days) || days < 1 || days > 7) throw new RangeError('forecast days must be 1 to 7');
  const u = new URL(BASE);
  u.searchParams.set('latitude', lat.toFixed(4));
  u.searchParams.set('longitude', lon.toFixed(4));
  u.searchParams.set('hourly', [...Object.keys(CONV_VARS), ...Object.keys(CHAINES_INPUTS)].join(','));
  u.searchParams.set('models', CONV_MODELS.join(','));
  u.searchParams.set('timeformat', 'unixtime');
  u.searchParams.set('timezone', 'GMT');
  u.searchParams.set('forecast_days', String(days));
  return u.href;
}

/**
 * Checks an answer. A series is named "<variable>_<model>"; it is kept only when it is complete and in range.
 * At least one CAPE series must be left, else the answer is refused.
 * Also "chaines_<model>" (C-Haines index) for each model that has all three upper-air inputs.
 * Returns { time (ms), series: { "<variable>_<model>": [hourly numbers] } }.
 */
export function parseConvection(json) {
  const h = json && json.hourly;
  if (!h || !Array.isArray(h.time) || h.time.length < 1) throw new Error('convection answer has no hourly data');
  const n = h.time.length;
  const time = h.time.map((t) => {
    if (!Number.isFinite(t)) throw new Error('convection answer has a bad time');
    return t * 1000;
  });
  const series = {};
  for (const [v, [lo, hi]] of Object.entries(CONV_VARS)) {
    for (const m of CONV_MODELS) {
      const s = h[`${v}_${m}`];
      if (!Array.isArray(s) || s.length !== n || !s.every((x) => typeof x === 'number' && x >= lo && x <= hi)) continue;
      series[`${v}_${m}`] = CLAMP_AT_ZERO.has(v) ? s.map((x) => Math.max(0, x)) : s;
    }
  }
  for (const m of CONV_MODELS) {
    const inputs = Object.entries(CHAINES_INPUTS).map(([v, [lo, hi]]) => {
      const s = h[`${v}_${m}`];
      return Array.isArray(s) && s.length === n && s.every((x) => typeof x === 'number' && x >= lo && x <= hi) ? s : null;
    });
    if (inputs.every(Boolean)) series[`chaines_${m}`] = time.map((_, i) => cHaines(inputs[0][i], inputs[1][i], inputs[2][i]));
  }
  if (!Object.keys(series).some((k) => k.startsWith('cape_'))) throw new Error('convection answer has no complete CAPE series');
  return { time, series };
}

export async function getConvection(lat, lon, { days, signal } = {}) {
  return parseConvection(await fetchJson(convectionUrl(lat, lon, days), { signal, timeoutMs: 20000, maxBytes: 2_000_000 }));
}
