// Fuel model of each grid cell, read from the national fuel map: squares of 512 x 512 cells of 25 m, each cell one grey number
// that stands for a land cover class, a fuel model and the step that chose it (made by tools/fuel-map/tiles.py).
// The map is in UTM; the grid of a run is in longitude and latitude, so every place is converted before it is looked up.
import { withIrrigated } from './irrigation.js';
import { fetchPicture, gridLandcover, pixelsPerCell } from './landcover.js';
import { fetchJson, NetError } from './net.js';
import { readPicture } from './picture-reader.js';

export const AT_ONCE = 6; // squares asked for at the same time
const MAX_VALUES = 256, MAX_SQUARES = 5000;

function invalid(msg) { throw new RangeError(`fuel map: ${msg}`); }
const whole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

/**
 * The index file of the map, checked. coverCodes: classes of the land cover file; fuelNumbers: numbers of the known fuel models.
 * A class or a model this page does not know refuses the whole map: a guess would give wrong fuels.
 */
export function checkFuelMap(x, coverCodes, fuelNumbers) {
  if (!x || x.format !== 'argus-fuel-map' || x.version !== 1) invalid('not a fuel map index of a version known here');
  if (x.crs !== 'EPSG:32629') invalid('the map must be in UTM zone 29 (EPSG:32629)');
  if (!/^\d{4}-\d\d-\d\d$/.test(x.date) || !Number.isFinite(Date.parse(x.date))) invalid('the date is not valid');
  if (!whole(x.lastFireYear, 1975, 2100)) invalid('the year of the last fires is not valid');
  if (!Number.isFinite(x.west) || !Number.isFinite(x.north)) invalid('the corner is not valid');
  if (!(x.cell > 0 && x.cell <= 1000)) invalid('the cell size is not valid');
  if (!whole(x.width, 1, 100_000) || !whole(x.height, 1, 100_000) || !whole(x.side, 16, 4096)) invalid('the size is not valid');
  if (typeof x.folder !== 'string' || !/^[0-9a-z-]{1,40}$/.test(x.folder)) invalid('the folder is not valid');
  if (!Array.isArray(x.values) || x.values.length < 2 || x.values.length > MAX_VALUES || x.values[0] !== null) invalid('the list of values is not valid');
  const covers = new Set(coverCodes), fuels = new Set(fuelNumbers);
  const values = x.values.map((v, i) => {
    if (i === 0) return null;
    if (!v || !covers.has(v.cover)) invalid(`value ${i} has an unknown land cover class`);
    if (v.fuel !== null && !fuels.has(v.fuel)) invalid(`value ${i} has an unknown fuel model`);
    if (!whole(v.step, 1, 255)) invalid(`value ${i} has no valid step`);
    if (v.bare !== undefined && v.bare !== true) invalid(`value ${i} has no valid mark for burnt trees`);
    return Object.freeze({ cover: v.cover, fuel: v.fuel, step: v.step, bare: v.bare === true });
  });
  const rows = Math.ceil(x.height / x.side), columns = Math.ceil(x.width / x.side);
  if (!Array.isArray(x.files) || !x.files.length || x.files.length > MAX_SQUARES) invalid('the list of squares is not valid');
  for (const f of x.files) {
    const m = typeof f === 'string' && /^(\d{1,4})-(\d{1,4})$/.exec(f);
    if (!m || +m[1] >= rows || +m[2] >= columns) invalid('the list of squares has a wrong name');
  }
  const { date, lastFireYear, west, north, cell, width, height, side, folder } = x;
  return Object.freeze({ date, lastFireYear, west, north, cell, width, height, side, folder, values: Object.freeze(values), files: new Set(x.files) });
}

// Transverse Mercator by the series of Kruger, to the third order: well under a millimetre inside a zone.
const A = 6378137, F = 1 / 298.257223563, N = F / (2 - F), E = Math.sqrt(F * (2 - F));
const RADIUS = (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64) * 0.9996;
const ALPHA = [N / 2 - (2 / 3) * N ** 2 + (5 / 16) * N ** 3, (13 / 48) * N ** 2 - (3 / 5) * N ** 3, (61 / 240) * N ** 3];
const RAD = Math.PI / 180, MIDDLE = -9; // central meridian of zone 29

