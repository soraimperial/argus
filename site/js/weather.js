// Hourly weather for one point from Open-Meteo (checked in the access test: readable from the page).
import { fetchJson } from './net.js';

const BASE = 'https://api.open-meteo.com/v1/forecast';
const VARS = ['wind_speed_10m', 'wind_direction_10m', 'relative_humidity_2m', 'temperature_2m'];
// Only the fuel moisture needs these two: a missing value stays missing and never stops the forecast.
const MOISTURE_VARS = ['precipitation', 'cloud_cover'];
// Days before today in the request: the fuel moisture remembers the rain of the last 120 hours (SPREAD_MODEL.md, 4.7.9).
export const PAST_DAYS = 5;

// The models a run can be driven by (the same three as in the weather dock). ICON is the default: for mainland Portugal it is what
// Open-Meteo's own "best match" uses (ICON EU, then ICON global; checked 2026-12-22 at four places, 4 variables, 10 days).
export const WEATHER_MODELS = ['dwd_icon_seamless', 'ecmwf_ifs025', 'ncep_gfs_seamless'];
export const DEFAULT_WEATHER_MODEL = WEATHER_MODELS[0];

/** A saved or typed model name, or the default when it is not one of the three. */
export function cleanWeatherModel(m) {
  return WEATHER_MODELS.includes(m) ? m : DEFAULT_WEATHER_MODEL;
}

// Most places in one request: the fire's own and those at other heights (heights.js).
export const MAX_PLACES = 6;

export function forecastUrl(lat, lon, days = 3, model = DEFAULT_WEATHER_MODEL) {
  return placesUrl([{ latitude: lat, longitude: lon }], days, model);
}

function placesUrl(places, days, model) {
  if (!Array.isArray(places) || !places.length || places.length > MAX_PLACES) throw new RangeError(`from 1 to ${MAX_PLACES} places`);
  for (const { latitude: lat, longitude: lon } of places) if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) throw new RangeError('point outside the map');
  if (!WEATHER_MODELS.includes(model)) throw new RangeError('unknown weather model');
  const u = new URL(BASE);
  u.searchParams.set('latitude', places.map((p) => p.latitude.toFixed(4)).join(','));
  u.searchParams.set('longitude', places.map((p) => p.longitude.toFixed(4)).join(','));
  u.searchParams.set('hourly', [...VARS, ...MOISTURE_VARS].join(','));
  u.searchParams.set('models', model);
  u.searchParams.set('wind_speed_unit', 'kmh');
  u.searchParams.set('timeformat', 'unixtime');
  u.searchParams.set('timezone', 'GMT');
  u.searchParams.set('forecast_days', String(days));
  u.searchParams.set('past_days', String(PAST_DAYS));
  return u.href;
}

/**
 * Checks an Open-Meteo answer and returns clean arrays. Hours with a missing value are filled
 * from the nearest good hour; more than 20% missing (counted on 3 days at most) is refused.
 * Returns { time (ms), speed (km/h), wdir (deg, from), rh (%), temp (°C), elevation (m or null), filled,
 *   rain (mm in the hour before each time), cloud (%) }. In rain and cloud a missing hour is null: rain is never guessed.
 */
export function parseForecast(json) {
  const h = json && json.hourly;
  if (!h || !Array.isArray(h.time) || h.time.length < 1) throw new Error('weather answer has no hourly data');
  const n = h.time.length;
  for (const v of VARS) if (!Array.isArray(h[v]) || h[v].length !== n) throw new Error(`weather answer is missing ${v}`);
  const ranges = { wind_speed_10m: [0, 250], wind_direction_10m: [0, 360], relative_humidity_2m: [0, 100], temperature_2m: [-80, 60] };
  let filled = 0;
  const clean = {};
  for (const v of VARS) {
    const [lo, hi] = ranges[v];
    const raw = h[v].map((x) => (typeof x === 'number' && x >= lo && x <= hi ? x : null));
    const good = raw.map((x, i) => (x === null ? -1 : i)).filter((i) => i >= 0);
    if (n - good.length > 0.2 * Math.min(n, 72)) throw new Error(`too many missing hours in ${v}`);
    clean[v] = raw.map((x, i) => {
      if (x !== null) return x;
      filled++;
      let best = good[0];
      for (const g of good) if (Math.abs(g - i) < Math.abs(best - i)) best = g;
      return raw[best];
    });
  }
  const orNull = (v, lo, hi) => Array.from({ length: n }, (_, i) => {
    const x = Array.isArray(h[v]) && h[v].length === n ? h[v][i] : null;
    return typeof x === 'number' && x >= lo && x <= hi ? x : null;
  });
  const time = h.time.map((t) => {
    if (!Number.isFinite(t)) throw new Error('weather answer has a bad time');
    return t * 1000;
  });
  // Height of the weather point in metres (needed for the moisture elevation correction); null when absent or implausible.
  const e = json.elevation;
  const elevation = typeof e === 'number' && e >= -500 && e <= 9000 ? e : null;
  return { time, speed: clean.wind_speed_10m, wdir: clean.wind_direction_10m, rh: clean.relative_humidity_2m,
    temp: clean.temperature_2m, elevation, filled,
    rain: orNull('precipitation', 0, 500), cloud: orNull('cloud_cover', 0, 100) };
}

/** Index of the hour that contains `now` (ms), or -1 if the forecast does not cover it. */
export function currentHourIndex(time, now = Date.now()) {
  for (let i = 0; i < time.length; i++) if (time[i] <= now && now < time[i] + 3600_000) return i;
  return -1;
}

export async function getForecast(lat, lon, { signal, model } = {}) {
  return parseForecast(await fetchJson(forecastUrl(lat, lon, 3, model), { signal, timeoutMs: 15000, maxBytes: 1_000_000 }));
}

/** The answer for several places: one checked forecast for each, in the order asked, all with the same hours. Anything else is refused whole. */
export function parsePlaces(json, count) {
  const list = Array.isArray(json) ? json : [json];
  if (list.length !== count) throw new Error('weather answer does not have every place');
  const out = list.map(parseForecast);
  if (out.some((f) => f.time.length !== out[0].time.length || f.time.some((t, i) => t !== out[0].time[i]))) throw new Error('weather answer has different hours for each place');
  return out;
}

/** Forecasts of several places ({ latitude, longitude }) in one request. */
export async function getForecasts(places, { signal, model } = {}) {
  return parsePlaces(await fetchJson(placesUrl(places, 3, model ?? DEFAULT_WEATHER_MODEL), { signal, timeoutMs: 20000, maxBytes: 3_000_000 }), places.length);
}
