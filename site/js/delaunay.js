// Delaunay triangulation of points on a plane (Bowyer-Watson). Pure: points in metres in, index triples out.
// Used by alpha-shape.js. The points are taken from west to east: a triangle whose circle lies wholly west of the next point can
// never change again and is set aside, so only the triangles near the advancing line are searched. The number of points is limited.
export const MAX_POINTS = 50000;

const SUPER = 1000; // the helper triangle is this many times larger than the points: far enough that hull triangles are kept
const REL_TOL = 1e-10; // a point exactly on a circle (four points of a square) is not inside it

function circle(V, a, b, c) {
  const [ax, ay] = V[a], [bx, by] = V[b], [cx, cy] = V[c];
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-12) return { x: 0, y: 0, r2: Infinity }; // three points on a line: always replaced
  const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
  const x = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const y = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  return { x, y, r2: (ax - x) ** 2 + (ay - y) ** 2 };
}

// Whether p is inside the circle through a, b, c, from coordinates relative to p: exact enough for the very large circles of the
// triangles that use a corner of the helper triangle, where the centre and radius above lose their last digits.
function inLargeCircle(V, a, b, c, px, py) {
  const ax = V[a][0] - px, ay = V[a][1] - py, bx = V[b][0] - px, by = V[b][1] - py, cx = V[c][0] - px, cy = V[c][1] - py;
  const turn = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (turn === 0) return true;
  const det = (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay);
  return turn > 0 ? det > 0 : det < 0;
}

/**
 * points: [[x, y], ...] in metres. Returns [[i, j, k], ...], indices into `points`. A point repeated at the same place is used once
 * (its first index); fewer than 3 different points, or all on one line, give no triangle. Throws on bad input.
 */
export function delaunay(points) {
  if (!Array.isArray(points)) throw new TypeError('points must be a list');
  if (points.length > MAX_POINTS) throw new RangeError(`at most ${MAX_POINTS} points`);
  for (const p of points) if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new TypeError('each point must be [x, y] numbers');
  const seen = new Set();
  const index = [];
  points.forEach((p, i) => {
    const k = `${p[0]},${p[1]}`;
    if (!seen.has(k)) { seen.add(k); index.push(i); }
  });
  if (index.length < 3) return [];
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const i of index) {
    const [x, y] = points[i];
    minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
  }
  const mx = (minx + maxx) / 2, my = (miny + maxy) / 2, size = Math.max(maxx - minx, maxy - miny) || 1;
  const V = index.map((i) => [points[i][0] - mx, points[i][1] - my]); // centred, so the numbers stay small
  const n = V.length;
  V.push([-SUPER * size, -size], [0, SUPER * size], [SUPER * size, -size]);
  const tri = (a, b, c) => ({ a, b, c, ...circle(V, a, b, c) });
  let tris = [tri(n, n + 1, n + 2)];
  const done = [];
  const maxR2 = (10 * size) ** 2; // the edge of a larger circle is not known exactly enough: such a triangle stays in the search and is tested by inLargeCircle
  const M = V.length;
  const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => V[i][0] - V[j][0] || V[i][1] - V[j][1]);
  for (const p of order) {
    const [px, py] = V[p];
    const keep = [], edges = new Map();
    for (const t of tris) {
      if (t.r2 < maxR2 && px - t.x > Math.sqrt(t.r2) * (1 + 1e-6)) { done.push(t); continue; }
      if (t.r2 < maxR2 ? (px - t.x) ** 2 + (py - t.y) ** 2 < t.r2 * (1 - REL_TOL) : inLargeCircle(V, t.a, t.b, t.c, px, py)) {
        for (const [u, v] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
          const k = u < v ? u * M + v : v * M + u;
          const e = edges.get(k);
          if (e) e.count += 1; else edges.set(k, { u, v, count: 1 });
        }
      } else keep.push(t);
    }
    for (const e of edges.values()) if (e.count === 1) keep.push(tri(e.u, e.v, p));
    tris = keep;
  }
  for (const t of tris) done.push(t);
  return done.filter((t) => t.a < n && t.b < n && t.c < n).map((t) => [index[t.a], index[t.b], index[t.c]]);
}