/** [east, north] in metres, UTM zone 29 north, of a longitude and latitude (WGS 84). */
export function toUtm29(lon, lat) {
  const s = Math.sin(lat * RAD), l = (lon - MIDDLE) * RAD;
  const t = Math.sinh(Math.atanh(s) - E * Math.atanh(E * s));
  const xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.hypot(1, t));
  let x = eta, y = xi;
  ALPHA.forEach((a, i) => {
    const k = 2 * (i + 1);
    x += a * Math.cos(k * xi) * Math.sinh(k * eta);
    y += a * Math.sin(k * xi) * Math.cosh(k * eta);
  });
  return [500_000 + RADIUS * x, RADIUS * y];
}

/** For n x n points in each cell of the grid: the square of the map (row * columns + column, or -1) and the cell inside it. */
function places(map, corners, nx, ny, n) {
  const [west, north] = corners?.[0] || [], [east, south] = corners?.[2] || [];
  if (![west, north, east, south].every(Number.isFinite) || !(east > west) || !(north > south)) invalid('grid corners are not valid');
  const w = nx * n, h = ny * n, columns = Math.ceil(map.width / map.side);
  const square = new Int32Array(w * h).fill(-1), inside = new Int32Array(w * h);
  for (let y = 0, i = 0; y < h; y++) {
    const lat = north - ((y + 0.5) / h) * (north - south);
    for (let x = 0; x < w; x++, i++) {
      const [e, m] = toUtm29(west + ((x + 0.5) / w) * (east - west), lat);
      const c = Math.floor((e - map.west) / map.cell), r = Math.floor((map.north - m) / map.cell);
      if (!(c >= 0 && r >= 0 && c < map.width && r < map.height)) continue;
      const sc = Math.floor(c / map.side), sr = Math.floor(r / map.side);
      square[i] = sr * columns + sc;
      inside[i] = (r - sr * map.side) * map.side + (c - sc * map.side);
    }
  }
  return { square, inside, columns };
}

/**
 * One value for each cell from its n x n points: the most common fuel, then the most common value with that fuel, so that one
 * fuel chosen for two reasons counts as one. A tie goes to the one nearest the centre. 0 if fewer than half the points are known.
 */
export function commonValues(points, nx, ny, n, values) {
  if (points.length !== nx * ny * n * n) invalid('the points do not match the grid');
  if (n === 1) return points.slice();
  const middle = (n - 1) / 2, order = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) order.push({ x, y, d: (x - middle) ** 2 + (y - middle) ** 2 });
  order.sort((a, b) => a.d - b.d);
  const out = new Uint8Array(nx * ny), fuels = new Map(), seen = new Map();
  const most = (counts) => { let best = 0, key; for (const [k, c] of counts) if (c > best) { best = c; key = k; } return key; };
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      fuels.clear(); seen.clear();
      let known = 0;
      for (const o of order) {
        const v = points[(y * n + o.y) * nx * n + x * n + o.x];
        if (!v) continue;
        known++;
        fuels.set(values[v].fuel, (fuels.get(values[v].fuel) || 0) + 1);
        seen.set(v, (seen.get(v) || 0) + 1);
      }
      if (known * 2 < n * n) continue;
      const fuel = most(fuels);
      for (const v of seen.keys()) if (values[v].fuel !== fuel) seen.delete(v);
      out[y * nx + x] = most(seen);
    }
  }
  return out;
}

/** The numbers of one square, from its picture. */
export function squareNumbers({ width, height, data }, map) {
  if (width !== map.side || height !== map.side || data.length !== width * height * 4) invalid(`a square is not ${map.side} x ${map.side}`);
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) {
    const v = data[4 * i];
    if (data[4 * i + 1] !== v || data[4 * i + 2] !== v || data[4 * i + 3] !== 255) invalid('a square is not a grey picture');
    if (v >= map.values.length) invalid(`a square has the number ${v}, which has no meaning`);
    out[i] = v;
  }
  return out;
}

/**
 * The fuel map for a grid. base: address of the folder with index.json, ending in "/"; map: as checkFuelMap returns it;
 * corners and cs as for gridAround. Returns { value, outside }: value[i] is a position in map.values, 0 where the map has
 * nothing (sea, another country), and outside counts those cells. Fails whole if any square fails.
 */
