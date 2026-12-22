import { test } from 'node:test';
import assert from 'node:assert/strict';
import { delaunay, MAX_POINTS } from '../site/js/delaunay.js';

// A small repeatable random generator (no outside source of numbers).
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

function hullSize(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => { const h = []; for (const q of list) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  return half(p).length + half([...p].reverse()).length;
}

function circum(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const ux = ((a[0] ** 2 + a[1] ** 2) * (b[1] - c[1]) + (b[0] ** 2 + b[1] ** 2) * (c[1] - a[1]) + (c[0] ** 2 + c[1] ** 2) * (a[1] - b[1])) / d;
  const uy = ((a[0] ** 2 + a[1] ** 2) * (c[0] - b[0]) + (b[0] ** 2 + b[1] ** 2) * (a[0] - c[0]) + (c[0] ** 2 + c[1] ** 2) * (b[0] - a[0])) / d;
  return { x: ux, y: uy, r: Math.hypot(a[0] - ux, a[1] - uy) };
}

test('random points: every circle through a triangle is empty, and the triangle count follows Euler (2n - 2 - hull points)', () => {
  const r = rng(7);
  const pts = Array.from({ length: 80 }, () => [r() * 5000, r() * 3000]);
  const t = delaunay(pts);
  assert.equal(t.length, 2 * pts.length - 2 - hullSize(pts));
  for (const [i, j, k] of t) {
    const c = circum(pts[i], pts[j], pts[k]);
    pts.forEach((p, m) => {
      if (m === i || m === j || m === k) return;
      assert.ok(Math.hypot(p[0] - c.x, p[1] - c.y) >= c.r * (1 - 1e-9), `point ${m} is inside the circle of triangle ${i},${j},${k}`);
    });
  }
});

test('a square lattice of 5 x 5 points gives 32 triangles, although four points of each square share a circle', () => {
  const pts = [];
  for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) pts.push([x * 375, y * 375]);
  assert.equal(delaunay(pts).length, 32);
});

test('points at the same place are used once; fewer than 3 different points, or all on a line, give no triangle', () => {
  assert.deepEqual(delaunay([]), []);
  assert.deepEqual(delaunay([[0, 0], [1, 1]]), []);
  assert.deepEqual(delaunay([[0, 0], [0, 0], [0, 0], [5, 5]]), []);
  assert.deepEqual(delaunay([[0, 0], [1, 1], [2, 2], [3, 3]]), []);
  const t = delaunay([[0, 0], [0, 0], [10, 0], [0, 10]]);
  assert.equal(t.length, 1);
  assert.ok(!t[0].includes(1), 'the second copy of a point is not used');
});

test('bad input is refused', () => {
  assert.throws(() => delaunay(null), TypeError);
  assert.throws(() => delaunay([[0, 0], [1]]), TypeError);
  assert.throws(() => delaunay([[0, 0], [1, NaN], [2, 3]]), TypeError);
  assert.throws(() => delaunay([[0, 0], ['1', 2], [2, 3]]), TypeError);
  assert.throws(() => delaunay(new Array(MAX_POINTS + 1).fill([0, 0])), RangeError);
});
