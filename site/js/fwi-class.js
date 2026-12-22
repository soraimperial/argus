// From hourly Fire Weather Index to the class of a run: the highest hour of the run (the worst case), with the
// 12 UTC value of the same day beside it, since agency class limits are set for the daily value at 12 UTC.
const HOUR_MS = 3600000;

/** Index of the class a value falls in. classes: [{min}] in rising order, the first at 0 (see checkFwiClasses). */
export function fwiClassIndex(classes, value) {
  if (!Array.isArray(classes) || !classes.length) throw new RangeError('no classes');
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new RangeError('FWI must be a number of 0 or more');
  let found = 0;
  classes.forEach((c, i) => { if (value >= c.min) found = i; });
  return found;
}

/** The FWI range of class `i`: [from, to], with to = null for the last class (no upper limit). */
export function fwiClassRange(classes, i) {
  if (!Array.isArray(classes) || !Number.isInteger(i) || i < 0 || i >= classes.length) throw new RangeError('no such class');
  return [classes[i].min, i + 1 < classes.length ? classes[i + 1].min : null];
}

const isRow =(r) => r && Number.isFinite(r.time) && Number.isFinite(r.fwi);

/**
 * The highest hourly FWI among the hours a run covers, from `start` (ms) for `hours` hours, and the 12 UTC value of
 * the day of that peak. rows: [{ time (ms), fwi }] from getFireWeather. Returns { peak, noon } with { time, fwi } each
 * (noon is null when the rows do not hold that hour), or null when the rows hold no hour of the run. The first highest
 * hour wins a tie.
 */
export function peakFwi(rows, start, hours) {
  if (!Array.isArray(rows)) throw new TypeError('rows must be a list');
  if (!Number.isFinite(start)) throw new RangeError('start must be a time in ms');
  if (!Number.isInteger(hours) || hours < 1) throw new RangeError('hours must be a whole number of 1 or more');
  const end = start + hours * HOUR_MS;
  let peak = null;
  for (const r of rows) {
    if (!isRow(r)) throw new TypeError('each row needs time and fwi');
    if (r.time < start || r.time >= end) continue;
    if (!peak || r.fwi > peak.fwi) peak = r;
  }
  if (!peak) return null;
  const day = Math.floor(peak.time / (24 * HOUR_MS)) * 24 * HOUR_MS;
  const noon = rows.find((r) => r.time === day + 12 * HOUR_MS) || null;
  return { peak: { time: peak.time, fwi: peak.fwi }, noon: noon && { time: noon.time, fwi: noon.fwi } };
}

/**
 * What table B shows for a run: the peak hour with its class, and the 12 UTC value of that day with its class.
 * Returns null when the rows hold no hour of the run.
 */
export function fwiOfRun(classes, rows, start, hours) {
  const found = peakFwi(rows, start, hours);
  if (!found) return null;
  const withClass = (p) => p && { ...p, cls: fwiClassIndex(classes, p.fwi) };
  return { peak: withClass(found.peak), noon: withClass(found.noon) };
}
