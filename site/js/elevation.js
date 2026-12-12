// Ground height for the simulation grid from Terrarium-coded map tiles (Web Mercator, 512 px). Pure functions, no
// page code: the page fetches the pictures and passes their pixels in, so each step is tested on its own.
// Height in metres = red * 256 + green + blue / 256 - 32768 (tilezen/joerd, docs/formats.md).

export const TILE_SIZE = 512;
export const MAX_ZOOM = 12; // highest zoom used; finer tiles do not exist everywhere
export const MAX_TILES = 64; // most tiles one grid may ask for
export const HEIGHT_M = Object.freeze([-500, 9000]); // same range the engine accepts

const EQUATOR_M = 2 * Math.PI * 6378137; // Web Mercator circumference

function invalid(msg) { throw new RangeError(msg); }

/** The coarsest zoom whose pixel is no larger than the cell (cs, metres) at this latitude, never above MAX_ZOOM. */
export function zoomFor(cs, lat) {
  if (!(cs > 0)) invalid('cell size must be more than 0');
  if (!(Math.abs(lat) < 85)) invalid('latitude must be within 85 degrees of the equator');
  const pixelAtZoom0 = EQUATOR_M * Math.cos(lat * Math.PI / 180) / TILE_SIZE;
  return Math.min(MAX_ZOOM, Math.max(0, Math.ceil(Math.log2(pixelAtZoom0 / cs))));
}

export function tileUrl(template, { z, x, y }) {
  return template.replace('{z}', z).replace('{x}', x).replace('{y}', y);
}

/** Pixels (RGBA, row 0 at the north) of one tile to heights in metres. A tile with any unusable pixel is refused. */
export function decodeTerrarium(rgba) {
  const n = TILE_SIZE * TILE_SIZE;
  if (!rgba || rgba.length !== n * 4) invalid(`an elevation tile must be ${TILE_SIZE} x ${TILE_SIZE} pixels`);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const h = rgba[4 * i] * 256 + rgba[4 * i + 1] + rgba[4 * i + 2] / 256 - 32768;
    if (rgba[4 * i + 3] !== 255 || !(h >= HEIGHT_M[0] && h <= HEIGHT_M[1])) invalid(`elevation tile has a pixel without a usable height (pixel ${i})`);
    out[i] = h;
  }
  return out;
}

// Where each column and row of cell centres falls, in pixels of the whole world at zoom z. Pixel i has its centre
// at i + 0.5, so 0.5 is taken off here: a whole number then means "exactly on the centre of a pixel".
function samplePositions(corners, nx, ny, z) {
  if (!Number.isInteger(nx) || !Number.isInteger(ny) || nx < 1 || ny < 1) invalid('grid size nx and ny must be positive whole numbers');
  if (!Number.isInteger(z) || z < 0 || z > MAX_ZOOM) invalid(`zoom must be a whole number from 0 to ${MAX_ZOOM}`);
  const [west, north] = (corners && corners[0]) || [];
  const [east, south] = (corners && corners[2]) || [];
  if (![west, north, east, south].every(Number.isFinite) || !(east > west) || !(north > south) || !(north < 85.1 && south > -85.1)) {
    invalid('grid corners are not valid');
  }
  const world = TILE_SIZE * 2 ** z;
  const px = new Float64Array(nx), py = new Float64Array(ny);
  for (let x = 0; x < nx; x++) px[x] = (west + (x + 0.5) * (east - west) / nx + 180) / 360 * world - 0.5;
  for (let y = 0; y < ny; y++) {
    const lat = (north - (y + 0.5) * (north - south) / ny) * Math.PI / 180;
    py[y] = (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2 * world - 0.5;
  }
  return { px, py, world };
}

const wrap = (i, world) => ((i % world) + world) % world; // across the 180th meridian
const clamp = (i, world) => Math.min(world - 1, Math.max(0, i));

/** The tiles needed to give every cell a height: [{ z, x, y, key }]. */
export function tilesFor(corners, nx, ny, z) {
  const { px, py, world } = samplePositions(corners, nx, ny, z);
  const range = (first, last, fix) => {
    const set = new Set();
    for (let i = Math.floor(first); i <= Math.floor(last) + 1; i++) set.add(Math.floor(fix(i, world) / TILE_SIZE));
    return [...set];
  };
  const xs = range(px[0], px[nx - 1], wrap), ys = range(py[0], py[ny - 1], clamp);
  if (xs.length * ys.length > MAX_TILES) invalid(`this area needs more than ${MAX_TILES} elevation tiles`);
  return ys.flatMap((y) => xs.map((x) => ({ z, x, y, key: `${z}/${x}/${y}` })));
}

/**
 * Height of every cell centre, from the four nearest pixels (bilinear).
 * tiles: Map of key -> heights from decodeTerrarium, or null where the server has no tile (open sea, for example).
 * Returns { Z, noData, missing }: noData[i] = 1 where a cell has no height (Z is 0 there, a filler the caller must
 * not let burn), missing = how many such cells. A tile that was never fetched is an error.
 */
export function sampleElevation({ corners, nx, ny, z, tiles }) {
  if (!(tiles instanceof Map)) invalid('tiles must be a Map');
  const { px, py, world } = samplePositions(corners, nx, ny, z);
  const Z = new Float64Array(nx * ny), noData = new Uint8Array(nx * ny);
  const pixel = (ix, iy) => {
    const x = wrap(ix, world), y = clamp(iy, world);
    const key = `${z}/${Math.floor(x / TILE_SIZE)}/${Math.floor(y / TILE_SIZE)}`;
    const t = tiles.get(key);
    if (t === null) return null;
    if (!t || t.length !== TILE_SIZE * TILE_SIZE) invalid(`elevation tile ${key} is missing or the wrong size`);
    return t[(y % TILE_SIZE) * TILE_SIZE + (x % TILE_SIZE)];
  };
  let missing = 0;
  for (let y = 0; y < ny; y++) {
    const iy = Math.floor(py[y]), fy = py[y] - iy;
    for (let x = 0; x < nx; x++) {
      const ix = Math.floor(px[x]), fx = px[x] - ix, i = y * nx + x;
      let h = 0;
      for (const [dx, dy, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
        if (w === 0) continue;
        const v = pixel(ix + dx, iy + dy);
        if (v === null) { noData[i] = 1; missing++; h = 0; break; }
        if (!(v >= HEIGHT_M[0] && v <= HEIGHT_M[1])) invalid('elevation tile holds a height out of range');
        h += w * v;
      }
      Z[i] = h;
    }
  }
  return { Z, noData, missing };
}
