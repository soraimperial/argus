// Wind over terrain by mass conservation: the smallest change of a first wind field so that no air appears or vanishes.
// Method: Forthofer et al. 2014, IJWF 23:969-981, doi:10.1071/WF12089 (eq. 1-6), neutral air, a1 = a2 = 1.
//   Minimise  integral |u - u0|^2  with  div u = 0  gives  u = u0 + grad f,  laplacian f = -div u0   (f = L/2 of the paper).
//   Open sides and top: f = 0. Ground: no air through it, (u0 + grad f).n = 0.
//   Weak form, trilinear hexahedra: integral grad p . grad f = - integral grad p . u0   for every node function p.
//   The ground condition is then natural.
// Axes: x east, y NORTH (row 0 = south, the opposite of the Argus grids), z up. Heights: Z[j * nx + i] at the grid points, metres.
// Not used by the page. Checks and results: README.md.

/** Most points a calculation may have (about 200 bytes each). */
export const MAX_POINTS = 5e6;

const G = [0.5 - Math.sqrt(3) / 6, 0.5 + Math.sqrt(3) / 6];
const QP = []; // 8 Gauss points: node functions and their derivatives. Corner c: x = c & 1, y = c >> 1 & 1, z = c >> 2 & 1
for (const r of G) for (const s of G) for (const t of G) QP.push(point(r, s, t));
const MID = point(0.5, 0.5, 0.5);
function point(r, s, t) {
  const N = [], a = [], b = [], c = [];
  for (let q = 0; q < 8; q++) {
    const i = q & 1, j = q >> 1 & 1, k = q >> 2, X = i ? r : 1 - r, Y = j ? s : 1 - s, Zz = k ? t : 1 - t;
    N.push(X * Y * Zz); a.push((i ? 1 : -1) * Y * Zz); b.push((j ? 1 : -1) * X * Zz); c.push((k ? 1 : -1) * X * Y);
  }
  return { N, a, b, c };
}

/** Speed of the first field at h metres above the ground, for 1 m/s at 10 m. */
export const logProfile = (z0, ref = 10) => (h) => (h > z0 ? Math.log(h / z0) / Math.log(ref / z0) : 0);

/**
 * Speed at a height above the GROUND over brush, for 1 m/s at 10 m above the bushes. The values are those of WindNinja's "brush"
 * (github.com/firelab/windninja): roughness 0.43 m, height 2.3 m, displacement 1.8 m, constant above the neutral boundary
 * layer 0.2 u* / f. speed: wind in m/s and lat: latitude in degrees, both only for the depth of that layer.
 */
export function brushProfile({ speed = 5, lat }) {
  if (!(speed > 0) || !(Math.abs(lat) >= 1 && Math.abs(lat) <= 90)) throw new RangeError('speed must be above 0 and latitude between 1 and 90 degrees');
  const z0 = 0.43, h = 2.3, d = 1.8, base = Math.log((10 + h - d) / z0), deep = 0.2 * (speed * 0.4 / base) / (1.4544e-4 * Math.sin(Math.abs(lat) * Math.PI / 180));
  return (z) => (z <= 0 ? 0 : z < d + 7 * z0 ? Math.log(7) / base * z / (7 * z0 + d) : Math.log(Math.min(z - d, deep) / z0) / base);
}

