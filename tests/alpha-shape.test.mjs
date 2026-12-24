import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alphaRegion, ringArea, ALPHA_M, PIXEL_HALF_M, MAX_CELLS } from '../site/js/alpha-shape.js';

const near = (actual, expected, share, what) => assert.ok(Math.abs(actual - expected) <= expected * share, `${what}: ${actual} is not within ${share * 100} % of ${expected}`);
const DISC = Math.PI * PIXEL_HALF_M ** 2; // one pixel: a circle of 187.5 m

test('the numbers of the paper', () => {
  assert.equal(ALPHA_M, 1000);
  assert.equal(PIXEL_HALF_M, 187.5);
});

test('1 pixel: a circle of 187.5 m; 2 pixels far apart: two circles', () => {
  const one = alphaRegion([[100, 200]]);
  assert.equal(one.polygons.length, 1);
  near(one.areaM2, DISC, 0.04, 'area of one pixel');
  near(one.perimeterM, 2 * Math.PI * PIXEL_HALF_M, 0.12, 'perimeter of one pixel (the outline follows grid cells: up to about 10 % long on a small circle)');
  assert.ok(ringArea(one.polygons[0][0]) > 0, 'outer rings run counter-clockwise');
  const two = alphaRegion([[0, 0], [3000, 0]]);
  assert.equal(two.polygons.length, 2);
  near(two.areaM2, 2 * DISC, 0.04, 'area of two pixels');
});

test('3 pixels: their triangle widened by 187.5 m, whatever the size of the triangle', () => {
  const tri = [[0, 0], [375, 0], [0, 375]];
  const widened = (area, perimeter) => area + perimeter * PIXEL_HALF_M + DISC;
  near(alphaRegion(tri).areaM2, widened(375 * 375 / 2, 375 * (2 + Math.SQRT2)), 0.03, 'small triangle');
  const big = [[0, 0], [6000, 0], [0, 6000]]; // far larger than alpha: the paper still uses the convex hull for 3 pixels
  near(alphaRegion(big).areaM2, widened(6000 * 6000 / 2, 6000 * (2 + Math.SQRT2)), 0.03, 'large triangle');
});

test('4 pixels in a square of 375 m: the square widened by 187.5 m', () => {
  const r = alphaRegion([[0, 0], [375, 0], [0, 375], [375, 375]]);
  near(r.areaM2, 375 * 375 + 4 * 375 * PIXEL_HALF_M + DISC, 0.03, 'area');
  assert.equal(r.polygons.length, 1);
  assert.equal(r.polygons[0].length, 1, 'no hole');
});

test('pixels farther apart than alpha are not joined into one filled shape: a ring of pixels 3 km across keeps its hole', () => {
  const ring = Array.from({ length: 24 }, (_, i) => [3000 * Math.cos((i / 24) * 2 * Math.PI), 3000 * Math.sin((i / 24) * 2 * Math.PI)]);
  const r = alphaRegion(ring);
  assert.equal(r.polygons.length, 1);
  assert.equal(r.polygons[0].length, 2, 'one outer ring and one hole');
  assert.ok(ringArea(r.polygons[0][1]) < 0, 'holes run clockwise');
  assert.ok(r.areaM2 < Math.PI * 3000 ** 2 / 3, 'far less than the filled disc');
});

test('a dense blob is filled: pixels 375 m apart over 3 x 3 km give about the area of the block widened by 187.5 m', () => {
  const pts = [];
  for (let y = 0; y <= 8; y++) for (let x = 0; x <= 8; x++) pts.push([x * 375, y * 375]);
  const r = alphaRegion(pts);
  near(r.areaM2, 3000 * 3000 + 4 * 3000 * PIXEL_HALF_M + DISC, 0.03, 'area');
  assert.equal(r.polygons[0].length, 1, 'no hole');
});

test('pixels on one line are joined while they are close', () => {
  const r = alphaRegion([[0, 0], [375, 0], [750, 0], [1125, 0]]);
  assert.equal(r.polygons.length, 1);
  near(r.areaM2, 1125 * 2 * PIXEL_HALF_M + DISC, 0.04, 'a strip');
});

test('bad input is refused', () => {
  assert.throws(() => alphaRegion([]), TypeError);
  assert.throws(() => alphaRegion(null), TypeError);
  assert.throws(() => alphaRegion([[0, 0], [NaN, 1]]), TypeError);
  assert.throws(() => alphaRegion([[0, 0]], { alpha: 0 }), RangeError);
  assert.throws(() => alphaRegion([[0, 0]], { cell: -1 }), RangeError);
  assert.throws(() => alphaRegion([[0, 0], [400000, 400000]]), RangeError, 'a fire larger than the grid');
  assert.ok(MAX_CELLS > 1e6);
});
