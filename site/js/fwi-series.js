// The hours of the fire-weather charts: the last days up to the end of the forecast, as one list per index.
const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;
export const FWI_NAMES = ['ffmc', 'dmc', 'dc', 'isi', 'bui', 'fwi'];

/**
 * rows: [{ time (ms), ffmc, dmc, dc, isi, bui, fwi }] hourly, oldest first (from getFireWeather).
 * Keeps the hours from the start of the day `daysBack` days before `now` to the last row.
 * Returns { time: [ms], ffmc: [], dmc: [], dc: [], isi: [], bui: [], fwi: [] }. Refuses bad rows and windows under 2 hours.
 */
export function fwiWindow(rows, now, daysBack = 14) {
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