/** Grid and equations. closedY: no air through the south and north sides (for tests in a vertical plane). */
export function prepare({ Z, nx, ny, cs, layers = 20, growth = 1.3, above = 2500, profile, closedY = false }) {
  if (![nx, ny, layers].every(Number.isInteger) || nx < 4 || ny < 4 || layers < 3) throw new RangeError('at least 4 x 4 points and 3 layers are needed');
  if (nx * ny * (layers + 1) > MAX_POINTS) throw new RangeError('the area is too large for this calculation');
  if (Z?.length !== nx * ny) throw new RangeError('the heights do not fit the grid');
  if (![cs, above].every((v) => Number.isFinite(v) && v > 0) || !(growth > 1 && growth < 3)) throw new RangeError('cell size, lid and growth of the layers must be positive, growth between 1 and 3');
  if (typeof profile !== 'function') throw new TypeError('a wind profile is needed');
  const nk = layers + 1, n = nx * ny * nk, S = new Float64Array(nk);
  let hi = -Infinity; for (const z of Z) { if (!Number.isFinite(z)) throw new RangeError('a height is missing'); if (z > hi) hi = z; }
  const top = hi + above, total = (growth ** layers - 1) / (growth - 1);
  for (let k = 1; k < nk; k++) S[k] = S[k - 1] + growth ** (k - 1) / total;
  S[layers] = 1;
  const A = new Float32Array(27 * n), bx = new Float64Array(n), by = new Float64Array(n);
  const at = (i, j, k) => (j * nx + i) * nk + k;
  const zc = new Float64Array(8), gx = new Float64Array(8), gy = new Float64Array(8), gz = new Float64Array(8), node = new Int32Array(8), zg = new Float64Array(4);
  const off = new Int32Array(64);
  for (let p = 0; p < 8; p++) for (let q = 0; q < 8; q++) {
    const d = (m) => (q >> m & 1) - (p >> m & 1);
    off[p * 8 + q] = ((d(1) + 1) * 3 + d(0) + 1) * 3 + d(2) + 1;
  }
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    for (let c = 0; c < 4; c++) zg[c] = Z[(j + (c >> 1)) * nx + i + (c & 1)];
    for (let k = 0; k < layers; k++) {
      for (let c = 0; c < 8; c++) {
        const kk = k + (c >> 2), g = zg[c & 3];
        zc[c] = g + S[kk] * (top - g); node[c] = at(i + (c & 1), j + (c >> 1 & 1), kk);
      }
      for (const Q of QP) {
        let zx = 0, zy = 0, zt = 0, z = 0, g = 0;
        for (let c = 0; c < 8; c++) { zx += Q.a[c] * zc[c]; zy += Q.b[c] * zc[c]; zt += Q.c[c] * zc[c]; z += Q.N[c] * zc[c]; g += Q.N[c] * zg[c & 3]; }
        const w = cs * cs * zt / 8, U = profile(z - g) * w;
        for (let c = 0; c < 8; c++) {
          gz[c] = Q.c[c] / zt; gx[c] = Q.a[c] / cs - zx / cs * gz[c]; gy[c] = Q.b[c] / cs - zy / cs * gz[c];
          bx[node[c]] -= gx[c] * U; by[node[c]] -= gy[c] * U;
        }
        for (let p = 0; p < 8; p++) {
          const r = 27 * node[p], X = gx[p] * w, Y = gy[p] * w, V = gz[p] * w;
          for (let q = 0; q < 8; q++) A[r + off[p * 8 + q]] += X * gx[q] + Y * gy[q] + V * gz[q];
        }
      }
    }
  }
  return { Z, nx, ny, nk, n, cs, S, top, A, bx, by, profile, j0: closedY ? 0 : 1, j1: closedY ? ny : ny - 1 };
}

/** Conjugate gradient. precondition 'column' solves each vertical column exactly (the grid is much finer upwards than sideways), 'jacobi' as in the paper. */
export function solve(g, b, { tol = 1e-3, max = 3000, precondition = 'column' } = {}) {
  const { nx, nk, n, A, j0, j1 } = g, m = nk - 1; // node m (top) is fixed at 0
  const f = new Float64Array(n), r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n);
  const D = new Float64Array(n), low = new Float64Array(n), jacobi = precondition === 'jacobi';
  const cols = []; for (let j = j0; j < j1; j++) for (let i = 1; i < nx - 1; i++) cols.push((j * nx + i) * nk);
  for (const c of cols) for (let k = 0; k < m; k++) {
    const a = c + k;
    if (jacobi || k === 0) D[a] = A[27 * a + 13];
    else { low[a] = A[27 * a + 12] / D[a - 1]; D[a] = A[27 * a + 13] - low[a] * A[27 * a + 12]; }
  }
  const pre = () => {
    let s = 0;
    for (const c of cols) {
      if (jacobi) for (let k = 0; k < m; k++) z[c + k] = r[c + k] / D[c + k];
      else {
        z[c] = r[c]; for (let k = 1; k < m; k++) z[c + k] = r[c + k] - low[c + k] * z[c + k - 1];
        z[c + m - 1] /= D[c + m - 1];
        for (let k = m - 2; k >= 0; k--) z[c + k] = z[c + k] / D[c + k] - low[c + k + 1] * z[c + k + 1];
      }
      for (let k = 0; k < m; k++) s += r[c + k] * z[c + k];
    }
    return s;
  };
  const N = [], C = []; for (let dj = -1; dj < 2; dj++) for (let di = -1; di < 2; di++) { N.push((dj * nx + di) * nk); C.push(((dj + 1) * 3 + di + 1) * 3); }
  const times = () => { // q = A p, returns p.q
    let s = 0;
    for (const c of cols) {
      for (let k = 0; k < m; k++) q[c + k] = 0;
      for (let h = 0; h < 9; h++) {
        const o = c + N[h]; if (o < 0 || o >= n) continue;
        const e = C[h];
        q[c] += A[27 * c + e + 1] * p[o] + A[27 * c + e + 2] * p[o + 1];
        for (let k = 1, a = 27 * (c + 1) + e; k < m; k++, a += 27) q[c + k] += A[a] * p[o + k - 1] + A[a + 1] * p[o + k] + A[a + 2] * p[o + k + 1];
      }
      for (let k = 0; k < m; k++) s += p[c + k] * q[c + k];
    }
    return s;
  };
  let bb = 0; for (const c of cols) for (let k = 0; k < m; k++) { r[c + k] = b[c + k]; bb += r[c + k] ** 2; }
  if (bb === 0) return { f, steps: 0, residual: 0 };
  let rz = pre(), rr = bb, steps = 0; p.set(z);
  while (steps < max && rr > tol * tol * bb) {
    const al = rz / times(); rr = 0; steps++;
    for (const c of cols) for (let a = c; a < c + m; a++) { f[a] += al * p[a]; r[a] -= al * q[a]; rr += r[a] * r[a]; }
    const was = rz; rz = pre(); const be = rz / was;
    for (const c of cols) for (let a = c; a < c + m; a++) p[a] = z[a] + be * p[a];
  }
  return { f, steps, residual: Math.sqrt(rr / bb) };
}

