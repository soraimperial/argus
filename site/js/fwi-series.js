// The hours of the fire-weather charts: the last days up to the end of the forecast, as one list per index.
const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;
const DAYS_BACK = 1; // getFireWeather gives the hours from yesterday on
export const FWI_NAMES = ['ffmc', 'dmc', 'dc', 'isi', 'bui', 'fwi'];

/**
 * rows: [{ time (ms), ffmc, dmc, dc, isi, bui, fwi }] hourly, oldest first (from getFireWeather).
 * Keeps the hours from the start of the day `daysBack` days before `now` to the last row.
 * Returns { time: [ms], ffmc: [], dmc: [], dc: [], isi: [], bui: [], fwi: [] }. Refuses bad rows and windows under 2 hours.
 */
export function fwiWindow(rows, now, daysBack = DAYS_BACK) {
  if (!Array.isArray(rows)) throw new TypeError('rows must be a list');
  if (!Number.isFinite(now)) throw new RangeError('now must be a time in ms');
  if (!Number.isInteger(daysBack) || daysBack < 0 || daysBack > 366) throw new RangeError('daysBack must be 0 to 366');
  const from = Math.floor(now / DAY_MS) * DAY_MS - daysBack * DAY_MS;
  const out = { time: [] };
  for (const n of FWI_NAMES) out[n] = [];
  for (const r of rows) {
    if (!r || !Number.isFinite(r.time) || !FWI_NAMES.every((n) => Number.isFinite(r[n]) && r[n] >= 0)) throw new TypeError('each row needs a time and the six indices as numbers of 0 or more');
    if (out.time.length && r.time - out.time[out.time.length - 1] !== HOUR_MS) throw new RangeError('rows must follow each other hour by hour');
    if (r.time < from) continue;
    out.time.push(r.time);
    for (const n of FWI_NAMES) out[n].push(r[n]);
  }
  if (out.time.length < 2) throw new RangeError('the rows hold less than 2 hours of the window');
  return out;
}

/** The hours of the Fire tab before any model has come: from `daysBack` days before today to the end of the day `daysAhead` days after it. */
export function fireHours(now, daysBack = DAYS_BACK, daysAhead = 2) {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  return Array.from({ length: (daysBack + daysAhead + 1) * 24 }, (_, i) => today - daysBack * DAY_MS + i * HOUR_MS);
}

/**
 * Puts what has come so far on the hours of `time`: { source: { ffmc .. fwi, hdw } }, in the order of `models`, IPMA's id last.
 * windows = { model: fwiWindow() }; hdw = { model: [..] } or null, already on `time`; ipma = { ffmc .. fwi } or null, already on `time`.
 * A model with only one of the two has nulls for the other; a source with neither is left out.
 */
export function fireSources({ time, models, windows, hdw = null, ipma = null, ipmaId }) {
  const gaps = () => time.map(() => null);
  const series = {};
  for (const m of models) {
    const w = windows[m], h = hdw && hdw[m];
    if (!w && !(h && h.some(Number.isFinite))) continue;
    const at = w && new Map(w.time.map((t, i) => [t, i]));
    series[m] = Object.fromEntries(FWI_NAMES.map((n) => [n, w ? time.map((t) => (at.has(t) ? w[n][at.get(t)] : null)) : gaps()]));
    series[m].hdw = h || gaps();
  }
  if (ipma && FWI_NAMES.every((n) => ipma[n].some(Number.isFinite))) series[ipmaId] = { ...ipma, hdw: gaps() };
  return series;
}

/** Of the sources shown, those with a value of `name`: a chart cannot draw a line without any. */
export const withValues = (shown, series, name) => shown.filter((m) => series[m]?.[name]?.some(Number.isFinite));
