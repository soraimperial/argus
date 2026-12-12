// Elevation tiles (site/js/elevation.js): decoding, which tiles a grid needs, sampling, and bad input.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TILE_SIZE, MAX_ZOOM, zoomFor, tileUrl, decodeTerrarium, tilesFor, sampleElevation } from '../site/js/elevation.js';
import { gridAround } from '../site/js/geo.js';

const S = TILE_SIZE;

function rgbaOf(r, g, b, a = 255) {
  const out = new Uint8ClampedArray(S * S * 4);
  for (let i = 0; i < S * S; i++) out.set([r, g, b, a], 4 * i);
  return out;
}

// Tiles whose height is a known function of the world pixel, so the sampled value can be worked out by hand.
function madeUpTiles(list, height) {
  return new Map(list.map(({ key, x, y }) => {
    const t = new Float32Array(S * S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) t[j * S + i] = height(x * S + i, y * S + j);
    return [key, t];
  }));
}
const lonToPixel = (lon, z) => (lon + 180) / 360 * S * 2 ** z - 0.5;

test('Terrarium pixels decode to metres', () => {
  assert.equal(decodeTerrarium(rgbaOf(128, 0, 0))[0], 0);
  assert.equal(decodeTerrarium(rgbaOf(128, 100, 128))[S * S - 1], 100.5);
  assert.equal(decodeTerrarium(rgbaOf(137, 219, 68))[0], 2523.265625); // worked example in the format description
  assert.equal(decodeTerrarium(rgbaOf(127, 255, 0))[0], -1);
});

test('tiles without a usable height are refused', () => {
  assert.throws(() => decodeTerrarium(rgbaOf(0, 0, 0)), /usable height/); // -32768
  assert.throws(() => decodeTerrarium(rgbaOf(255, 255, 0)), /usable height/); // above 9000 m
  assert.throws(() => decodeTerrarium(rgbaOf(128, 0, 0, 0)), /usable height/); // see-through
  assert.throws(() => decodeTerrarium(new Uint8ClampedArray(256 * 256 * 4)), /512 x 512/);
  assert.throws(() => decodeTerrarium(null), /512 x 512/);
});

test('zoom: pixel no larger than the cell, capped', () => {
  assert.equal(zoomFor(25, 39), 12);
  assert.equal(zoomFor(40, 39), 11);
  assert.equal(zoomFor(120, 39), 9);
  assert.equal(zoomFor(1, 39), MAX_ZOOM);
  assert.throws(() => zoomFor(0, 39), /cell size/);
  assert.throws(() => zoomFor(30, 89), /latitude/);
  assert.equal(tileUrl('https://x.test/{z}/{x}/{y}.webp', { z: 12, x: 1944, y: 1569 }), 'https://x.test/12/1944/1569.webp');
});

test('a slope from west to east is read back exactly, across tile edges', () => {
  const { corners } = gridAround(-8, 40, 200, 100, 120);
  const z = 12, list = tilesFor(corners, 200, 100, z);
  assert.ok(new Set(list.map((t) => t.x)).size > 1, 'the grid crosses a tile edge');
  const origin = lonToPixel(corners[0][0], z);
  const tiles = madeUpTiles(list, (px) => (px - origin) / 10);
  const { Z, missing } = sampleElevation({ corners, nx: 200, ny: 100, z, tiles });
  assert.equal(missing, 0);
  const west = corners[0][0], east = corners[2][0];
  for (const [x, y] of [[0, 0], [57, 31], [199, 99]]) {
    const expected = (lonToPixel(west + (x + 0.5) * (east - west) / 200, z) - origin) / 10;
    assert.ok(Math.abs(Z[y * 200 + x] - expected) < 1e-3, `cell ${x}, ${y}`);
  }
});

test('row 0 is the north', () => {
  const { corners } = gridAround(-8, 40, 10, 10, 100);
  const list = tilesFor(corners, 10, 10, 11);
  const first = list[0].y * S;
  const tiles = madeUpTiles(list, (px, py) => (py - first) / 10); // higher towards the south
  const { Z } = sampleElevation({ corners, nx: 10, ny: 10, z: 11, tiles });
  assert.ok(Z[0] < Z[90]);
});

test('no tile at the server: those cells are marked, not made flat ground', () => {
  const { corners } = gridAround(-8, 40, 200, 100, 120);
  const list = tilesFor(corners, 200, 100, 12);
  const tiles = madeUpTiles(list, () => 250);
  const lastX = Math.max(...list.map((t) => t.x));
  for (const t of list) if (t.x === lastX) tiles.set(t.key, null);
  const { Z, noData, missing } = sampleElevation({ corners, nx: 200, ny: 100, z: 12, tiles });
  assert.ok(missing > 0 && missing < 200 * 100);
  assert.equal(noData.reduce((a, b) => a + b, 0), missing);
  assert.equal(noData[0], 0); assert.ok(Math.abs(Z[0] - 250) < 1e-9);
  assert.equal(noData[199], 1);
});

test('tiles across the 180th meridian wrap round', () => {
  const { corners } = gridAround(180, 0, 20, 20, 500);
  const xs = new Set(tilesFor(corners, 20, 20, 8).map((t) => t.x));
  assert.deepEqual([...xs].sort((a, b) => a - b), [0, 255]);
});

test('sampling and tile lists refuse bad input', () => {
  const { corners } = gridAround(-8, 40, 10, 10, 100);
  const list = tilesFor(corners, 10, 10, 11);
  const good = { corners, nx: 10, ny: 10, z: 11 };
  assert.throws(() => sampleElevation({ ...good, tiles: new Map() }), /missing or the wrong size/);
  assert.throws(() => sampleElevation({ ...good, tiles: new Map(list.map((t) => [t.key, new Float32Array(4)])) }), /wrong size/);
  assert.throws(() => sampleElevation({ ...good, tiles: {} }), /Map/);
  assert.throws(() => sampleElevation({ ...good, tiles: madeUpTiles(list, () => NaN) }), /out of range/);
  assert.throws(() => tilesFor(corners, 0, 10, 11), /grid size/);
  assert.throws(() => tilesFor(corners, 10, 10, 13), /zoom/);
  assert.throws(() => tilesFor([[0, 0]], 10, 10, 11), /corners/);
  assert.throws(() => tilesFor(gridAround(-8, 40, 1000, 1000, 1000).corners, 1000, 1000, 12), /more than 64/);
});
