// Air quality for one point from Open-Meteo (Copernicus CAMS model forecasts): particles and carbon monoxide, hourly.
import { fetchJson } from './net.js';

const BASE = 'https://air-quality-api.open-meteo.com/v1/air-quality';

// Variable: [lowest, highest] plausible value in µg/m³. Anything outside is treated as missing.
export const AIR_VARS = { pm10: [0, 3000], pm2_5: [0, 3000], carbon_monoxide: [0, 200000] };

export function airUrl(lat, lon, pastDays = 14, forecastDays = 3) {
  if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) throw new RangeError('point outside the map');
  if (!Number.isInteger(pastDays) || pastDays < 0 || pastDays > 92) throw new RangeError('past days must be 0 to 92');
  if (!Number.isInteger(forecastDays) || forecastDays < 1 || forecastDays > 7) throw new RangeError('forecast days must be 1 to 7');
  const u = new URL(BASE);
  u.searchParams.set('latitude', lat.toFixed(4));
  u.searchParams.set('longitude', lon.toFixed(4));
  u.searchParams.set('hourly', Object.keys(AIR_VARS).join(','));
  u.searchParams.set('timeformat', 'unixtime');
  u.searchParams.set('timezone', 'GMT');
  u.searchParams.set('past_days', String(pastDays));
  u.searchParams.set('forecast_days', String(forecastDays));
  return u.href;
}

/** Checks an answer. Returns { time (ms), pm10, pm2_5, carbon_monoxide } with null where a value is missing or out of range. */
export function parseAir(json) {
  const h = json && json.hourly;
  if (!h || !Array.isArray(h.time) || h.time.length < 1) throw new Error('air quality answer has no hourly data');
  const out = { time: h.time.map((t) => {
    if (!Number.isFinite(t)) throw new Error('air quality answer has a bad time');
    return t * 1000;
  }) };
  for (const [v, [lo, hi]] of Object.entries(AIR_VARS)) {
    if (!Array.isArray(h[v]) || h[v].length !== out.time.length) throw new Error(`air quality answer is missing ${v}`);
    out[v] = h[v].map((x) => (typeof x === 'number' && x >= lo && x <= hi ? x : null));
  }
  return out;
}

/**
 * The values at exactly the hours of `time` (ms, hourly). Returns { pm10, pm2_5, carbon_monoxide } or null when any of
 * those hours is missing in the answer or has no value (a chart with holes would mislead, so none is drawn).
 */
export function alignAir(air, time) {
  if (!air || !Array.isArray(air.time) || !Array.isArray(time) || !time.length) return null;
  const at = new Map(air.time.map((t, i) => [t, i]));
  const out = {};
  for (const v of Object.keys(AIR_VARS)) {
    out[v] = [];
    for (const t of time) {
      const i = at.get(t);
      const x = i === undefined ? null : air[v][i];
      if (x === null || x === undefined) return null;
      out[v].push(x);
    }
  }
  return out;
}

export async function getAir(lat, lon, { signal, pastDays, forecastDays } = {}) {
  return parseAir(await fetchJson(airUrl(lat, lon, pastDays, forecastDays), { signal, timeoutMs: 20000, maxBytes: 2_000_000 }));
}
