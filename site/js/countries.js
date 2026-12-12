// Which country a point is in, from the outline file in regions/world. Only used to choose what to say about a fire
// started where there is no land cover map; the land cover map itself decides where a fire can start.

const PORTUGAL_ISLANDS_WEST_OF = -12; // longitude: Madeira and the Azores lie west of it, the mainland east

function inRing(ring, lon, lat) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[j];
    if ((y1 > lat) !== (y2 > lat) && lon < x1 + ((lat - y1) / (y2 - y1)) * (x2 - x1)) inside = !inside;
  }
  return inside;
}

/** The code of the country holding the point, or null at sea. A hole in a country's outline is not part of it. */
export function countryAt(data, lon, lat) {
  for (const f of data.features) {
    for (const rings of f.geometry.coordinates) {
      if (rings.reduce((inside, ring) => inside !== inRing(ring, lon, lat), false)) return f.properties.code;
    }
  }
  return null;
}

/** What kind of place this is: 'sea', 'islands' (Madeira, Azores), 'mainland' Portugal, or a foreign country's code. */
export function placeAt(data, lon, lat) {
  const code = countryAt(data, lon, lat);
  if (code === null) return 'sea';
  if (code !== 'PRT') return code;
  return lon < PORTUGAL_ISLANDS_WEST_OF ? 'islands' : 'mainland';
}
