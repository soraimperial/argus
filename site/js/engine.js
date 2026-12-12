// Argus spread engine (browser and Node). Same model as tools/calibration/engine.py:
// minimum travel time over a grid, Rothermel-style head rate, Anderson ellipse, slope factor.
// Pure functions, no DOM: runs the same in a Web Worker, on the page and in tests.
// Every public function checks its input and throws EngineError with a code instead of
// returning nonsense. SIMULATION != REALITY.

import { checkParams } from './validate.js';
import { cellBehaviour } from './behaviour.js';
import { slopeAspect } from './terrain.js';

export const DEFAULTS = Object.freeze({
  kr: 1.44, bw: 0.275, pw: 1.0, km: 0.5, ew: 1.0, slope_c: 2.2, lwmax: 8.0,
});

// Hard limits. A page may pass smaller ones (a phone, for example), never larger.
export const LIMITS = Object.freeze({
  maxCells: 1_000_000, // grid cells
  maxMinutes: 72 * 60, // simulated time
  maxWeatherHours: 24 * 30,
  maxRuns: 200, // ensemble size
  maxIgnitions: 10_000,
});

export class EngineError extends Error {
  /** code: INVALID_INPUT | TOO_LARGE | TIMEOUT. detail: plain words for the user. */
  constructor(code, detail) {
    super(`${code}: ${detail}`);
    this.name = 'EngineError';
    this.code = code;
    this.detail = detail;
  }
}

const invalid = (msg) => { throw new EngineError('INVALID_INPUT', msg); };
const isInt = Number.isInteger;
const now = () => (globalThis.performance ? globalThis.performance.now() : Date.now());

function limitsFrom(custom) {
  if (custom === undefined) return LIMITS;
  if (custom === null || typeof custom !== 'object') invalid('limits must be an object');
  const out = { ...LIMITS };
  for (const [k, v] of Object.entries(custom)) {
    if (!(k in LIMITS)) invalid(`unknown limit "${k}"`);
    if (!isInt(v) || v < 1) invalid(`limit ${k} must be a positive whole number`);
    out[k] = Math.min(v, LIMITS[k]); // can only tighten
  }
  return out;
}

function mergeParams(params) {
  if (params === undefined || params === null) return { ...DEFAULTS };
  const problems = checkParams(params);
  if (problems.length) invalid(problems.join('; '));
  return { ...DEFAULTS, ...params };
}

function toNumbers(a, name, n, { min = -Infinity, max = Infinity } = {}) {
  if (!a || typeof a.length !== 'number') invalid(`${name} must be a list of numbers`);
  if (n !== undefined && a.length !== n) invalid(`${name} has ${a.length} values, expected ${n}`);
  const out = a instanceof Float64Array ? a : Float64Array.from(a);
  let bad = 0, first = -1;
  for (let i = 0; i < out.length; i++) {
    const v = out[i];
    if (!(v >= min && v <= max)) { bad++; if (first < 0) first = i; } // also catches NaN
  }
  if (bad) invalid(`${name} has ${bad} missing or out-of-range values (first at position ${first})`);
  return out;
}

// Neighbours: the 5x5 block without its centre and corners (20 steps), as in the Python engine.
const OFFX = [], OFFY = [];
for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
  if ((dx === 0 && dy === 0) || (Math.abs(dx) === 2 && Math.abs(dy) === 2)) continue;
  OFFX.push(dx); OFFY.push(dy);
}
const NOFF = OFFX.length;
const BEAR = OFFX.map((dx, k) => ((Math.atan2(dx, -OFFY[k]) * 180 / Math.PI) + 360) % 360);

// Cells a step passes over, so fire cannot jump ground that cannot burn.
// THRU: cells the straight line crosses (all must burn). SIDE: the two cells that meet at the
// corner a diagonal step passes through (the step is blocked only if both cannot burn).
const THRU = [], SIDE = [];
for (let k = 0; k < NOFF; k++) {
  const dx = OFFX[k], dy = OFFY[k], sx = Math.sign(dx), sy = Math.sign(dy);
  if (Math.abs(dx) === 2 && Math.abs(dy) === 1) THRU.push([[sx, 0], [sx, sy]]);
  else if (Math.abs(dx) === 1 && Math.abs(dy) === 2) THRU.push([[0, sy], [sx, sy]]);
  else if (Math.abs(dx) === 2) THRU.push([[sx, 0]]);
  else if (Math.abs(dy) === 2) THRU.push([[0, sy]]);
  else THRU.push([]);
  SIDE.push(Math.abs(dx) === 1 && Math.abs(dy) === 1 ? [[sx, 0], [0, sy]] : null);
}

