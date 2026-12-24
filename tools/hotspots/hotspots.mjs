// From the hotspot tables of NASA FIRMS (near real time, VIIRS 375 m) to the small file the page reads. Pure: text in, object out.
// Format of the file: docs/FORMATS.md.
import { siteAt } from '../../site/js/static-sites.js';
import { concelhoAt } from '../../site/js/pir.js';

export const HOURS = 48; // the file holds the hotspots of the last 48 hours
export const DAYS = 3; // days asked for, today included (UTC): always covers 48 hours
export const BORDER_M = 5000; // hotspots this close to mainland Portugal are kept too: a fire does not stop at the border
export const SATELLITES = Object.freeze([
  { id: 'N20', source: 'VIIRS_NOAA20_NRT' },
  { id: 'N21', source: 'VIIRS_NOAA21_NRT' },
  { id: 'SNPP', source: 'VIIRS_SNPP_NRT' },
]);

const HOUR = 3600000, M_LAT = 111_320;
const COLUMNS = ['latitude', 'longitude', 'acq_date', 'acq_time', 'confidence', 'frp'];
const CONFIDENCE = { l: 'l', low: 'l', n: 'n', nominal: 'n', h: 'h', high: 'h' };

/** Address of one satellite's table. bbox = [west, south, east, north]. */
export function firmsUrl(key, source, bbox, days = DAYS) {
  return `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${key}/${source}/${bbox.join(',')}/${days}`;
}

const number = (s) => (typeof s === 'string' && s.trim() !== '' ? Number(s) : NaN);

function timeOf(date, hhmm) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{1,4}$/.test(hhmm)) return NaN;
  const s = hhmm.padStart(4, '0'); // 135 is 01:35 UTC
  return Date.parse(`${date}T${s.slice(0, 2)}:${s.slice(2)}:00Z`);
}

/** Reads one table. A wrong header throws; a row that cannot be read is counted, so that it does not hide the others. */
export function parseTable(text) {
  const lines = String(text).split(/\r?\n/).filter((l) => l.trim() !== '');
  const head = (lines[0] ?? '').split(',').map((h) => h.trim());
  const at = Object.fromEntries(COLUMNS.map((c) => [c, head.indexOf(c)]));
  if (COLUMNS.some((c) => at[c] < 0)) throw new RangeError('not a FIRMS hotspot table');
  const rows = [];
  let unreadable = 0;
  for (const line of lines.slice(1)) {
    const f = line.split(',').map((v) => v.trim());
    const lat = number(f[at.latitude]), lon = number(f[at.longitude]), frp = number(f[at.frp]);
    const time = timeOf(f[at.acq_date] ?? '', f[at.acq_time] ?? ''), confidence = CONFIDENCE[(f[at.confidence] ?? '').toLowerCase()];
    if (f.length !== head.length || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180) || !Number.isFinite(time) || !confidence) { unreadable += 1; continue; }
    rows.push({ lon, lat, time, frp: frp >= 0 && Number.isFinite(frp) ? frp : null, confidence });
  }
  return { rows, unreadable };
}

/** Is the place in mainland Portugal, or within BORDER_M of it (looked at in eight directions)? */
export function nearPortugal(concelhos, lon, lat) {
  if (concelhoAt(concelhos, lon, lat)) return true;
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const dLat = BORDER_M * Math.cos(a) / M_LAT, dLon = BORDER_M * Math.sin(a) / (M_LAT * Math.cos(lat * Math.PI / 180));
    if (concelhoAt(concelhos, lon + dLon, lat + dLat)) return true;
  }
  return false;
}

/**
 * The file for the page. tables: [{ id, text }], text null when that satellite's table did not come.
 * Throws when none came: an old file with its true age is better than a new one that wrongly says "no hotspots".
 */
export function buildFile({ tables, sites, concelhos, now }) {
  const leftOut = { lowConfidence: 0, knownSites: 0, outside: 0, unreadable: 0 };
  const satellites = [], hotspots = [], problems = [];
  for (const { id, text } of tables) {
    let table = null;
    if (text !== null) try { table = parseTable(text); } catch (err) { problems.push(`${id}: ${err.message}`); }
    if (table && table.unreadable > 0 && table.rows.length === 0) { problems.push(`${id}: no row could be read`); table = null; }
    satellites.push({ id, ok: table !== null });
    if (!table) continue;
    leftOut.unreadable += table.unreadable;
    for (const h of table.rows) {
      if (h.time > now + HOUR) { leftOut.unreadable += 1; continue; }
      if (h.time < now - HOURS * HOUR) continue;
      if (!nearPortugal(concelhos, h.lon, h.lat)) leftOut.outside += 1;
      else if (h.confidence === 'l') leftOut.lowConfidence += 1;
      else if (siteAt(sites, h)) leftOut.knownSites += 1;
      else hotspots.push([h.lon, h.lat, h.time / 1000, h.frp, id, h.confidence]);
    }
  }
  if (!satellites.some((s) => s.ok)) throw new Error(['no satellite table could be read', ...problems].join('; '));
  hotspots.sort((a, b) => b[2] - a[2]);
  return {
    file: {
      format: 'argus-hotspots', version: 1, made: new Date(now).toISOString(), hours: HOURS,
      source: 'NASA FIRMS, VIIRS 375 m active fires, near real time', satellites, leftOut,
      fields: ['lon', 'lat', 'time', 'frp', 'satellite', 'confidence'], hotspots,
    },
    problems,
  };
}
