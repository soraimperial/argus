// Argus spread engine (browser and Node). Same model as tools/calibration/engine.py:
// minimum travel time over a grid, Rothermel-style head rate, Anderson ellipse, slope factor.
// Pure functions, no DOM, so it runs the same in a Web Worker, on the page and in tests.
// SIMULATION != REALITY. Parameters come from calibration.json when it exists.

export const DEFAULTS = Object.freeze({
  kr: 1.44, bw: 0.275, pw: 1.0, km: 0.5, ew: 1.0, slope_c: 2.2, lwmax: 8.0,
});

// 16 neighbours: the 5x5 ring without the corners, as in the Python engine.
const OFFX = [], OFFY = [];
for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
  if ((dx === 0 && dy === 0) || (Math.abs(dx) === 2 && Math.abs(dy) === 2)) continue;
  OFFX.push(dx); OFFY.push(dy);
}
const NOFF = OFFX.length;
const BEAR = OFFX.map((dx, k) => ((Math.atan2(dx, -OFFY[k]) * 180 / Math.PI) + 360) % 360);

export function lengthToWidth(uKmh) {
  const u = 0.4 * uKmh * 0.621; // midflame wind in mph
  return 0.936 * Math.exp(0.2566 * u) + 0.461 * Math.exp(-0.1548 * u) - 0.397;
}

// Hourly table, 3 numbers per hour: direction the fire spreads towards (deg), head rate (m/min), eccentricity.
export function makeTable(speed, wdir, rh, params) {
  const p = { ...DEFAULTS, ...params };
  const n = speed.length, tab = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.max(speed[i], 0);
    const moist = Math.min(Math.max(Math.exp(-p.km * (rh[i] - 40) / 40), 0.15), 2.0);
    const head = p.kr * moist * (1 + p.bw * Math.pow(u, p.pw));
    const L = Math.min(Math.max(lengthToWidth(p.ew * u), 1.0001), p.lwmax);
    tab[3 * i] = (((wdir[i] + 180) % 360) + 360) % 360;
    tab[3 * i + 1] = head;
    tab[3 * i + 2] = Math.sqrt(1 - 1 / (L * L));
  }
  return tab;
}

// Binary min-heap on (key, value) with typed arrays; stale entries are skipped by the caller.
class Heap {
  constructor(cap = 1 << 14) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; }
  push(key, val) {
    if (this.n === this.k.length) {
      const k = new Float64Array(this.n * 2); k.set(this.k); this.k = k;
      const v = new Int32Array(this.n * 2); v.set(this.v); this.v = v;
    }
    let i = this.n++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.k[p] <= key) break;
      this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p;
    }
    this.k[i] = key; this.v[i] = val;
  }
  pop() { // returns value; key left in this.topKey
    const topV = this.v[0]; this.topKey = this.k[0];
    const key = this.k[--this.n], val = this.v[this.n];
    let i = 0; const n = this.n;
    while (true) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && this.k[c + 1] < this.k[c]) c++;
      if (this.k[c] >= key) break;
      this.k[i] = this.k[c]; this.v[i] = this.v[c]; i = c;
    }
    if (n > 0) { this.k[i] = key; this.v[i] = val; }
    return topV;
  }
}

/**
 * Minutes until each cell burns (1e9 = never).
 * Z, fuel: Float64Array(nx*ny), row-major, row 0 at the top. fuel 0 = cannot burn.
 * src: array of [x, y]. tab from makeTable. cs: cell size in metres. tmax in minutes.
 */
export function arrivalTimes({ Z, fuel, nx, ny, src, tab, cs, tmax = 4320, slope_c = DEFAULTS.slope_c }) {
  const T = new Float64Array(nx * ny).fill(1e9);
  const dist = new Float64Array(NOFF);
  for (let k = 0; k < NOFF; k++) dist[k] = cs * Math.hypot(OFFX[k], OFFY[k]);
  const nh = tab.length / 3;
  const heap = new Heap();
  for (const [sx, sy] of src) { T[sy * nx + sx] = 0; heap.push(0, sy * nx + sx); }
  while (heap.n > 0) {
    const idx = heap.pop(), t = heap.topKey;
    const y = (idx / nx) | 0, x = idx - y * nx;
    if (t > T[idx] + 1e-9) continue;
    let w = Math.floor(t / 60); if (w > nh - 1) w = nh - 1;
    const tow = tab[3 * w], head = tab[3 * w + 1], e = tab[3 * w + 2];
    const z0 = Z[idx];
    for (let k = 0; k < NOFF; k++) {
      const x2 = x + OFFX[k], y2 = y + OFFY[k];
      if (x2 < 0 || y2 < 0 || x2 >= nx || y2 >= ny) continue;
      const i2 = y2 * nx + x2, fz = fuel[i2];
      if (fz <= 0) continue;
      const phi = (BEAR[k] - tow) * Math.PI / 180;
      let r = head * (1 - e) / (1 - e * Math.cos(phi));
      const s = (Z[i2] - z0) / dist[k];
      r = r * fz * Math.exp(Math.min(Math.max(slope_c * s, -1.2), 1.5));
      if (r < 0.05) continue;
      const tt = t + dist[k] / r;
      if (tt < T[i2] && tt <= tmax) { T[i2] = tt; heap.push(tt, i2); }
    }
  }
  return T;
}

/** The n cells that burn first: compare shapes without knowing how long the fire lasted. */
export function areaMatched(T, nCells) {
  const list = [];
  for (let i = 0; i < T.length; i++) if (T[i] < 1e8) list.push(T[i]);
  if (!list.length) return { mask: new Uint8Array(T.length), minutes: 0 };
  const reached = Float64Array.from(list).sort(); // typed arrays sort numerically
  const thr = reached[Math.min(nCells, reached.length) - 1];
  const mask = new Uint8Array(T.length);
  for (let i = 0; i < T.length; i++) if (T[i] <= thr) mask[i] = 1;
  return { mask, minutes: thr };
}

export function burntAt(T, minutes) {
  const m = new Uint8Array(T.length);
  for (let i = 0; i < T.length; i++) if (T[i] <= minutes) m[i] = 1;
  return m;
}

/** Simple ensemble: perturb wind speed, direction and base rate, return burnt area (ha) at each hour. */
export function ensemble({ Z, fuel, nx, ny, src, speed, wdir, rh, cs, params, hours = 6, runs = 40, seed = 1, spread = { speed: 0.25, dir: 15, kr: 0.15 } }) {
  const rand = mulberry32(seed), gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
  const p0 = { ...DEFAULTS, ...params }, out = [];
  for (let r = 0; r < runs; r++) {
    const f = Math.exp(gauss() * spread.speed), d = gauss() * spread.dir;
    const p = { ...p0, kr: p0.kr * Math.exp(gauss() * spread.kr) };
    const tab = makeTable(speed.map(s => s * f), wdir.map(w => w + d), rh, p);
    const T = arrivalTimes({ Z, fuel, nx, ny, src, tab, cs, tmax: hours * 60, slope_c: p.slope_c });
    const byHour = new Float64Array(hours);
    for (let i = 0; i < T.length; i++) if (T[i] < 1e8) for (let h = Math.max(0, Math.ceil(T[i] / 60) - 1); h < hours; h++) byHour[h] += 1;
    out.push(byHour.map(c => c * cs * cs / 1e4));
  }
  return out;
}

function mulberry32(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
