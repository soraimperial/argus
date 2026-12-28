// Ties an experimental perimeter to the probable occurrence of ANEPC's list of open occurrences, by place and time, and decides which
// perimeters are shown (method and limits: PERIMETERS.md, section 3). Pure functions.
import { FRONT_MS } from './perimeters.js';

export const NEAR_KM = 2; // the occurrence is one point, often where the fire began or was reported: a choice of Argus
export const LATE_MS = 12 * 3600_000; // a satellite may see a fire before it is reported: the occurrence may open this long after the last hotspot
const ENDED_MS = 5 * 24 * 3600_000; // without a list of occurrences, a fire ends after this, as in the method
const KM_LAT = 111.2; // one degree of latitude, km
// Of several near occurrences a wildfire comes first: a wildfire must not be drawn as a burn.
const RANK = Object.freeze({ fire: 0, other: 1, mopup: 2, burn: 3 });

function inside(ring, x, y) {
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) is = !is;
  }
  return is;
}

/** Distance in km from a place to an outline (MultiPolygon coordinates); 0 inside it, gaps included. */
export function distanceKm(outline, lon, lat) {
  const kx = KM_LAT * Math.cos(lat * Math.PI / 180);
  let least = Infinity;
  for (const [ring] of outline) { // the first ring is the outer edge
    if (inside(ring, lon, lat)) return 0;
    for (let i = 1; i < ring.length; i++) {
      const ax = (ring[i - 1][0] - lon) * kx, ay = (ring[i - 1][1] - lat) * KM_LAT, dx = (ring[i][0] - lon) * kx - ax, dy = (ring[i][1] - lat) * KM_LAT - ay;
      const long = dx * dx + dy * dy, along = long ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / long)) : 0;
      least = Math.min(least, Math.hypot(ax + along * dx, ay + along * dy));
    }
  }
  return least;
}

/** The probable occurrence of a perimeter, or null. An occurrence without a time is judged by its place alone. */
export function matchOccurrence(fire, occurrences) {
  const near = occurrences.filter((o) => o.lon !== null && (o.start === null || o.start <= fire.last + LATE_MS))
    .map((o) => ({ o, km: distanceKm(fire.outline, o.lon, o.lat) })).filter(({ km }) => km <= NEAR_KM);
  near.sort((a, b) => RANK[a.o.kind] - RANK[b.o.kind] || a.km - b.km);
  return near[0]?.o ?? null;
}

function lookOf(match, age) {
  if (age > FRONT_MS) return 'old';
  if (!match) return 'unconfirmed';
  return match.kind === 'burn' ? 'burn' : 'active';
}

/**
 * The perimeters to show now, each with `match` (its probable open occurrence or null), `look` ('active' or 'burn', by its
 * occurrence; 'unconfirmed': no occurrence is known; 'old': no hotspot in the last 24 hours) and `list` (what is known of the list: 'whole', 'waiting' for its first answer, or 'unsure').
 * list: { fires, state }, the last list received and its state. An open occurrence keeps its perimeter, however long without a hotspot.
 * Without one, it goes 24 hours after its last hotspot; if the list cannot tell, after 5 days.
 */
export function shownPerimeters(file, now, list = null) {
  const occurrences = list?.fires ?? [], state = list?.state ?? 'unsure';
  return file.fires.flatMap((f) => {
    const match = matchOccurrence(f, occurrences), age = now - f.last;
    if (!match && age > (state === 'unsure' ? ENDED_MS : FRONT_MS)) return [];
    return [{ ...f, match, list: state, look: lookOf(match, age) }];
  });
}
