// The outline of a group of fire pixels, after Chen et al. (2022), Scientific Data 9:249, doi 10.1038/s41597-022-01343-0:
// an alpha shape of the pixel centres (alpha = 1 km, a disc radius), widened by half a VIIRS pixel (187.5 m); with 3 pixels
// the triangle of the three, with 1 or 2 pixels a circle of 187.5 m round each (paper, Methods: "Calculating and recording fire attributes").
//
// How it is computed here (choices of this file, not of the paper): the alpha shape is the set of Delaunay triangles whose
// circumscribed circle has a radius of at most alpha, plus the Delaunay edges up to 2 alpha long and the points themselves;
// a 37.5 m grid cell belongs to the outline when its centre is within 187.5 m of that shape, and the outline is traced from the
// grid and simplified to 28 m. The area is the number of cells times the cell area (it does not depend on the simplification);
// the perimeter length follows the grid cells and is up to about 10 % long on a small shape; the outline is exact to about one cell, far inside the +-500 m the paper gives for the product.
import { delaunay } from './delaunay.js';

export const ALPHA_M = 1000;
export const PIXEL_HALF_M = 187.5;
export const CELL_M = 37.5; // grid cell of the outline
export const MAX_CELLS = 9_000_000; // a fire this large (about 100 km across) is refused

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function circumradius(a, b, c) {
  const area2 = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  if (area2 < 1e-9) return Infinity;
  return (dist(a, b) * dist(b, c) * dist(c, a)) / (2 * area2);
}

/** Signed area of a closed ring (first point repeated at the end): positive when counter-clockwise. */
export function ringArea(ring) {
  let s = 0;
  for (let i = 0; i + 1 < ring.length; i++) s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return s / 2;
}

export function ringLength(ring) {
  let s = 0;
  for (let i = 0; i + 1 < ring.length; i++) s += dist(ring[i], ring[i + 1]);
  return s;
}

export function pointInRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** polygon = [outer, hole, ...] */
export function pointInPolygon(polygon, x, y) {
  return pointInRing(polygon[0], x, y) && !polygon.slice(1).some((h) => pointInRing(h, x, y));
}

// Ramer-Douglas-Peucker on an open chain of points, kept points returned in order (both ends kept).
function simplifyChain(P, tol) {
  const keep = new Uint8Array(P.length);
  keep[0] = 1; keep[P.length - 1] = 1;
  const stack = [[0, P.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let far = -1, farD = tol;
    const [ax, ay] = P[s], dx = P[e][0] - ax, dy = P[e][1] - ay, len = Math.hypot(dx, dy);
    for (let i = s + 1; i < e; i++) {
      const d = len === 0 ? Math.hypot(P[i][0] - ax, P[i][1] - ay) : Math.abs(dx * (P[i][1] - ay) - dy * (P[i][0] - ax)) / len;
      if (d > farD) { farD = d; far = i; }
    }
    if (far >= 0) { keep[far] = 1; stack.push([s, far], [far, e]); }
  }
  return P.filter((_, i) => keep[i]);
}

function simplifyRing(open, tol) {
  if (open.length < 4) return open;
  let far = 1, farD = -1;
  for (let i = 1; i < open.length; i++) {
    const d = dist(open[0], open[i]);
    if (d > farD) { farD = d; far = i; }
  }
  const a = simplifyChain(open.slice(0, far + 1), tol);
  const b = simplifyChain([...open.slice(far), open[0]], tol);
  return [...a, ...b.slice(1, -1)];
}

// Traces the outlines of the cells set to 1. Cells touching only at a corner are kept apart. Rings come out counter-clockwise
// round filled land and clockwise round holes. Returns lattice rings: arrays of [i, j] (not closed).
function traceRings(grid, nx, ny) {
  const W = nx + 1;
  const out = new Map();
  const add = (a, b) => { const l = out.get(a); if (l) l.push(b); else out.set(a, [b]); };
  const inside = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && grid[j * nx + i] === 1;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (grid[j * nx + i] !== 1) continue;
      const v00 = j * W + i, v10 = j * W + i + 1, v11 = (j + 1) * W + i + 1, v01 = (j + 1) * W + i;
      if (!inside(i, j - 1)) add(v00, v10);
      if (!inside(i + 1, j)) add(v10, v11);
      if (!inside(i, j + 1)) add(v11, v01);
      if (!inside(i - 1, j)) add(v01, v00);
    }
  }
  const xy = (k) => [k % W, Math.floor(k / W)];
  const rings = [];
  for (const [start, ends] of out) {
    while (ends.length) {
      const ring = [xy(start)];
      let prev = start, cur = ends.pop();
      while (cur !== start) {
        ring.push(xy(cur));
        const options = out.get(cur);
        let pick = options.length - 1;
        if (options.length > 1) { // a corner shared by two outlines: turn left, which keeps diagonal cells apart
          const [px, py] = xy(prev), [cx, cy] = xy(cur);
          let best = -Infinity;
          options.forEach((o, idx) => {
            const [ox, oy] = xy(o);
            const cross = (cx - px) * (oy - cy) - (cy - py) * (ox - cx);
            if (cross > best) { best = cross; pick = idx; }
          });
        }
        const next = options.splice(pick, 1)[0];
        prev = cur; cur = next;
      }
      rings.push(ring);
    }
  }
  return rings;
}

/**
 * The outline of a group of fire pixels. points: [[x, y], ...] in metres (one pixel centre each, at least 1).
 * Returns { polygons: [[outer, hole, ...], ...] (closed rings of [x, y] in metres, outer rings counter-clockwise), areaM2, perimeterM }.
 * Throws RangeError when the group is too large for the grid and TypeError on bad input.
 */
