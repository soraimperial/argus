// Places that are hot all year round without a wildfire (cement works, refineries, smelters), seen by the satellites as hotspots.
// The near-real-time hotspot file does not say what kind of heat source a hotspot is; this list, made from the archive (which does),
// tells the fire tracker. Pure: file content in, checked list out. Format: docs/FORMATS.md.
const M_LAT = 111_320;
export const MAX_SITE_RADIUS_M = 2000;

function invalid(msg) { throw new RangeError(`static sites file: ${msg}`); }

/** Checks a regions/<id>/static-sites.json (already parsed) and returns its sites: [{ id, lon, lat, radiusM, place, kind }]. Refused whole if anything is wrong. */
export function parseStaticSites(data) {
  if (!data || typeof data !== 'object' || data.format !== 'argus-static-sites' || data.version !== 1) invalid('unknown format or version');
  if (!Array.isArray(data.sites) || data.sites.length > 5000) invalid('sites must be a list of at most 5000');
  const ids = new Set();
  return data.sites.map((s) => {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !s.id || ids.has(s.id)) invalid('each site needs its own id');
    ids.add(s.id);
    if (!(Number.isFinite(s.lon) && Math.abs(s.lon) <= 180 && Number.isFinite(s.lat) && Math.abs(s.lat) <= 90)) invalid(`${s.id} has no valid position`);
    if (!(Number.isFinite(s.radiusM) && s.radiusM > 0 && s.radiusM <= MAX_SITE_RADIUS_M)) invalid(`${s.id} has no valid radius`);
    if (typeof s.place !== 'string') invalid(`${s.id} has no place`);
    if (s.kind !== null && typeof s.kind !== 'string') invalid(`${s.id} has a bad kind`);
    return { id: s.id, lon: s.lon, lat: s.lat, radiusM: s.radiusM, place: s.place, kind: s.kind };
  });
}

/** The site a hotspot { lon, lat } lies on, or null. */
export function siteAt(sites, { lon, lat }) {
  for (const s of sites) {
    const y = (lat - s.lat) * M_LAT;
    if (Math.abs(y) > s.radiusM) continue;
    if (Math.hypot((lon - s.lon) * M_LAT * Math.cos(s.lat * Math.PI / 180), y) <= s.radiusM) return s;
  }
  return null;
}
