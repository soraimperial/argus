// From the hotspot tables of NASA FIRMS (near real time, VIIRS 375 m) to the two small files the page reads: the hotspots of the last
// 48 hours, and the perimeters drawn from those of the last 30 days (method: PERIMETERS.md). Pure: text in, objects out. Formats: docs/FORMATS.md.
import { siteAt } from '../../site/js/static-sites.js';
import { concelhoAt } from '../../site/js/pir.js';
import { TRACK, clusters, fireFront, fireOutline, fireProperties, stepStart, trackAll } from '../../site/js/fire-tracker.js';

export const HOURS = 48; // the file holds the hotspots of the last 48 hours
export const PIECE_DAYS = 5; // the most days FIRMS gives in one answer; the newest piece always covers 48 hours
export const PIECES = 6; // 30 days: a fire is followed from its first hotspot, so its outline needs more than the last days
export const MAX_UNREADABLE = Object.freeze({ rows: 3, share: 0.02 }); // a table past both, or without one good row, counts as not received
export const MIN_HOTSPOTS = 5; // fires with fewer get no outline: most are farm burning
const MAX_OLDER = 1000; // the page refuses a file with too many fires
export const BORDER_M = 5000; // hotspots this close to mainland Portugal are kept too: a fire does not stop at the border
export const SATELLITES = Object.freeze([
  { id: 'N20', source: 'VIIRS_NOAA20_NRT' },
  { id: 'N21', source: 'VIIRS_NOAA21_NRT' },
]);

const HOUR = 3600000, M_LAT = 111_320;
const COLUMNS = ['latitude', 'longitude', 'acq_date', 'acq_time', 'confidence', 'frp'];
const CONFIDENCE = { l: 'l', low: 'l', n: 'n', nominal: 'n', h: 'h', high: 'h' };

/** First days (YYYY-MM-DD, UTC) of the pieces to ask for, newest first; the newest one ends today. */
export function pieces(now) {
  return Array.from({ length: PIECES }, (_, i) => new Date(now - ((i + 1) * PIECE_DAYS - 1) * 24 * HOUR).toISOString().slice(0, 10));
}

