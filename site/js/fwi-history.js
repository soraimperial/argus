// Hourly FWI at a place: downloads the weather since the season start once, then keeps the fuel moisture of the last
// finished days in this browser and only downloads the days after it.
import { fetchJson } from './net.js';
import { runFwi, isFwiState, START_VALUES } from './fwi.js';
import * as storage from './storage.js';
import { WEATHER_MODELS, DEFAULT_WEATHER_MODEL } from './weather.js';

const BASE = 'https://historical-forecast-api.open-meteo.com/v1/forecast';
const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;
const VARS = { temperature_2m: ['temp', -80, 60], relative_humidity_2m: ['rh', 0, 100], wind_speed_10m: ['ws', 0, 250], precipitation: ['prec', 0, 500] };
const SQUARE = 10; // squares per degree (0.1°, about 10 km)
const FORECAST_DAYS = 2; // days after today
const VERSION = 2; // change when the calculation or the saved form changes

/** Centre of the weather square that holds a point; all points in it share one download. */
export function squareOf(lat, lon) {
  if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) throw new RangeError('point outside the map');
  const snap = (v) => Math.round(v * SQUARE) / SQUARE + 0; // + 0 turns -0 into 0
  return { lat: snap(lat), lon: snap(lon) };
}

/** Start of the calculation: the latest 1 January (north) or 1 July (south), in the wet season of temperate places. */
export function seasonStart(lat, now) {
  const year = new Date(now).getUTCFullYear();
  if (lat >= 0) return Date.UTC(year, 0, 1);
  const july = Date.UTC(year, 6, 1);
  return now >= july ? july : Date.UTC(year - 1, 6, 1);
}

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

export function historyUrl({ lat, lon }, from, to, model = DEFAULT_WEATHER_MODEL) {
  if (!WEATHER_MODELS.includes(model)) throw new RangeError('unknown weather model');
  const u = new URL(BASE);
  u.searchParams.set('latitude', lat.toFixed(1));
  u.searchParams.set('longitude', lon.toFixed(1));
  u.searchParams.set('start_date', isoDay(from));
  u.searchParams.set('end_date', isoDay(to));
  u.searchParams.set('hourly', Object.keys(VARS).join(','));
  u.searchParams.set('models', model); // always one named model, never the service's own choice
  u.searchParams.set('wind_speed_unit', 'kmh');
  u.searchParams.set('timeformat', 'unixtime');
  u.searchParams.set('timezone', 'GMT');
  return u.href;
}

/**
 * Checks an answer and returns hours { time (ms), temp, rh, ws, prec }. Hours missing at the end are dropped. A few
 * gaps (1% at most) take the values of the hour before, with no rain; more are refused.
 */
export function parseHistory(json) {
  const h = json && json.hourly;
  if (!h || !Array.isArray(h.time) || !h.time.length) throw new Error('weather answer has no hourly data');
  for (const v of Object.keys(VARS)) if (!Array.isArray(h[v]) || h[v].length !== h.time.length) throw new Error(`weather answer is missing ${v}`);
  const rows = h.time.map((t, i) => {
    if (!Number.isFinite(t)) throw new Error('weather answer has a bad time');
    const row = { time: t * 1000 };
    for (const [v, [name, min, max]] of Object.entries(VARS)) {
      const x = h[v][i];
      row[name] = typeof x === 'number' && x >= min && x <= max ? x : null;
    }
    return row;
  });
  const complete = (r) => r.temp !== null && r.rh !== null && r.ws !== null && r.prec !== null;
  while (rows.length && !complete(rows[rows.length - 1])) rows.pop();
  let gaps = 0;
  rows.forEach((r, i) => {
    if (i && r.time - rows[i - 1].time !== HOUR_MS) throw new Error('weather answer skips hours');
    if (complete(r)) return;
    if (!i) throw new Error('weather answer starts with a missing hour');
    gaps++;
    const before = rows[i - 1];
    Object.assign(r, { temp: r.temp ?? before.temp, rh: r.rh ?? before.rh, ws: r.ws ?? before.ws, prec: r.prec ?? 0 });
  });
  if (!rows.length || gaps > rows.length * 0.01) throw new Error('too many missing hours in the weather answer');
  return rows;
}

/**
 * Hourly indices from the day before yesterday's end to two days ahead, from the weather of one named model (default ICON). Returns { rows, square, from }, where `from`
 * is the first hour that had to be downloaded.
 */
export async function getFireWeather(lat, lon, { now = Date.now(), signal, fetchImpl, store = storage, model = DEFAULT_WEATHER_MODEL } = {}) {
  if (!WEATHER_MODELS.includes(model)) throw new RangeError('unknown weather model');
  const square = squareOf(lat, lon);
  const season = seasonStart(square.lat, now);
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  const keep = Math.max(season, today - DAY_MS); // yesterday may still change, so it is never saved
  const key = `fwi.${model}.${square.lat.toFixed(1)},${square.lon.toFixed(1)}`; // one saved state per model
  const saved = store.load(key, null);
  const usable = saved?.version === VERSION && saved.season === season && Number.isInteger(saved.until / DAY_MS)
    && saved.until > season && saved.until <= keep && isFwiState(saved.state);
  const from = usable ? saved.until : season;

  const json = await fetchJson(historyUrl(square, from, today + FORECAST_DAYS * DAY_MS, model), { signal, fetchImpl, timeoutMs: 30000, maxBytes: 1_000_000 });
  const hours = parseHistory(json);
  if (hours[0].time !== from || hours[hours.length - 1].time < now - HOUR_MS) throw new Error('weather answer does not cover the dates asked');

  const place = { lat: square.lat, lon: square.lon, utcOffset: Math.round(square.lon / 15) };
  let state = usable ? saved.state : START_VALUES;
  const split = hours.findIndex((h) => h.time >= keep);
  if (split > 0) {
    state = runFwi(hours.slice(0, split), place, state).state;
    store.save(key, { version: VERSION, season, until: keep, state });
    store.remove?.(`fwi.${square.lat.toFixed(1)},${square.lon.toFixed(1)}`); // the entry of the older form (no model in the key) is never read again
  }
  return { rows: runFwi(hours.slice(split), place, state).rows, square, from };
}
