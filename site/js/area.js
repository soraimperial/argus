// The ground a run covers: how far it reaches from the start on each side, and how it grows until the whole fire fits (SPREAD_MODEL.md, 9.5).
// Pure calculation. An area is { west, east, north, south: cells beside the cell where the fire starts, cs: cell size in metres }.
import { metresPerDegree } from './geo.js';

export const SIDES = Object.freeze(['west', 'east', 'north', 'south']);
const FAR = 1e8; // arrival times from the engine: 1e9 = never
const MARGIN = 1.3; // room beyond the reach expected from the time the fire took to get to the side
const invalid = (msg) => { throw new RangeError(msg); };

/** The first area of a run: a square of n cells of cs metres, n odd. */
export function firstArea({ nx, cs }) {
  if (!Number.isInteger(nx) || nx < 3 || nx % 2 === 0 || !(cs > 0)) invalid('the first area needs an odd number of cells and a cell size');
  const half = (nx - 1) / 2;
  return { west: half, east: half, north: half, south: half, cs };
}

/** The grid of an area around its start, in the form of gridAround (geo.js): { corners, centreCell (where the fire starts), nx, ny, cs }. */
export function gridOf(lon, lat, area) {
  if (!(Math.abs(lat) < 85)) throw new RangeError('grid too close to a pole');
  const { west, east, north, south, cs } = area, m = metresPerDegree(lat);
  const x0 = lon - (west + 0.5) * cs / m.lon, x1 = lon + (east + 0.5) * cs / m.lon;
  const y0 = lat + (north + 0.5) * cs / m.lat, y1 = lat - (south + 0.5) * cs / m.lat;
  return { corners: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], centreCell: [west, north], nx: west + east + 1, ny: north + south + 1, cs };
}

/** First time (minutes) the fire is on each side of the grid, null where it is not. */
export function sideTimes(T, nx, ny) {
  if (!T || T.length !== nx * ny) invalid('arrival times do not match the grid');
  const first = { west: Infinity, east: Infinity, north: Infinity, south: Infinity };
  const see = (side, t) => { if (t >= 0 && t < FAR && t < first[side]) first[side] = t; };
  for (let x = 0; x < nx; x++) { see('north', T[x]); see('south', T[(ny - 1) * nx + x]); }
  for (let y = 0; y < ny; y++) { see('west', T[y * nx]); see('east', T[y * nx + nx - 1]); }
  return Object.fromEntries(SIDES.map((s) => [s, first[s] === Infinity ? null : first[s]]));
}

// The same ground in larger cells, k times or as much as the limits ask for.
function inLargerCells(area, k, { maxCells, maxSide }) {
  for (;;) {
    const cs = Math.ceil(area.cs * k), by = cs / area.cs;
    const out = { cs, ...Object.fromEntries(SIDES.map((s) => [s, Math.ceil(area[s] / by)])) };
    const nx = out.west + out.east + 1, ny = out.north + out.south + 1;
    if (Math.max(nx, ny) <= maxSide && nx * ny <= maxCells) return out;
    k *= 1.02;
  }
}

/** The same ground in cells half as large again, for a run that needs too much time. */
export const coarserArea = (area) => inLargerCells(area, 1.5, { maxCells: Infinity, maxSide: Infinity });

/**
 * A larger area for a fire that reached a side of its grid, or null when the whole fire is inside.
 *   Each side the fire reached is moved out, by the time it took to get there. No side goes beyond the region's box: nothing can burn there.
 *   The cell size stays, unless the grid would pass maxCells or maxSide.
 */
export function grownArea({ area, T, minutes, lon, lat, bbox, maxCells, maxSide }) {
  if (!(minutes > 0)) invalid('minutes must be more than 0');
  const { nx, ny } = gridOf(lon, lat, area), times = sideTimes(T, nx, ny), m = metresPerDegree(lat);
  const [w, s, e, n] = bbox;
  const metres = { west: (lon - w) * m.lon, east: (e - lon) * m.lon, north: (n - lat) * m.lat, south: (lat - s) * m.lat };
  const out = { ...area };
  let grew = false;
  for (const side of SIDES) {
    const most = Math.max(1, Math.ceil(metres[side] / area.cs) + 2);
    if (times[side] === null || area[side] >= most) continue;
    const factor = Math.min(4, Math.max(1.5, MARGIN * minutes / Math.max(times[side], 1)));
    out[side] = Math.min(most, Math.ceil(area[side] * factor));
    grew = true;
  }
  if (!grew) return null;
  const cells = (out.west + out.east + 1) * (out.north + out.south + 1), longest = Math.max(out.west + out.east, out.north + out.south) + 1;
  return cells <= maxCells && longest <= maxSide ? out : inLargerCells(out, Math.max(longest / maxSide, Math.sqrt(cells / maxCells), 1), { maxCells, maxSide });
}