function stepBlocked(fuel, nx, x, y, k) {
  for (const [ox, oy] of THRU[k]) if (fuel[(y + oy) * nx + x + ox] <= 0) return true;
  const sd = SIDE[k];
  return sd !== null && fuel[(y + sd[0][1]) * nx + x + sd[0][0]] <= 0 && fuel[(y + sd[1][1]) * nx + x + sd[1][0]] <= 0;
}

/** Finney (1998, eq. 13). uKmh: 10 m wind in km/h; 0.4 of it is taken as midflame wind, in m/s. */
export function lengthToWidth(uKmh) {
  const u = 0.4 * uKmh / 3.6;
  return 0.936 * Math.exp(0.2566 * u) + 0.461 * Math.exp(-0.1548 * u) - 0.397;
}

/**
 * Hourly table, 3 numbers per hour: direction the fire spreads towards (deg),
 * head rate (m/min), ellipse eccentricity. Wind speed in km/h, direction it comes FROM.
 */
export function makeTable(speed, wdir, rh, params, limits) {
  const lim = limitsFrom(limits);
  const p = mergeParams(params);
  if (!speed || !(speed.length >= 1)) invalid('weather needs at least one hour');
  if (speed.length > lim.maxWeatherHours) throw new EngineError('TOO_LARGE', `more than ${lim.maxWeatherHours} weather hours`);
  const n = speed.length;
  const S = toNumbers(speed, 'wind speed', n, { min: 0, max: 250 });
  const D = toNumbers(wdir, 'wind direction', n, { min: -3600, max: 3600 });
  const H = toNumbers(rh, 'relative humidity', n, { min: 0, max: 100 });
  const tab = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = S[i];
    const moist = Math.min(Math.max(Math.exp(-p.km * (H[i] - 40) / 40), 0.15), 2.0);
    const head = p.kr * moist * (1 + p.bw * Math.pow(u, p.pw));
    const L = Math.min(Math.max(lengthToWidth(p.ew * u), 1.0001), p.lwmax);
    tab[3 * i] = (((D[i] + 180) % 360) + 360) % 360;
    tab[3 * i + 1] = head;
    tab[3 * i + 2] = Math.sqrt(1 - 1 / (L * L));
  }
  return tab;
}

function checkTable(tab) {
  if (!tab || !(tab.length >= 3) || tab.length % 3 !== 0) invalid('weather table must have 3 numbers per hour');
  const t = toNumbers(tab, 'weather table');
  for (let i = 0; i < t.length; i += 3) {
    if (t[i + 1] < 0) invalid('head rate cannot be negative');
    if (t[i + 2] < 0 || t[i + 2] >= 1) invalid('ellipse eccentricity must be between 0 and 1');
  }
  return t;
}

/** Checks a grid once; returns typed copies safe to reuse across runs. */
function checkGrid({ Z, fuel, nx, ny, cs, src }, lim, fuelMax = 10) {
  if (!isInt(nx) || !isInt(ny) || nx < 1 || ny < 1) invalid('grid size nx and ny must be positive whole numbers');
  const cells = nx * ny;
  if (cells > lim.maxCells) throw new EngineError('TOO_LARGE', `${cells} cells, the limit is ${lim.maxCells}`);
  if (!(cs > 0 && cs <= 10000)) invalid('cell size must be between 0 and 10,000 m');
  const Zt = toNumbers(Z, 'terrain height', cells, { min: -500, max: 9000 });
  const Ft = toNumbers(fuel, 'fuel', cells, { min: 0, max: fuelMax });
  if (!Array.isArray(src) || src.length < 1) invalid('at least one ignition point is needed');
  if (src.length > lim.maxIgnitions) throw new EngineError('TOO_LARGE', `more than ${lim.maxIgnitions} ignition cells`);
  const S = new Int32Array(src.length);
  src.forEach((pt, i) => {
    if (!Array.isArray(pt) || pt.length !== 2 || !isInt(pt[0]) || !isInt(pt[1])) invalid(`ignition ${i + 1} must be [x, y] whole numbers`);
    const [x, y] = pt;
    if (x < 0 || y < 0 || x >= nx || y >= ny) invalid(`ignition ${i + 1} (${x}, ${y}) is outside the grid`);
    if (Ft[y * nx + x] <= 0) invalid(`ignition ${i + 1} (${x}, ${y}) is on ground that cannot burn`);
    S[i] = y * nx + x;
  });
  return { Z: Zt, fuel: Ft, nx, ny, cs, src: S };
}

