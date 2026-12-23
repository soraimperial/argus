// The rule that makes a place a permanent heat source. Pure.
const M_LAT = 111_320;
export const RULE = Object.freeze({
  types: Object.freeze(['2', '3']), // what NASA's archive calls static land source and offshore
  joinM: 750, // two VIIRS pixels
  minDays: 10, // different days ...
  minMonths: 6, // ... in different months: a fire, even a long one, does not last this long
  share: 0.95, // the circle holds this share of the hotspots: a few stray ones would stretch it over open land, where a real fire would be missed
  edgeM: 187.5, // half a pixel round the outermost of them
});

const metres = (a, b) => Math.hypot((a.lon - b.lon) * M_LAT * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180), (a.lat - b.lat) * M_LAT);

function describe(group, rule) {
  const middle = (k) => {
    const v = group.map((s) => s[k]).sort((a, b) => a - b);
    return Number(((v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2).toFixed(4));
  };
  const centre = { lon: middle('lon'), lat: middle('lat') };
  const away = group.map((s) => metres(centre, s)).sort((a, b) => a - b);
  const days = new Set(group.map((s) => s.date)).size, months = new Set(group.map((s) => s.date.slice(0, 7))).size;
  return { ...centre, radiusM: Math.ceil(away[Math.min(away.length - 1, Math.floor(rule.share * away.length))] + rule.edgeM), days, months };
}

/**
 * spots: [{ lon, lat, date 'YYYY-MM-DD', confidence, type }]. Returns [{ id, lon, lat, radiusM, days, months, kind }], most days first.
 * confirmed: [{ lon, lat, kind }], places recognised on imagery. One that lies on a site found by the rule gives it its kind (else null);
 * any other becomes a site made of all the hotspots, whatever their type, within joinM of it. Throws when it has none.
 */
export function findSites(spots, confirmed = [], rule = RULE) {
  const rest = spots.filter((s) => rule.types.includes(s.type) && s.confidence !== 'l');
  const sites = [];
  while (rest.length) {
    const group = [rest.pop()];
    for (let i = 0; i < group.length; i++) {
      for (let j = rest.length - 1; j >= 0; j--) if (metres(group[i], rest[j]) <= rule.joinM) group.push(...rest.splice(j, 1));
    }
    const days = new Set(group.map((s) => s.date)).size, months = new Set(group.map((s) => s.date.slice(0, 7))).size;
    if (days < rule.minDays || months < rule.minMonths) continue;
    sites.push({ ...describe(group, rule), kind: null });
  }
  for (const c of confirmed) {
    const known = sites.find((s) => metres(s, c) <= s.radiusM);
    if (known) { known.kind = c.kind; continue; }
    const group = spots.filter((s) => s.confidence !== 'l' && metres(s, c) <= rule.joinM);
    if (!group.length) throw new RangeError(`no hotspot near the confirmed place ${c.lat}, ${c.lon}`);
    sites.push({ ...describe(group, rule), kind: c.kind });
  }
  return sites.sort((a, b) => b.days - a.days || a.lon - b.lon).map((s, i) => ({ id: `static-${i + 1}`, ...s }));
}
