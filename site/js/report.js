// The values behind the weather dock as one table, and the CSV text of it. Pure: the page gives the data of each tab,
// this file turns it into columns and text. Rows are hours (UTC); a column is "<tab>_<variable>_<source>[_stat]_<unit>".
// An hour a column has no value for is an empty cell, never a made-up number.
import { spread } from './ensemble.js';

// Units written at the end of a column name (plain letters and digits, so that GIS and spreadsheet programs keep them).
export const UNITS = {
  temperature_2m: 'C', dew_point_2m: 'C', relative_humidity_2m: 'pct', wind_speed_10m: 'kmh', wind_direction_10m: 'deg', wind_gusts_10m: 'kmh',
  pressure_msl: 'hPa', precipitation: 'mm',
  cape: 'Jkg', convective_inhibition: 'Jkg', cloud_cover_low: 'pct', cloud_cover_mid: 'pct', cloud_cover_high: 'pct',
  lifted_index: 'K', boundary_layer_height: 'm', chaines: 'idx',
  ffmc: 'idx', dmc: 'idx', dc: 'idx', isi: 'idx', bui: 'idx', fwi: 'idx', hdw: 'hPams',
  pm10: 'ugm3', pm2_5: 'ugm3', carbon_monoxide: 'ugm3',
};
const unitOf = (variable) => (UNITS[variable] ? `_${UNITS[variable]}` : '');

const isTime = (t) => Array.isArray(t) && t.length > 0 && t.every(Number.isFinite);
const clean = (s) => (Array.isArray(s) ? s.map((x) => (Number.isFinite(x) ? x : null)) : null);

/** One block of columns on its own time axis: { time (ms), columns: [{ name, values (same length as time, number or null) }] }. */
function block(time, entries) {
  if (!isTime(time)) return null;
  const columns = [];
  for (const [name, values] of entries) {
    const v = clean(values);
    if (v && v.length === time.length) columns.push({ name, values: v });
  }
  return columns.length ? { time, columns } : null;
}

/** Ensemble tab: median, 10th and 90th percentile of the members, per variable, for one model (its id goes into the column names). data = { time, members: { variable: [member arrays] } }. */
export function ensembleBlock(data, model) {
  if (!data || !data.members) return null;
  const entries = [];
  for (const [v, members] of Object.entries(data.members)) {
    if (!Array.isArray(members) || members.length < 2) continue;
    let sp;
    try { sp = spread(members); } catch { continue; }
    for (const [stat, key] of [['p10', 'p10'], ['p50', 'p50'], ['p90', 'p90']]) entries.push([`ensemble_${v}_${model}_${stat}${unitOf(v)}`, sp[key]]);
  }
  return block(data.time, entries);
}

/** Meteograms tab: one column per variable and model. data = { time, values: { variable: { model: [hourly] } } }. */
export function modelsBlock(data) {
  if (!data || !data.values) return null;
  const entries = [];
  for (const [v, byModel] of Object.entries(data.values)) for (const [m, s] of Object.entries(byModel || {})) entries.push([`models_${v}_${m}${unitOf(v)}`, s]);
  return block(data.time, entries);
}

/** Fire tab: the indices of each source and HDW, then air quality. fs = { time, series: { source: { name: [hourly] } } }, air = { pm10, pm2_5, carbon_monoxide } on the same hours. */
export function fireBlock(fs, air) {
  if (!fs || !fs.series) return null;
  const entries = [];
  for (const [src, s] of Object.entries(fs.series)) for (const [n, v] of Object.entries(s || {})) entries.push([`fire_${n}_${src}${unitOf(n)}`, v]);
  if (air) for (const [n, v] of Object.entries(air)) entries.push([`air_${n}${unitOf(n)}`, v]);
  return block(fs.time, entries);
}

/** Convection tab: series are keyed "<variable>_<model>"; the unit is that of the variable. models = the model ids that end a key. */
export function convectionBlock(data, models) {
  if (!data || !data.series) return null;
  const entries = [];
  for (const [key, s] of Object.entries(data.series)) {
    const m = (models || []).find((x) => key.endsWith(`_${x}`));
    const v = m ? key.slice(0, -m.length - 1) : key;
    entries.push([`convection_${v}_${m || 'model'}${unitOf(v)}`, s]);
  }
  return block(data.time, entries);
}