function checkMinutes(tmax, lim) {
  if (!(tmax > 0)) invalid('duration must be more than 0 minutes');
  if (tmax > lim.maxMinutes) throw new EngineError('TOO_LARGE', `duration above ${lim.maxMinutes} minutes`);
  return tmax;
}

function deadlineFrom(budgetMs) {
  if (budgetMs === undefined) return undefined;
  if (!(budgetMs > 0)) invalid('budgetMs must be more than 0');
  return now() + budgetMs;
}

// Binary min-heap with typed arrays; stale entries are skipped by the caller.
class Heap {
  constructor(cap, maxCap) {
    this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; this.maxCap = maxCap; this.topKey = 0;
  }
  push(key, val) {
    if (this.n === this.k.length) {
      const size = Math.min(this.n * 2, this.maxCap);
      if (size <= this.n) throw new EngineError('TOO_LARGE', 'the simulation needed more memory than allowed');
      const k = new Float64Array(size); k.set(this.k); this.k = k;
      const v = new Int32Array(size); v.set(this.v); this.v = v;
    }
    let i = this.n++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.k[p] <= key) break;
      this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p;
    }
    this.k[i] = key; this.v[i] = val;
  }
  pop() {
    const topV = this.v[0]; this.topKey = this.k[0];
    const n = --this.n, key = this.k[n], val = this.v[n];
    let i = 0;
    for (;;) {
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

// The core loop. Inputs are already checked.
function run(g, tab, tmax, slopeC, deadline) {
  const { Z, fuel, nx, ny, cs, src } = g;
  const cells = nx * ny;
  const T = new Float64Array(cells).fill(1e9);
  const dist = new Float64Array(NOFF);
  for (let k = 0; k < NOFF; k++) dist[k] = cs * Math.hypot(OFFX[k], OFFY[k]);
  const nh = tab.length / 3;
  // A cell can be improved at most once per neighbour, so 17 entries per cell is a hard ceiling.
  const ceiling = 17 * cells + src.length;
  const heap = new Heap(Math.min(1 << 14, ceiling), ceiling);
  for (let i = 0; i < src.length; i++) { T[src[i]] = 0; heap.push(0, src[i]); }
  let pops = 0;
  while (heap.n > 0) {
    if ((++pops & 4095) === 0 && deadline !== undefined && now() > deadline) {
      throw new EngineError('TIMEOUT', 'time budget used up');
    }
    const idx = heap.pop(), t = heap.topKey;
    if (t > T[idx] + 1e-9) continue;
    const y = (idx / nx) | 0, x = idx - y * nx;
    let w = Math.floor(t / 60); if (w > nh - 1) w = nh - 1;
    const tow = tab[3 * w], head = tab[3 * w + 1], e = tab[3 * w + 2];
    const z0 = Z[idx];
    for (let k = 0; k < NOFF; k++) {
      const x2 = x + OFFX[k], y2 = y + OFFY[k];
      if (x2 < 0 || y2 < 0 || x2 >= nx || y2 >= ny) continue;
      const i2 = y2 * nx + x2, fz = fuel[i2];
      if (fz <= 0 || stepBlocked(fuel, nx, x, y, k)) continue;
      const phi = (BEAR[k] - tow) * Math.PI / 180;
      let r = head * (1 - e) / (1 - e * Math.cos(phi));
      const s = (Z[i2] - z0) / dist[k];
      r = r * fz * Math.exp(Math.min(Math.max(slopeC * s, -1.2), 1.5));
      if (!(r >= 0.05)) continue;
      const tt = t + dist[k] / r;
      if (tt < T[i2] && tt <= tmax) { T[i2] = tt; heap.push(tt, i2); }
    }
  }
  return T;
}

/**
 * Low level: minutes until each cell burns (1e9 = never), from a ready-made weather table.
 * Z, fuel: nx*ny values, row 0 at the top; fuel 0 = cannot burn. src: [[x, y], ...].
 * Options: limits (tighter only), budgetMs (stop with TIMEOUT after this many ms).
 */
export function arrivalTimes({ Z, fuel, nx, ny, src, tab, cs, tmax = 4320, slope_c = DEFAULTS.slope_c, limits, budgetMs }) {
  const lim = limitsFrom(limits);
  const g = checkGrid({ Z, fuel, nx, ny, cs, src }, lim);
  const t = checkTable(tab);
  if (!(slope_c >= 0 && slope_c <= 6)) invalid('slope_c must be between 0 and 6');
  return run(g, t, checkMinutes(tmax, lim), slope_c, deadlineFrom(budgetMs));
}

/** High level: one run from weather lists. minutes = how long to simulate. */
export function simulate({ Z, fuel, nx, ny, src, speed, wdir, rh, cs, params, minutes = 360, limits, budgetMs }) {
  const lim = limitsFrom(limits);
  const p = mergeParams(params);
  const g = checkGrid({ Z, fuel, nx, ny, cs, src }, lim);
  const tab = makeTable(speed, wdir, rh, p, limits);
  return run(g, tab, checkMinutes(minutes, lim), p.slope_c, deadlineFrom(budgetMs));
}

/** The n cells that burn first: compares shapes without knowing how long the fire lasted. */
export function areaMatched(T, nCells) {
  if (!T || typeof T.length !== 'number') invalid('arrival times missing');
  if (!isInt(nCells) || nCells < 0) invalid('number of cells must be a whole number of 0 or more');
  const list = [];
  for (let i = 0; i < T.length; i++) if (T[i] < 1e8) list.push(T[i]);
  const mask = new Uint8Array(T.length);
  if (!list.length || nCells === 0) return { mask, minutes: 0 };
  const reached = Float64Array.from(list).sort(); // typed arrays sort numerically
  const thr = reached[Math.min(nCells, reached.length) - 1];
  for (let i = 0; i < T.length; i++) if (T[i] <= thr) mask[i] = 1;
  return { mask, minutes: thr };
}

export function burntAt(T, minutes) {
  if (!T || typeof T.length !== 'number') invalid('arrival times missing');
  if (!(minutes >= 0)) invalid('minutes must be 0 or more');
  const m = new Uint8Array(T.length);
  for (let i = 0; i < T.length; i++) if (T[i] <= minutes) m[i] = 1;
  return m;
}

/**
 * Ensemble: perturb wind speed, wind direction and base rate, and run the engine many times.
 * Returns:
 *   areas:   one Float64Array per run, burnt area (ha) at the end of each hour (cumulative)
 *   prob:    Float32Array per cell, share of runs in which the cell burnt (0 to 1)
 *   central: arrival times (minutes) of one run with the unperturbed weather
 */
export function ensembleDetail({ Z, fuel, nx, ny, src, speed, wdir, rh, cs, params, hours = 6, runs = 40, seed = 1,
  spread = { speed: 0.25, dir: 15, kr: 0.15 }, limits, budgetMs }) {
  const lim = limitsFrom(limits);
  const p0 = mergeParams(params);
  if (!isInt(hours) || hours < 1) invalid('hours must be a whole number of 1 or more');
  checkMinutes(hours * 60, lim);
  if (!isInt(runs) || runs < 1) invalid('runs must be a whole number of 1 or more');
  if (runs > lim.maxRuns) throw new EngineError('TOO_LARGE', `more than ${lim.maxRuns} runs`);
  if (!isInt(seed)) invalid('seed must be a whole number');
  if (!spread || !['speed', 'dir', 'kr'].every((k) => spread[k] >= 0 && spread[k] <= 90)) {
    invalid('spread needs speed, dir and kr between 0 and 90');
  }
  const g = checkGrid({ Z, fuel, nx, ny, cs, src }, lim);
  const baseTab = makeTable(speed, wdir, rh, p0, limits); // also checks the weather
  const deadline = deadlineFrom(budgetMs);
  const minutes = hours * 60;
  const central = run(g, baseTab, minutes, p0.slope_c, deadline);
  const rand = mulberry32(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
  const ha = cs * cs / 1e4, areas = [], hits = new Uint16Array(nx * ny);
  for (let r = 0; r < runs; r++) {
    const f = Math.exp(gauss() * spread.speed), d = gauss() * spread.dir;
    const p = { ...p0, kr: Math.min(Math.max(p0.kr * Math.exp(gauss() * spread.kr), 0.05), 20) };
    const tab = makeTable(Array.from(speed, (s) => Math.min(s * f, 250)), Array.from(wdir, (w) => w + d), rh, p, limits);
    const T = run(g, tab, minutes, p.slope_c, deadline);
    const counts = new Float64Array(hours);
    for (let i = 0; i < T.length; i++) {
      if (T[i] < 1e8) {
        hits[i]++;
        counts[Math.min(hours - 1, Math.max(0, Math.ceil(T[i] / 60) - 1))] += 1;
      }
    }
    for (let h = 1; h < hours; h++) counts[h] += counts[h - 1]; // cumulative
    areas.push(counts.map((c) => c * ha));
  }
  const prob = new Float32Array(nx * ny);
  for (let i = 0; i < prob.length; i++) prob[i] = hits[i] / runs;
  return { areas, prob, central };
}

/** Burnt area (ha) at the end of each hour, one Float64Array per run. */
export function ensemble(args) {
  return ensembleDetail(args).areas;
}

/** p10, p50 and p90 of a list of numbers. */
export function percentiles(values) {
  if (!values || !values.length) invalid('no values');
  const v = Float64Array.from(values).sort();
  const at = (q) => v[Math.min(v.length - 1, Math.max(0, Math.round(q * (v.length - 1))))];
  return { p10: at(0.1), p50: at(0.5), p90: at(0.9) };
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------
// Rothermel engine (SPREAD_MODEL.md, sections 3-9): the same minimum travel time search, but every
// cell gets its own head rate, direction and ellipse from its fuel model, slope, aspect, tree cover,
// wind and moisture (behaviour.js). As in Finney (2002) and SPREAD_MODEL.md 9.1-9.2, the travel time of a step is
// summed over the cells it crosses, each with its own behaviour and its own slope along the step.
// ---------------------------------------------------------------------------------------------

const MOISTURE_KEYS = ['h1', 'h10', 'h100', 'herb', 'woody'];

function checkMoistureSet(m, name) {
  if (m === null || typeof m !== 'object' || Array.isArray(m)) invalid(`${name} must be an object with ${MOISTURE_KEYS.join(', ')}`);
  for (const k of MOISTURE_KEYS) if (typeof m[k] !== 'number' || !(m[k] >= 0.01 && m[k] <= 3)) invalid(`${name}.${k} must be a fraction from 0.01 to 3`);
  return m;
}

function perCell(a, name, n, { min, max }) {
  return a === undefined || a === null ? null : toNumbers(a, name, n, { min, max });
}

// Turns errors from the point calculation into the engine's own error, so the page shows one kind of message.
function asEngineError(e) {
  if (e instanceof EngineError) return e;
  if (e && e.code === 'INVALID_INPUT') return new EngineError('INVALID_INPUT', e.detail || e.message);
  return e;
}

// Steps of the grid (SPREAD_MODEL.md, 9.2 and 9.3): the eight adjacent cells and the eight one-by-two steps (16), and
// optionally the 3x1 and 3x2 steps (32). For each step, the cells the straight line between cell centres crosses and
// the share of the step in each, from the length of the line inside every cell (halves for an adjacent step, quarters
// for a one-by-two step).
export function stepCells(dx, dy) {
  const out = [];
  for (let ox = Math.min(0, dx); ox <= Math.max(0, dx); ox++) {
    for (let oy = Math.min(0, dy); oy <= Math.max(0, dy); oy++) {
      // part of the segment (t from 0 to 1) inside the square of side 1 centred on (ox, oy)
      let t0 = 0, t1 = 1;
      for (const [d, o] of [[dx, ox], [dy, oy]]) {
        if (d === 0) { if (Math.abs(o) > 0.5) { t1 = -1; } continue; }
        const ta = (o - 0.5) / d, tb = (o + 0.5) / d;
        t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
      }
      const share = t1 - t0;
      if (t1 - t0 > 1e-9) out.push([ox, oy, share]);
    }
  }
  return out.sort((p, q) => Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]));
}

function buildStencil(n) {
  const reach = n === 32 ? 3 : 2;
  const st = { offX: [], offY: [], cross: [], side: [], bear: [], n: 0 };
  for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) {
    const ax = Math.abs(dx), ay = Math.abs(dy), lo = Math.min(ax, ay), hi = Math.max(ax, ay);
    const base = (hi === 1 && lo <= 1) || (hi === 2 && lo === 1);
    if (!(base || (n === 32 && hi === 3 && (lo === 1 || lo === 2)))) continue;
    const sx = Math.sign(dx), sy = Math.sign(dy);
    st.offX.push(dx); st.offY.push(dy);
    st.cross.push(stepCells(dx, dy));
    st.side.push(ax === 1 && ay === 1 ? [[sx, 0], [0, sy]] : null);
    st.bear.push(((Math.atan2(dx, -dy) * 180 / Math.PI) + 360) % 360);
  }
  st.n = st.offX.length;
  return st;
}
const STENCILS = { 16: buildStencil(16), 32: buildStencil(32) };

function runRothermel(g, c, tmax, deadline) {
  const { fuel, nx, ny, cs, src } = g;
  const cells = nx * ny;
  const T = new Float64Array(cells).fill(1e9);
  const st = STENCILS[c.neighbours];
  const ceiling = (st.n + 1) * cells + src.length;
  const heap = new Heap(Math.min(1 << 14, ceiling), ceiling);
  for (let i = 0; i < src.length; i++) { T[src[i]] = 0; heap.push(0, src[i]); }

  // Behaviour of a cell for the current hour, calculated when first needed. Arrival times never go back, so only one hour is kept.
  const bHead = new Float64Array(cells), bTow = new Float64Array(cells), bEcc = new Float64Array(cells);
  const bHour = new Int32Array(cells); // hour + 1; 0 = not calculated
  const behaviour = (i, hour) => {
    if (bHour[i] === hour + 1) return;
    const b = cellBehaviour({
      mode: c.mode,
      model: c.models[fuel[i] - 1],
      moisture: c.moisture(hour),
      wind10Kmh: c.speed[hour],
      windFromDeg: c.wdir[hour],
      slope: c.slope[i],
      aspectDeg: c.aspect[i],
      canopy: c.cover === null ? null : { coverPercent: c.cover[i], heightFt: c.height[i] / 0.3048 },
      month: c.month,
      noTrees: c.noTrees === null ? undefined : c.noTrees[i] > 0,
    });
    bHead[i] = b.rateHead; bTow[i] = b.bearing; bEcc[i] = b.eccentricity; bHour[i] = hour + 1;
  };

  let pops = 0;
  while (heap.n > 0) {
    if ((++pops & 1023) === 0 && deadline !== undefined && now() > deadline) {
      throw new EngineError('TIMEOUT', 'time budget used up');
    }
    const idx = heap.pop(), t = heap.topKey;
    if (t > T[idx] + 1e-9) continue;
    const y = (idx / nx) | 0, x = idx - y * nx;
    const hour = c.argus ? Math.min(Math.floor(t / 60), c.hours - 1) : 0;
    steps:
    for (let k = 0; k < st.n; k++) {
      const x2 = x + st.offX[k], y2 = y + st.offY[k];
      if (x2 < 0 || y2 < 0 || x2 >= nx || y2 >= ny) continue;
      const i2 = y2 * nx + x2;
      if (T[i2] <= t) continue;
      const side = st.side[k];
      if (side !== null && fuel[(y + side[0][1]) * nx + x + side[0][0]] <= 0 && fuel[(y + side[1][1]) * nx + x + side[1][0]] <= 0) continue;
      // Travel time: the sum over the cells crossed of length / (rate in the direction of the step x cos of the slope angle there).
      const beta = st.bear[k], len = cs * Math.hypot(st.offX[k], st.offY[k]);
      let dt = 0;
      for (const [ox, oy, share] of st.cross[k]) {
        const xc = x + ox, yc = y + oy;
        if (xc < 0 || yc < 0 || xc >= nx || yc >= ny) continue steps;
        const ic = yc * nx + xc;
        if (fuel[ic] <= 0) continue steps;
        behaviour(ic, hour);
        if (!(bHead[ic] > 0)) continue steps;
        const e = bEcc[ic];
        const rate = bHead[ic] * (1 - e) / (1 - e * Math.cos((beta - bTow[ic]) * Math.PI / 180));
        if (!(rate > 0)) continue steps;
        const tanPhi = c.slope[ic] * Math.cos((beta - (c.aspect[ic] + 180)) * Math.PI / 180); // slope along the step
        dt += share * len * Math.sqrt(1 + tanPhi * tanPhi) / rate;
      }
      const tt = t + dt;
      if (tt < T[i2] && tt <= tmax) { T[i2] = tt; heap.push(tt, i2); }
    }
  }
  return T;
}

/**
 * One run with Rothermel fire behaviour in every cell. Returns minutes until each cell burns (1e9 = never).
 *   mode: 'reference' (first hour of weather, one moisture set) or 'argus' (hourly weather; moisture one set or one per hour).
 *   Z (m, row 0 at the top), nx, ny, cs (m); fuel: nx*ny whole numbers, 0 = cannot burn, k = models[k - 1];
 *   models: fuel models from fuels.js; src: [[x, y], ...].
 *   weather: { wind10Kmh: [...], windFromDeg: [...] } one value per hour (wind from this direction).
 *   moisture: { h1, h10, h100, herb, woody } as fractions (argus: or a list of these, one per hour).
 *   neighbours: 32 (default) or 16 steps per cell (32 adds the 3x1 and 3x2 steps; about twice the time; SPREAD_MODEL.md, C1).
 *   month: 1-12 (needed by models whose wind adjustment depends on the season).
 *   canopy: optional { coverPercent: nx*ny values 0-100, heightM: nx*ny values }; noTrees: optional nx*ny of 0 / 1.
 * Slope and aspect are computed from Z (terrain.js); there is no upper limit on slope.
 */
export function simulateRothermel({ mode, Z, fuel, nx, ny, cs, src, models, weather, moisture, month, canopy, noTrees, minutes = 360, neighbours = 32, limits, budgetMs }) {
  if (mode !== 'reference' && mode !== 'argus') invalid('mode must be "reference" or "argus"');
  if (neighbours !== 16 && neighbours !== 32) invalid('neighbours must be 16 or 32');
  const lim = limitsFrom(limits);
  if (!Array.isArray(models) || models.length < 1) invalid('models must be a list of fuel models');
  const g = checkGrid({ Z, fuel, nx, ny, cs, src }, lim, models.length);
  const cells = nx * ny;
  for (let i = 0; i < cells; i++) if (!isInt(g.fuel[i])) invalid(`fuel at cell ${i} must be a whole number (0 = cannot burn, k = model k)`);
  if (weather === null || typeof weather !== 'object') invalid('weather must be an object with wind10Kmh and windFromDeg');
  const hours = weather.wind10Kmh && weather.wind10Kmh.length;
  if (!(hours >= 1)) invalid('weather needs at least one hour');
  if (hours > lim.maxWeatherHours) throw new EngineError('TOO_LARGE', `more than ${lim.maxWeatherHours} weather hours`);
  const speed = toNumbers(weather.wind10Kmh, 'wind speed', hours, { min: 0, max: 250 });
  const wdir = toNumbers(weather.windFromDeg, 'wind direction', hours, { min: -3600, max: 3600 });
  if (month !== undefined && (!isInt(month) || month < 1 || month > 12)) invalid('month must be a whole number from 1 to 12');

  let moistureAt;
  if (Array.isArray(moisture)) {
    if (mode === 'reference') invalid('Reference mode takes one moisture set, not an hourly series');
    if (moisture.length < 1 || moisture.length > lim.maxWeatherHours) invalid('moisture series must have between 1 and the maximum number of hours');
    moisture.forEach((m, i) => checkMoistureSet(m, `moisture[${i}]`));
    moistureAt = (h) => moisture[Math.min(h, moisture.length - 1)];
  } else {
    const m = checkMoistureSet(moisture, 'moisture');
    moistureAt = () => m;
  }

  let cover = null, height = null;
  if (canopy !== undefined && canopy !== null) {
    if (typeof canopy !== 'object') invalid('canopy must be an object with coverPercent and heightM');
    cover = toNumbers(canopy.coverPercent, 'canopy cover', cells, { min: 0, max: 100 });
    height = toNumbers(canopy.heightM, 'canopy height', cells, { min: 0, max: 200 });
  }
  const nt = perCell(noTrees, 'noTrees', cells, { min: 0, max: 1 });

  const { slope, aspect } = slopeAspect({ Z: g.Z, nx, ny, csx: cs, csy: cs });
  const ctx = { mode, neighbours, argus: mode === 'argus', models, hours, speed, wdir, moisture: moistureAt, month, slope, aspect, cover, height, noTrees: nt };
  try {
    const deadline = deadlineFrom(budgetMs);
    return runRothermel(g, ctx, checkMinutes(minutes, lim), deadline);
  } catch (e) {
    throw asEngineError(e);
  }
}