export async function gridFuelMap({ base, map, corners, nx, ny, cs, signal, timeoutMs = 20000, fetchImpl = globalThis.fetch, readFile = readPicture }) {
  const n = pixelsPerCell(nx, ny, cs), { square, inside, columns } = places(map, corners, nx, ny, n);
  const name = (k) => `${Math.floor(k / columns)}-${k % columns}`;
  const wanted = [...new Set(square)].filter((k) => k >= 0 && map.files.has(name(k)));
  const read = new Map(), stop = new AbortController();
  const cancel = () => stop.abort();
  if (signal?.aborted) cancel(); else signal?.addEventListener('abort', cancel, { once: true });
  const worker = async () => {
    while (wanted.length) {
      if (stop.signal.aborted) throw new NetError('ABORTED', 'cancelled');
      const k = wanted.shift();
      const url = new URL(`${map.folder}/${name(k)}.png`, base).href;
      read.set(k, squareNumbers(await readFile(await fetchPicture(url, { fetchImpl, signal: stop.signal, timeoutMs })), map));
    }
  };
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
  } catch (err) {
    stop.abort(); // the other squares are of no use now
    throw err;
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
  const points = new Uint8Array(square.length);
  for (let i = 0; i < points.length; i++) { const s = read.get(square[i]); if (s) points[i] = s[inside[i]]; }
  const value = commonValues(points, nx, ny, n, map.values);
  return { value, outside: value.reduce((sum, v) => sum + (v === 0 ? 1 : 0), 0) };
}

const IRRIGATED = 2, LOW_GRASS = 232; // step of tools/fuel-map/build.py; number of the low grass model
// Steps that say more than the land cover does. Burnt land by its age in whole years; shrubs under oaks seen in height maps or inferred.
const REASONS = Object.freeze({ 3: 'open', 4: 'burnt_1_5', 5: 'burnt_1_10', 6: 'burnt_2_5', 7: 'burnt_10', 70: 'burnt_6_9', 111: 'shrubs_seen', 112: 'shrubs_likely' });

/** Why a cell has its fuel, as the end of a text key, or null where the land cover alone decided. */
export function reasonOf({ fuel, step }) {
  if (fuel === null) return step === 4 || step === 5 ? 'burnt_0' : null;
  if (fuel === LOW_GRASS && step === 111) return 'grass_seen';
  if (fuel === LOW_GRASS && step === 112) return 'grass_likely';
  return REASONS[step] ?? null;
}

/**
 * The values of the map as a list of land cover classes, position v - 1 for value v: the class of the crosswalk with the fuel
 * of the map in place of its own, and without trees where they burnt and are not back. codes: Map from model number to model code.
 */
export function classesOfMap(map, classes, codes) {
  const byCode = new Map(classes.map((c) => [c.code, c]));
  return map.values.slice(1).map((v) => {
    const { code, name, trees } = byCode.get(v.cover);
    return { code, name, trees: v.bare ? 'none' : trees ?? 'none', fuel: v.fuel === null ? null : codes.get(v.fuel), reason: reasonOf(v), ...(v.step === IRRIGATED && { irrigated: true }) };
  });
}

/**
 * Reads the index of the fuel map in a folder: { base, map, classes }, for gridFuel. classes: those of the checked crosswalk; codes: Map from the
 * number of every fuel model the page has to its code.
 */
export async function loadFuelMap(base, classes, codes, { fetchImpl, timeoutMs = 10000 } = {}) {
  const map = checkFuelMap(await fetchJson(new URL('index.json', base).href, { timeoutMs, fetchImpl }), classes.map((c) => c.code), codes.keys());
  return { base, map, classes: classesOfMap(map, classes, codes) };
}

/**
 * Class and fuel of every cell of a grid: { cls, classes, from }, cls[i] a position in classes or -1 where there is no map.
 * from: 'map', or 'cover' where the region has no fuel map or it cannot be read: then the fuel comes from land cover alone,
 * and mapFailed says that a map was expected. getMap: null, or gives what loadFuelMap returns. land: options of gridLandcover.
 */
export async function gridFuel({ getMap, land, corners, nx, ny, cs, signal, timeoutMs, fetchImpl, readFile }) {
  const grid = { corners, nx, ny, cs, signal, ...(timeoutMs && { timeoutMs }), ...(fetchImpl && { fetchImpl }) };
  if (getMap) {
    try {
      const { base, map, classes } = await getMap();
      const { value } = await gridFuelMap({ base, map, ...grid, ...(readFile && { readFile }) });
      return { cls: Int16Array.from(value, (v) => v - 1), classes, from: 'map', date: map.date, lastFireYear: map.lastFireYear };
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn('Fuel map not available:', err);
    }
  }
  const cover = await gridLandcover({ ...land, ...grid });
  return { ...cover, classes: withIrrigated(land.crosswalk.classes).classes, from: 'cover', mapFailed: Boolean(getMap) };
}

/** The position in classes of the same ground as start, a class of an earlier reading: the very same, else one with its land cover that burns; -1 if none. */
export function sameGround(start, classes) {
  const same = classes.indexOf(start);
  return same >= 0 ? same : classes.findIndex((c) => c.code === start.code && c.fuel !== null);
}
