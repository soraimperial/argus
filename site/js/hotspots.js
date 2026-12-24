// Satellite hotspots: heat seen by the VIIRS instruments, from the small file the scheduled job makes every hour (tools/hotspots,
// format in docs/FORMATS.md). Nothing here touches the page. A file with any problem is refused as a whole.
import { fetchJson } from './net.js';
import { when } from './occurrences.js';

export const ADDRESS = 'https://raw.githubusercontent.com/soraimperial/argus/data/hotspots.json';
export const STALE_MS = 3 * 3600_000; // the file is made every hour, sometimes late: older than this, the page says that it stopped
const HOUR = 3600_000, MAX_HOTSPOTS = 100_000;
export const AGES = Object.freeze([6, 24, 48]); // hours: the ends of the three classes; older hotspots are not shown
const FIELDS = ['lon', 'lat', 'time', 'frp', 'satellite', 'confidence'];
export const SATELLITE_NAMES = Object.freeze({ N20: 'NOAA-20', N21: 'NOAA-21' });

const bad = (why) => { throw new RangeError(`hotspot file: ${why}`); };

/** Returns { made, unread: rows that could not be read, missing: [satellite names], spots: [{ id, lon, lat, time, frp, satellite }] }, newest first. */
export function parseHotspots(json, bbox) {
  if (!json || typeof json !== 'object' || json.format !== 'argus-hotspots' || json.version !== 1) bad('unknown format or version');
  const made = typeof json.made === 'string' ? Date.parse(json.made) : NaN;
  if (!Number.isFinite(made)) bad('no valid time');
  if (JSON.stringify(json.fields) !== JSON.stringify(FIELDS)) bad('unknown fields');
  if (!Array.isArray(json.satellites) || !json.satellites.length || json.satellites.some((s) => !Object.hasOwn(SATELLITE_NAMES, s?.id) || typeof s.ok !== 'boolean')) bad('bad list of satellites');
  if (!Array.isArray(json.hotspots) || json.hotspots.length > MAX_HOTSPOTS) bad('bad list of hotspots');
  const [w, s, e, n] = bbox;
  const spots = json.hotspots.map((h, id) => {
    if (!Array.isArray(h) || h.length !== FIELDS.length) bad('a hotspot is not a list of six values');
    const [lon, lat, seconds, frp, satellite, confidence] = h, time = seconds * 1000;
    if (!(Number.isFinite(lon) && Number.isFinite(lat) && lon >= w && lon <= e && lat >= s && lat <= n)) bad('a hotspot is outside the region');
    if (!Number.isFinite(seconds) || time > made + HOUR || time < made - 72 * HOUR) bad('a hotspot has no valid time');
    if (frp !== null && !(Number.isFinite(frp) && frp >= 0)) bad('a hotspot has a bad power');
    if (!Object.hasOwn(SATELLITE_NAMES, satellite) || !['n', 'h'].includes(confidence)) bad('a hotspot has a bad satellite or confidence');
    return { id, lon, lat, time, frp, satellite: SATELLITE_NAMES[satellite] };
  });
  if (!Number.isInteger(json.leftOut?.unreadable) || json.leftOut.unreadable < 0) bad('no count of unreadable rows');
  return { made, unread: json.leftOut.unreadable, missing: json.satellites.filter((x) => !x.ok).map((x) => SATELLITE_NAMES[x.id]), spots: spots.sort((a, b) => b.time - a.time) };
}

export async function getHotspots({ bbox, signal, fetchImpl } = {}) {
  return parseHotspots(await fetchJson(ADDRESS, { signal, fetchImpl, timeoutMs: 20000, maxBytes: 8_000_000 }), bbox);
}

/** 0, 1 or 2: the class of AGES a hotspot is in now; -1 when it is too old to show. */
export function ageClass(time, now) {
  return AGES.findIndex((h) => now - time < h * HOUR);
}

/** The hotspots still new enough to show. */
export const recent = (file, now) => file.spots.filter((h) => ageClass(h.time, now) >= 0);

/** 'loading', 'failed' (nothing to show), 'stale' (the file is not being renewed), 'kept' (the last try failed, an earlier file is shown) or 'ok'. */
export function condition({ file, error }, now) {
  if (!file) return error ? 'failed' : 'loading';
  if (now - file.made > STALE_MS) return 'stale';
  return error ? 'kept' : 'ok';
}

/** How long ago, in whole minutes under one hour and whole hours after that. */
export function ago(time, now, t) {
  const minutes = Math.max(0, Math.floor((now - time) / 60_000));
  return minutes < 60 ? t('ago.minutes', { n: minutes }) : t('ago.hours', { n: Math.floor(minutes / 60) });
}

/** Lines [{ label, value }] of the box of a hotspot. */
export function describeHotspot(h, { t, locale, now }) {
  const line = (label, value) => ({ label: t(`hotspots.label.${label}`), value });
  const lines = [line('type', t('hotspots.heat').toUpperCase()), line('seen', `${when(h.time, now, locale)} (${ago(h.time, now, t)})`)];
  if (h.frp !== null) lines.push(line('power', `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(h.frp)} MW`));
  lines.push(line('satellite', h.satellite), line('src', 'NASA FIRMS'));
  return lines;
}

/** Points for the map; the newest are drawn on top. */
export const toPoints = (spots, now) => ({
  type: 'FeatureCollection',
  features: spots.map((h) => ({ type: 'Feature', properties: { id: h.id, age: ageClass(h.time, now), rank: h.time / 1000 }, geometry: { type: 'Point', coordinates: [h.lon, h.lat] } })),
});