export function alphaRegion(points, { alpha = ALPHA_M, buffer = PIXEL_HALF_M, cell = CELL_M } = {}) {
  if (!Array.isArray(points) || points.length < 1) throw new TypeError('need at least one point');
  for (const p of points) if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new TypeError('each point must be [x, y] numbers');
  for (const v of [alpha, buffer, cell]) if (!(Number.isFinite(v) && v > 0)) throw new RangeError('alpha, buffer and cell must be positive numbers');
  const n = points.length;
  const tris = [], segs = [];
  if (n === 3) {
    tris.push([0, 1, 2]);
    segs.push([0, 1], [1, 2], [2, 0]);
  } else if (n >= 4) {
    const t = delaunay(points);
    const seen = new Set();
    for (const [a, b, c] of t) {
      if (circumradius(points[a], points[b], points[c]) <= alpha) tris.push([a, b, c]);
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        const k = u < v ? u * n + v : v * n + u;
        if (seen.has(k)) continue;
        seen.add(k);
        if (dist(points[u], points[v]) <= 2 * alpha) segs.push([u, v]);
      }
    }
    if (!t.length) { // all on one line: join neighbours along it
      const order = points.map((_, i) => i).sort((i, j) => points[i][0] - points[j][0] || points[i][1] - points[j][1]);
      for (let k = 0; k + 1 < order.length; k++) if (dist(points[order[k]], points[order[k + 1]]) <= 2 * alpha) segs.push([order[k], order[k + 1]]);
    }
  }
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const [x, y] of points) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
  const ox = Math.floor((minx - buffer) / cell) - 2, oy = Math.floor((miny - buffer) / cell) - 2;
  const nx = Math.ceil((maxx + buffer) / cell) + 3 - ox, ny = Math.ceil((maxy + buffer) / cell) + 3 - oy;
  if (nx * ny > MAX_CELLS) throw new RangeError('the fire is too large for the outline grid');
  // A cell belongs to the outline when its centre is within `buffer` of the alpha shape (triangles, edges, points):
  // an exact distance test, so the outline is not made larger or smaller by the grid.
  const grid = new Uint8Array(nx * ny);
  const pointSegment = (x, y, A, B) => {
    const dx = B[0] - A[0], dy = B[1] - A[1], l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - A[0]) * dx + (y - A[1]) * dy) / l2));
    return Math.hypot(x - A[0] - t * dx, y - A[1] - t * dy);
  };
  const side = (P, Q, x, y) => (Q[0] - P[0]) * (y - P[1]) - (Q[1] - P[1]) * (x - P[0]);
  const cover = (xs, ys, near) => {
    const i0 = Math.max(0, Math.floor((Math.min(...xs) - buffer) / cell) - ox), i1 = Math.min(nx - 1, Math.floor((Math.max(...xs) + buffer) / cell) - ox);
    const j0 = Math.max(0, Math.floor((Math.min(...ys) - buffer) / cell) - oy), j1 = Math.min(ny - 1, Math.floor((Math.max(...ys) + buffer) / cell) - oy);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (grid[j * nx + i] !== 1 && near((ox + i + 0.5) * cell, (oy + j + 0.5) * cell) <= buffer) grid[j * nx + i] = 1;
      }
    }
  };
  for (const P of points) cover([P[0]], [P[1]], (x, y) => Math.hypot(x - P[0], y - P[1]));
  for (const [u, v] of segs) {
    const A = points[u], B = points[v];
    cover([A[0], B[0]], [A[1], B[1]], (x, y) => pointSegment(x, y, A, B));
  }
  for (const [a, b, c] of tris) {
    const A = points[a], B = points[b], C = points[c];
    cover([A[0], B[0], C[0]], [A[1], B[1], C[1]], (x, y) => {
      const s1 = side(A, B, x, y), s2 = side(B, C, x, y), s3 = side(C, A, x, y);
      if ((s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0)) return 0;
      return Math.min(pointSegment(x, y, A, B), pointSegment(x, y, B, C), pointSegment(x, y, C, A));
    });
  }
  const rings = traceRings(grid, nx, ny).map((lattice) => {
    const open = lattice.map(([i, j]) => [(ox + i) * cell, (oy + j) * cell]);
    const thin = open.filter((p, k) => { // drop points on a straight run
      const a = open[(k + open.length - 1) % open.length], b = open[(k + 1) % open.length];
      return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
    });
    const s = simplifyRing(thin, cell * 0.75);
    return s.length >= 3 ? [...s, s[0]] : null;
  }).filter(Boolean);
  const outers = rings.filter((g) => ringArea(g) > 0).map((g) => ({ ring: g, area: ringArea(g), holes: [] }));
  for (const h of rings.filter((g) => ringArea(g) < 0)) {
    const owner = outers.filter((o) => pointInRing(o.ring, h[0][0], h[0][1])).sort((a, b) => a.area - b.area)[0];
    if (owner) owner.holes.push(h);
  }
  const polygons = outers.map((o) => [o.ring, ...o.holes]);
  let cells = 0;
  for (let k = 0; k < grid.length; k++) cells += grid[k];
  const areaM2 = cells * cell * cell;
  let perimeterM = 0;
  for (const o of outers) perimeterM += ringLength(o.ring) + o.holes.reduce((t, h) => t + ringLength(h), 0);
  return { polygons, areaM2, perimeterM };
}