/** Wind (u east, v north, w up) at h metres above the ground at every grid point. ux, uy: first wind at the reference height. */
export function windAt(g, f, h, ux, uy) {
  const { Z, nx, ny, nk, cs, S, top, profile } = g, u = new Float32Array(nx * ny), v = new Float32Array(nx * ny), w = new Float32Array(nx * ny);
  const slope = (i, j, k) => { // gradient of f in the middle of a cell
    let zx = 0, zy = 0, zt = 0, fx = 0, fy = 0, ft = 0;
    for (let c = 0; c < 8; c++) {
      const col = (j + (c >> 1 & 1)) * nx + i + (c & 1), kk = k + (c >> 2), z = Z[col] + S[kk] * (top - Z[col]), F = f[col * nk + kk];
      zx += MID.a[c] * z; zy += MID.b[c] * z; zt += MID.c[c] * z; fx += MID.a[c] * F; fy += MID.b[c] * F; ft += MID.c[c] * F;
    }
    const d = ft / zt; return [(fx - zx * d) / cs, (fy - zy * d) / cs, d];
  };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, H = top - Z[c], s = [0, 0, 0];
    // mean of the four columns of cells around the point, between the middles of the layers
    let k = 0; while (k < nk - 3 && (S[k + 1] + S[k + 2]) / 2 * H < h) k++;
    const a = (S[k] + S[k + 1]) / 2 * H, b = (S[k + 1] + S[k + 2]) / 2 * H, t = Math.max(0, (h - a) / (b - a));
    let m = 0;
    for (let dj = -1; dj < 1; dj++) for (let di = -1; di < 1; di++) {
      const I = i + di, J = j + dj; if (I < 0 || J < 0 || I >= nx - 1 || J >= ny - 1) continue;
      const A0 = slope(I, J, k), A1 = slope(I, J, k + 1); m++;
      for (let q = 0; q < 3; q++) s[q] += A0[q] * (1 - t) + A1[q] * t;
    }
    const U = profile(h); u[c] = U * ux + s[0] / m; v[c] = U * uy + s[1] / m; w[c] = s[2] / m;
  }
  return { u, v, w };
}

/** Largest air gained or lost at any node (share of the air passing one cell side), and in the sum of all inner nodes. */
export function airBalance(g, b, f) {
  const { nx, nk, A, j0, j1, cs, S, top, Z, profile } = g; let worst = 0, sum = 0, abs = 0;
  for (let j = Math.max(1, j0); j < Math.min(j1, g.ny - 1); j++) for (let i = 1; i < nx - 1; i++) for (let k = 0; k < nk - 1; k++) {
    const c = (j * nx + i) * nk + k; let s = b[c];
    for (let dj = -1; dj < 2; dj++) for (let di = -1; di < 2; di++) for (let dk = -1; dk < 2; dk++) {
      if (k + dk < 0) continue; s -= A[27 * c + ((dj + 1) * 3 + di + 1) * 3 + dk + 1] * f[c + (dj * nx + di) * nk + dk];
    }
    const H = top - Z[j * nx + i], side = cs * (S[k + 1] - S[k]) * H * profile((S[k + 1] + S[k]) / 2 * H);
    worst = Math.max(worst, Math.abs(s) / side); sum += s; abs += Math.abs(b[c]);
  }
  return { worst, net: Math.abs(sum) / abs };
}

/**
 * The pattern of the ground: four numbers per point [a, b, c, d] with  u = a U + b V,  v = c U + d V  for any wind (U east, V north)
 * at the height h. With one roughness and neutral air the equations are linear, so two calculations serve every speed and direction.
 */
export function pattern(g, { h = 10, tol = 1e-2 } = {}) {
  const E = windAt(g, solve(g, g.bx, { tol }).f, h, 1, 0), N = windAt(g, solve(g, g.by, { tol }).f, h, 0, 1), P = new Float32Array(4 * E.u.length);
  for (let i = 0; i < E.u.length; i++) { P[4 * i] = E.u[i]; P[4 * i + 1] = N.u[i]; P[4 * i + 2] = E.v[i]; P[4 * i + 3] = N.v[i]; }
  return P;
}

/** Wind at point i for a forecast wind: speed in any unit, from = direction it blows FROM, degrees. */
export function windOf(P, i, speed, from) {
  const a = from * Math.PI / 180, U = -speed * Math.sin(a), V = -speed * Math.cos(a), u = P[4 * i] * U + P[4 * i + 1] * V, v = P[4 * i + 2] * U + P[4 * i + 3] * V;
  return { speed: Math.hypot(u, v), from: (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360 };
}