/** Address of one piece of one satellite's table. bbox = [west, south, east, north]. */
export function firmsUrl(key, source, bbox, start) {
  return `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${key}/${source}/${bbox.join(',')}/${PIECE_DAYS}/${start}`;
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

/** Splits hotspots into those to keep and the number at known heat sites: a group in which ALL lie on a site goes, as in the tracker. */
function withoutSites(rows, sites) {
  const steps = new Map(), kept = [];
  for (const h of rows) steps.set(stepStart(h.time), [...(steps.get(stepStart(h.time)) ?? []), h]);
  for (const step of steps.values()) {
    for (const group of clusters(step, TRACK.joinM)) if (!group.every((i) => siteAt(sites, step[i]))) kept.push(...group.map((i) => step[i]));
  }
  return { kept, dropped: rows.length - kept.length };
}

/**
 * Reads the tables. tables: [{ id, texts }], texts newest piece first, null for a piece that did not come.
 * Returns { satellites: [{ id, recent, whole }], rows, unreadable, problems }: `recent` says whether the newest piece came, `whole` whether all did.
 * Throws when no newest piece came: an old file with its true age is better than a new one that wrongly says "no hotspots".
 */
export function readTables({ tables, now }) {
  const satellites = [], rows = [], problems = [];
  let unreadable = 0;
  for (const { id, texts } of tables) {
    const came = texts.map((text) => {
      if (text === null) return false;
      try {
        const table = parseTable(text);
        const good = table.rows.filter((h) => h.time <= now + HOUR), lost = table.unreadable + table.rows.length - good.length;
        unreadable += lost;
        for (const h of good) rows.push({ ...h, id });
        if (lost > 0 && (!good.length || (lost > MAX_UNREADABLE.rows && lost > MAX_UNREADABLE.share * (good.length + lost)))) throw new RangeError(`${lost} of ${good.length + lost} rows could not be read`);
        return true;
      } catch (err) { problems.push(`${id}: ${err.message}`); return false; }
    });
    satellites.push({ id, recent: came[0] === true, whole: came.length > 0 && came.every(Boolean) });
  }
  if (!satellites.some((s) => s.recent)) throw new Error(['no satellite table could be read', ...problems].join('; '));
  return { satellites, rows, unreadable, problems };
}

const SOURCE = 'NASA FIRMS, VIIRS 375 m active fires, near real time';

/** The hotspots of the last 48 hours. read: from readTables. */
export function hotspotFile({ read, sites, concelhos, now }) {
  const recent = read.rows.filter((h) => h.time >= now - HOURS * HOUR), near = recent.filter((h) => nearPortugal(concelhos, h.lon, h.lat));
  const sure = near.filter((h) => h.confidence !== 'l'), { kept, dropped } = withoutSites(sure, sites);
  return {
    format: 'argus-hotspots', version: 1, made: new Date(now).toISOString(), hours: HOURS, source: SOURCE,
    satellites: read.satellites.map((s) => ({ id: s.id, ok: s.recent })),
    leftOut: { lowConfidence: near.length - sure.length, knownSites: dropped, outside: recent.length - near.length, unreadable: read.unreadable },
    fields: ['lon', 'lat', 'time', 'frp', 'satellite', 'confidence'],
    hotspots: kept.sort((a, b) => b.time - a.time).map((h) => [h.lon, h.lat, h.time / 1000, h.frp, h.id, h.confidence]),
  };
}

const round4 = (v) => (Array.isArray(v) ? v.map(round4) : Math.round(v * 1e4) / 1e4); // about 10 m

/** The outlines of the fires with a hotspot in the last 5 days, largest first; `older`: those that ended before, newest first (the page shows one only while its occurrence is open). read: from readTables. */
export function perimeterFile({ read, sites, concelhos, now }) {
  const rows = read.rows.filter((h) => h.confidence !== 'l' && nearPortugal(concelhos, h.lon, h.lat));
  const all = trackAll(rows.map(({ lon, lat, time, frp, confidence }) => ({ lon, lat, time, frp, confidence })), undefined, { sites }).fires;
  const lastOf = (f) => f.pixels.reduce((m, p) => Math.max(m, p.t), -Infinity);
  const active = all.filter((f) => f.valid && now - lastOf(f) <= TRACK.activeMs);
  const dropped = (reason) => all.filter((f) => f.reason === reason && now - lastOf(f) <= TRACK.activeMs).length;
  const ended = all.filter((f) => f.valid && now - lastOf(f) > TRACK.activeMs).sort((a, b) => lastOf(b) - lastOf(a));
  const outlined = (list, withFront) => list.filter((f) => f.pixels.length >= MIN_HOTSPOTS).map((f) => {
    const p = fireProperties(f, now), front = withFront ? fireFront(f) : null;
    return {
      first: f.pixels.reduce((m, q) => Math.min(m, q.t), Infinity) / 1000, last: lastOf(f) / 1000, hotspots: f.pixels.length,
      areaHa: Math.round(p.areaKm2 * 100), filledHa: Math.round(p.filledKm2 * 100), outline: round4(fireOutline(f).coordinates), front: front && round4(front.coordinates),
    };
  });
  const fires = outlined(active, true);
  return {
    format: 'argus-perimeters', version: 1, made: new Date(now).toISOString(), days: PIECES * PIECE_DAYS, source: SOURCE,
    method: 'Experimental: PERIMETERS.md, after Chen et al. (2022), doi 10.1038/s41597-022-01343-0',
    satellites: read.satellites.map((s) => ({ id: s.id, ok: s.whole })),
    leftOut: { small: active.length - fires.length, tooLarge: dropped('too-large'), steady: dropped('static') },
    fires: fires.sort((a, b) => b.areaHa - a.areaHa),
    older: outlined(ended, false).slice(0, MAX_OLDER),
  };
}
