// Experimental perimeters: outlines drawn around the satellite hotspots of each fire (method: PERIMETERS.md), from the small file the scheduled
// job makes every hour (tools/hotspots, format in docs/FORMATS.md). Nothing here touches the page. A file with any problem is refused as a whole.
import { SATELLITE_NAMES, ago } from './hotspots.js';
import { fetchJson } from './net.js';
import { natureWord, when } from './occurrences.js';

export const ADDRESS = 'https://raw.githubusercontent.com/soraimperial/argus/data/perimeters.json';
const HOUR = 3600_000, DAY = 24 * HOUR, ACTIVE_MS = 5 * DAY; // a fire without a new hotspot for 5 days is over, as in the method
const OLDER_MS = 30 * DAY; // the job looks this far back: an older fire is shown only while an occurrence near it is open (fire-match.js)
export const FRONT_MS = 24 * HOUR; // the active front is drawn while its hotspots are newer than this
const MAX_FIRES = 2000, MAX_POINTS = 400_000;
const ROOM = 0.05; // degrees: an outline reaches a little beyond its hotspots, which lie in the region

const bad = (why) => { throw new RangeError(`perimeter file: ${why}`); };
const whole = (v) => Number.isInteger(v) && v >= 0;

/** Returns { made, leftOut: { small, tooLarge, steady }: active fires without an outline, missing: [satellite names], fires: [{ id, first, last, hotspots, areaHa, outline, front }] }; times in ms, front may be null. */
export function parsePerimeters(json, bbox) {
  if (!json || typeof json !== 'object' || json.format !== 'argus-perimeters' || json.version !== 1) bad('unknown format or version');
  const made = typeof json.made === 'string' ? Date.parse(json.made) : NaN;
  if (!Number.isFinite(made)) bad('no valid time');
  if (!Array.isArray(json.satellites) || !json.satellites.length || json.satellites.some((s) => !Object.hasOwn(SATELLITE_NAMES, s?.id) || typeof s.ok !== 'boolean')) bad('bad list of satellites');
  const older = json.older ?? []; // files made before December 2026 have none
  if (![json.fires, older].every((l) => Array.isArray(l) && l.length <= MAX_FIRES)) bad('bad list of fires');
  const [w, s, e, n] = [bbox[0] - ROOM, bbox[1] - ROOM, bbox[2] + ROOM, bbox[3] + ROOM];
  let points = 0;
  const line = (l, least) => {
    if (!Array.isArray(l) || l.length < least || (points += l.length) > MAX_POINTS) bad('a line has too few or too many points');
    for (const p of l) if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || p[0] < w || p[0] > e || p[1] < s || p[1] > n) bad('a point is outside the region');
  };
  const ring = (r) => { line(r, 4); if (r[0][0] !== r.at(-1)[0] || r[0][1] !== r.at(-1)[1]) bad('an outline is not closed'); };
  const list = (l) => (Array.isArray(l) && l.length ? l : bad('an empty outline'));
  const fires = [...json.fires, ...older].map((f, id) => {
    if (!f || typeof f !== 'object') bad('a fire is not an object');
    const first = f.first * 1000, last = f.last * 1000;
    if (!Number.isFinite(f.first) || !Number.isFinite(f.last) || first > last || last > made + HOUR || last < made - (id < json.fires.length ? ACTIVE_MS : OLDER_MS) - DAY) bad('a fire has no valid times');
    if (!whole(f.hotspots) || !whole(f.areaHa)) bad('a fire has bad numbers');
    for (const polygon of list(f.outline)) for (const r of list(polygon)) ring(r);
    if (f.front !== null) for (const l of list(f.front)) line(l, 2);
    return { id, first, last, hotspots: f.hotspots, areaHa: f.areaHa, outline: f.outline, front: f.front };
  });
  const out = json.leftOut;
  if (!out || ![out.small, out.tooLarge, out.steady].every(whole)) bad('no count of the fires without an outline');
  return { made, unread: 0, leftOut: { small: out.small, tooLarge: out.tooLarge, steady: out.steady }, missing: json.satellites.filter((x) => !x.ok).map((x) => SATELLITE_NAMES[x.id]), fires };
}

export async function getPerimeters({ bbox, signal, fetchImpl } = {}) {
  return parsePerimeters(await fetchJson(ADDRESS, { signal, fetchImpl, timeoutMs: 20000, maxBytes: 8_000_000 }), bbox);
}

/** What the panel says of the active fires without an outline; empty when there are none. */
export function describeLeftOut({ leftOut }, t) {
  return Object.entries(leftOut).filter(([, n]) => n > 0).map(([why, n]) => t(`perimeters.left_${why.toLowerCase()}`, { n }));
}

/** What the box says of the occurrence, short enough for one line: its own box has the rest. No occurrence near is never a reason to call the fire a burn: it may be closed, or not reported. */
function occurrenceWords({ match, list }, t) {
  if (!match) return list === 'whole' ? t('perimeters.no_occurrence') : list === 'unsure' ? t('perimeters.list_unsure') : null;
  const what = match.kind === 'fire' ? t('perimeters.wildfire') : natureWord(match, t);
  return [what, match.place.town].filter(Boolean).join(', ');
}

/** Lines [{ label, value, hint? }] of the box of a perimeter. The area is an estimate: two figures are given, no more. */
export function describePerimeter(f, { t, locale, now }) {
  const line = (label, value) => ({ label: t(`perimeters.label.${label}`), value }), number = (v, more) => new Intl.NumberFormat(locale, more).format(v);
  const occurrence = occurrenceWords(f, t);
  return [line('type', t('perimeters.kind').toUpperCase()), ...(occurrence ? [{ ...line('occurrence', occurrence.toUpperCase()), ...(f.match && { hint: t('perimeters.match_hint') }) }] : []), line('area', `~${number(f.areaHa, { maximumSignificantDigits: 2 })} ha`),
    line('first', when(f.first, now, locale)), line('last', `${when(f.last, now, locale)} (${ago(f.last, now, t)})`),
    line('hotspots', number(f.hotspots)), line('src', t('perimeters.made_by').toUpperCase())];
}

/** Outlines and active fronts for the map; the smaller fires are drawn on top. */
export function toShapes(fires, now) {
  const feature = (f, part, type, coordinates) => ({ type: 'Feature', properties: { id: f.id, part, look: f.look }, geometry: { type, coordinates } });
  return {
    type: 'FeatureCollection',
    features: fires.toSorted((a, b) => b.areaHa - a.areaHa).flatMap((f) => [feature(f, 'outline', 'MultiPolygon', f.outline),
      ...(f.front && now - f.last <= FRONT_MS ? [feature(f, 'front', 'MultiLineString', f.front)] : [])]),
  };
}
