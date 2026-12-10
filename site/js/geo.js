// Placing a simulation grid on the map. Small areas (a few km) use a flat local approximation.
const M_PER_DEG_LAT = 111_320;

export function metresPerDegree(lat) {
  return { lat: M_PER_DEG_LAT, lon: M_PER_DEG_LAT * Math.cos(lat * Math.PI / 180) };
}

/**
 * A grid of nx by ny cells of cs metres, centred on (lon, lat), row 0 at the north.
 * Returns the four corners for a map image (top-left, top-right, bottom-right, bottom-left)
 * and functions to convert between cells and coordinates.
 */
export function gridAround(lon, lat, nx, ny, cs) {
  if (!(Math.abs(lat) < 85)) throw new RangeError('grid too close to a pole');
  const m = metresPerDegree(lat);
  const halfW = nx * cs / 2 / m.lon, halfH = ny * cs / 2 / m.lat;
  const west = lon - halfW, north = lat + halfH;
  return {
    corners: [[west, north], [lon + halfW, north], [lon + halfW, lat - halfH], [west, lat - halfH]],
    cellOf: (x, y) => [Math.floor((x - west) * m.lon / cs), Math.floor((north - y) * m.lat / cs)],
    centreCell: [Math.floor(nx / 2), Math.floor(ny / 2)],
  };
}
