// Delaunay triangulation of points on a plane (Bowyer-Watson). Pure: points in metres in, index triples out.
// Used by alpha-shape.js. The cost grows with the square of the number of points, so the number is limited.
export const MAX_POINTS = 8000;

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
  const M = V.length;
  for (let p = 0; p < n; p++) {
    const [px, py] = V[p];
    const keep = [], edges = new Map();
    for (const t of tris) {
      if ((px - t.x) ** 2 + (py - t.y) ** 2 < t.r2 * (1 - REL_TOL)) {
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
  return tris.filter((t) => t.a < n && t.b < n && t.c < n).map((t) => [index[t.a], index[t.b], index[t.c]]);
}