// The date of an hour (ms) in mainland Portugal (Europe/Lisbon: UTC in winter, UTC+1 in summer), as "YYYY-MM-DD".
const LISBON_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', year: 'numeric', month: '2-digit', day: '2-digit' });
const lisbonDate = (ms) => { const p = Object.fromEntries(LISBON_DAY.formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; };

/**
 * Rural fire danger: the class (1 to 5) of the municipality on every hour of its day, the day counted in Lisbon time
 * (IPMA's classes are for the day in Portugal; the hours of the table are UTC). days = [{ date "YYYY-MM-DD", cls }].
 */
export function pirBlock(time, days) {
  if (!isTime(time) || !Array.isArray(days)) return null;
  const byDate = new Map(days.filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && Number.isInteger(d.cls)).map((d) => [d.date, d.cls]));
  if (!byDate.size) return null;
  const values = time.map((t) => byDate.get(lisbonDate(t)) ?? null);
  return values.some((x) => x !== null) ? { time, columns: [{ name: 'pir_class', values }] } : null;
}

/**
 * Joins blocks on the union of their hours (sorted). Returns { time, columns } with every column on that axis,
 * null where its block had no hour. Blocks that are null are skipped; no block at all gives null.
 */
export function mergeBlocks(blocks) {
  const have = (blocks || []).filter(Boolean);
  if (!have.length) return null;
  const time = [...new Set(have.flatMap((b) => b.time))].sort((a, b) => a - b);
  const at = new Map(time.map((t, i) => [t, i]));
  const names = new Set();
  const columns = [];
  for (const b of have) {
    for (const c of b.columns) {
      let name = c.name;
      for (let k = 2; names.has(name); k++) name = `${c.name}_${k}`; // two columns with the same name stay apart
      names.add(name);
      const values = new Array(time.length).fill(null);
      b.time.forEach((t, i) => { values[at.get(t)] = c.values[i]; });
      columns.push({ name, values });
    }
  }
  return { time, columns };
}

/**
 * Keeps the rows from `from` (ms) on. The Fire tab shows a day or more of the past (fire indices, air quality) that the forecast
 * tabs do not have; starting at the first forecast hour leaves no block of empty cells at the top. Returns null when no row is left.
 */
export function trimFrom(table, from) {
  if (!table || !isTime(table.time) || !Array.isArray(table.columns) || !Number.isFinite(from)) return null;
  const keep = table.time.map((t, i) => (t >= from ? i : -1)).filter((i) => i >= 0);
  if (!keep.length) return null;
  return { time: keep.map((i) => table.time[i]), columns: table.columns.map((c) => ({ name: c.name, values: keep.map((i) => c.values[i]) })) };
}

/** The first hour of the forecast blocks (ensemble, models, convection), or null when there is none; blocks that are null are skipped. */
export function forecastStart(blocks) {
  const starts = (blocks || []).filter((b) => b && isTime(b.time)).map((b) => Math.min(...b.time));
  return starts.length ? Math.min(...starts) : null;
}

const cell = (v) => (v === null || v === undefined ? '' : String(Math.round(v * 1000) / 1000));

/** CSV text: first column "time_utc" (2026-12-22T21:00Z), then the columns; comma separated, one line per hour, no quotes needed (names have none). */
export function toCsv(table) {
  if (!table || !isTime(table.time) || !Array.isArray(table.columns) || !table.columns.length) throw new RangeError('nothing to write');
  for (const c of table.columns) {
    if (!/^[A-Za-z0-9_.]+$/.test(c.name) || !Array.isArray(c.values) || c.values.length !== table.time.length) throw new RangeError('bad column');
  }
  const lines = [['time_utc', ...table.columns.map((c) => c.name)].join(',')];
  table.time.forEach((t, i) => {
    lines.push([new Date(t).toISOString().slice(0, 16) + 'Z', ...table.columns.map((c) => cell(c.values[i]))].join(','));
  });
  return `${lines.join('\n')}\n`;
}

/** File name of the CSV: argus_<lat>_<lon>_<date>.csv, from the point and the day (ms) it was made. */
export function csvFileName(lat, lon, now) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(now)) throw new RangeError('bad point or time');
  return `argus_${lat.toFixed(4)}_${lon.toFixed(4)}_${new Date(now).toISOString().slice(0, 10)}.csv`;
}
