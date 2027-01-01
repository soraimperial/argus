// Argus spread engine (browser and Node): minimum travel time over a grid with Rothermel fire behaviour in every cell
// (SPREAD_MODEL.md, sections 3-9). Pure functions, no DOM: runs the same in a Web Worker, on the page and in tests.
// Every public function checks its input and throws EngineError with a code instead of returning nonsense.
// SIMULATION != REALITY.

import { cellBehaviour } from './behaviour.js';
import { slopeAspect } from './terrain.js';
import { CANOPY_HEIGHT_FT } from './wind.js';
import { crownCell, crownFire, criticalIntensity, criticalRate } from './crown.js';
import { speedShare, fullSpeedMinutes, realMinutes, minutesToShare } from './build-up.js';
import { checkLoadedModel } from './fuels.js';
import { burningClock } from './quiet-hours.js';

// Hard limits. A page may pass smaller ones (a phone, for example), never larger.
export const LIMITS = Object.freeze({
  maxCells: 1_000_000, // grid cells
  maxMinutes: 72 * 60, // simulated time
  maxWeatherHours: 24 * 30,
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

// Moisture by class of cell: classOf holds the class of every cell, series one list of hourly sets per class.
function checkMoistureClasses(m, cells, argus, lim) {
  const { classOf, series } = m;
  if (!Array.isArray(series) || series.length < 1 || series.length > 256) invalid('moisture.series must hold from 1 to 256 classes');
  if (!classOf || classOf.length !== cells) invalid(`moisture.classOf must have ${cells} values`);
  for (let i = 0; i < cells; i++) if (!isInt(classOf[i]) || classOf[i] < 0 || classOf[i] >= series.length) invalid(`moisture class at cell ${i} does not exist`);
  series.forEach((list, k) => {
    if (!Array.isArray(list) || list.length < 1 || list.length > lim.maxWeatherHours) invalid(`moisture.series[${k}] must have between 1 and the maximum number of hours`);
    if (!argus && list.length !== 1) invalid('Reference mode takes one moisture set per class, not an hourly series');
    list.forEach((set, h) => checkMoistureSet(set, `moisture.series[${k}][${h}]`));
  });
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

/** Types of fire in the crowns, by the number in a run's `crown` list (-1: the fire did not arrive, or started there). */
export const CROWN_TYPES = Object.freeze(['surface', 'passive', 'active']);

function runRothermel(g, c, tmax, deadline) {
  const { fuel, nx, ny, cs, src } = g;
  const cells = nx * ny;
  const T = new Float64Array(cells).fill(1e9);
  const st = STENCILS[c.neighbours];
  const ceiling = (st.n + 1) * cells + src.length;
  const heap = new Heap(Math.min(1 << 14, ceiling), ceiling);
  for (let i = 0; i < src.length; i++) { T[src[i]] = 0; heap.push(0, src[i]); }

  // Behaviour of a cell in an hour, calculated when first needed. A step can go on into later hours, so each cell keeps its last even and its last odd hour.
  const kept = c.argus && c.hours > 1 ? 2 : 1, slots = kept * cells;
  const bHead = new Float64Array(slots), bTow = new Float64Array(slots), bEcc = new Float64Array(slots);
  const bHour = new Int32Array(slots); // hour + 1; 0 = not calculated
  // Fire behaviour where the front arrived, kept only when asked for. NaN: not reached, or where the fire started.
  const out = c.details ? Object.fromEntries(['rate', 'flame', 'intensity', 'heat', 'heading'].map((k) => [k, new Float32Array(cells).fill(NaN)])) : null;
  if (out) out.from = new Int32Array(cells).fill(-1); // the cell each cell's fire came from
  if (out) out.crown = new Int8Array(cells).fill(-1); // type of fire in the crowns, position in CROWN_TYPES
  const bInt = out && new Float64Array(slots), bFlame = out && new Float64Array(slots), bHeat = out || c.crown ? new Float64Array(slots) : null;
  const bCrown = c.crown ? new Array(slots).fill(null) : null; // crownCell of that hour; null: the fire stays on the surface
  const behaviour = (i, hour) => { // returns the place of the values of cell i in that hour
    const j = (hour % kept) * cells + i;
    if (bHour[j] === hour + 1) return j;
    const here = { mode: c.mode, moisture: c.moisture(hour, i), wind10Kmh: c.speed[hour], windFromDeg: c.wdir[hour], slope: c.slope[i], aspectDeg: c.aspect[i] };
    const b = cellBehaviour({
      ...here,
      model: c.models[fuel[i] - 1],
      canopy: c.cover === null ? null : { coverPercent: c.cover[i], heightFt: c.height[i] / 0.3048 },
      month: c.month,
      noTrees: c.noTrees === null ? undefined : c.noTrees[i] > 0,
    });
    bHead[j] = b.rateHead; bTow[j] = b.bearing; bEcc[j] = b.eccentricity; bHour[j] = hour + 1;
    if (out) { bInt[j] = b.firelineIntensity; bFlame[j] = b.flameLength; }
    if (bHeat) bHeat[j] = b.heatPerArea;
    if (bCrown) {
      const n = c.crown.standOf[i];
      bCrown[j] = n > 0 ? crownCell({ ...here, stand: c.crown.stands[n - 1], surface: b, model10: c.crown.model10 }) : null;
    }
    return j;
  };
  const along = (head, e, bearing, beta) => head * (1 - e) / (1 - e * Math.cos((beta - bearing) * Math.PI / 180)); // rate in a direction of an ellipse
  // Fire in the crowns of cell i (its values at place j), whose surface fire has this rate in the direction beta.
  // share: of their full speed that both have, for a fire that is still building up.
  const inCrowns = (i, j, surfaceRate, beta, share = 1) => {
    const k = bCrown[j];
    return crownFire({ mode: c.mode, stand: c.crown.stands[c.crown.standOf[i] - 1], surfaceRate: share * surfaceRate, heatPerArea: bHeat[j],
      crownRate: k.head === null ? null : share * along(k.head, k.eccentricity, k.bearing, beta) });
  };
  const a = c.buildUp;
  const clock = c.quiet === null ? null : burningClock(c.quiet);
  // Minutes of spreading up to minute t (all of them without quiet hours), and the minutes at full speed they are worth.
  const burnt = (t) => (clock === null ? t : clock.burnt(t)), atFull = (t) => (a === null ? burnt(t) : fullSpeedMinutes(burnt(t), a));

  let pops = 0;
  while (heap.n > 0) {
    if ((++pops & 1023) === 0 && deadline !== undefined && now() > deadline) {
      throw new EngineError('TIMEOUT', 'time budget used up');
    }
    const idx = heap.pop(), t = heap.topKey;
    if (t > T[idx] + 1e-9) continue;
    const y = (idx / nx) | 0, x = idx - y * nx;
    const s0 = atFull(t);
    steps:
    for (let k = 0; k < st.n; k++) {
      const x2 = x + st.offX[k], y2 = y + st.offY[k];
      if (x2 < 0 || y2 < 0 || x2 >= nx || y2 >= ny) continue;
      const i2 = y2 * nx + x2;
      if (T[i2] <= t) continue;
      const side = st.side[k];
      if (side !== null && fuel[(y + side[0][1]) * nx + x + side[0][0]] <= 0 && fuel[(y + side[1][1]) * nx + x + side[1][0]] <= 0) continue;
      // The step goes through the cells it crosses, hour by hour: in each cell and hour at the rate in the direction of the step,
      // over the length on the slope there. In a quiet hour, or where it is too damp to burn, the fire waits for the next hour.
      const beta = st.bear[k], len = cs * Math.hypot(st.offX[k], st.offY[k]), latest = Math.min(T[i2], tmax);
      let tt = t, s = s0, last = 0, lastSurface = 0, place = 0; // tt: minute of the run; s: the same in minutes at full speed
      // last, lastSurface, place: rate, rate of the surface fire and values of the final cell crossed, the one the step ends in
      for (const [ox, oy, share] of st.cross[k]) {
        const xc = x + ox, yc = y + oy;
        if (xc < 0 || yc < 0 || xc >= nx || yc >= ny) continue steps;
        const ic = yc * nx + xc;
        if (fuel[ic] <= 0) continue steps;
        const tanPhi = c.slope[ic] * Math.cos((beta - (c.aspect[ic] + 180)) * Math.PI / 180); // slope along the step
        let left = share * len * Math.sqrt(1 + tanPhi * tanPhi); // metres to go in this cell
        while (left > 0) {
          const hour = c.argus ? Math.min(Math.floor(tt / 60), c.hours - 1) : 0;
          const end = hour < c.hours - 1 && c.argus ? (hour + 1) * 60 : Infinity; // the last hour goes on
          let rate = 0;
          if (c.quiet === null || !c.quiet[hour]) {
            place = behaviour(ic, hour);
            if (bHead[place] > 0) rate = along(bHead[place], bEcc[place], bTow[place], beta);
          }
          if (!(rate > 0)) {
            if (end >= latest) continue steps;
            tt = end; s = atFull(tt);
            continue;
          }
          lastSurface = rate;
          let fromCrowns = 0; // full-speed minutes after which the crowns carry the fire: while it builds up, only the surface fire does
          if (bCrown !== null && bCrown[place] !== null && bCrown[place].runs) {
            const up = inCrowns(ic, place, rate, beta);
            rate = up.rate;
            if (a !== null && up.type === 'active') {
              // Both limits of crown fire are proportional to the speed, so each is met at a known share of it.
              const k = bCrown[place], crownRate = k.head === null ? lastSurface : along(k.head, k.eccentricity, k.bearing, beta);
              const at = minutesToShare(Math.max(up.criticalIntensity / up.surfaceIntensity, up.criticalRate / crownRate), a);
              fromCrowns = at === Infinity ? Infinity : fullSpeedMinutes(at, a);
            }
          }
          last = rate;
          const wait = Math.max(0, fromCrowns - s), slow = wait === 0 ? 0 : wait * lastSurface; // slow: metres before the crowns carry it
          const need = left <= slow ? left / lastSurface : wait + (left - slow) / rate;
          const done = a === null ? tt + need : Math.max(tt, tt + realMinutes(s + need, a) - burnt(tt));
          if (done <= end) { tt = done; s += need; left = 0; }
          else {
            if (end >= latest) continue steps;
            const sEnd = atFull(end), had = sEnd - s;
            left -= had <= wait ? had * lastSurface : slow + (had - wait) * rate;
            tt = end; s = sEnd;
          }
          if (tt >= latest && !(tt === latest && tt < T[i2])) continue steps;
        }
      }
      if (tt < T[i2] && tt <= tmax) {
        T[i2] = tt; heap.push(tt, i2);
        if (out) {
          // Byram: intensity goes with the rate, flame length with intensity^0.46; heat per area does not change.
          const full = a === null ? 1 : speedShare(burnt(tt), a), part = full * lastSurface / bHead[place];
          const up = bCrown !== null && bCrown[place] !== null ? inCrowns(i2, place, lastSurface, beta, full) : null;
          const burning = up !== null && up.type !== 'surface';
          out.rate[i2] = a === null ? last : up !== null ? up.rate : full * last;
          out.intensity[i2] = burning ? up.intensity : bInt[place] * part;
          out.flame[i2] = burning ? up.flame : bFlame[place] * part ** 0.46;
          out.heat[i2] = burning ? up.heatPerArea : bHeat[place];
          out.heading[i2] = burning && up.type === 'active' ? bCrown[place].bearing : bTow[place];
          out.crown[i2] = burning ? CROWN_TYPES.indexOf(up.type) : 0;
          out.from[i2] = idx;
        }
      }
    }
  }
  return out ? { T, ...out } : T;
}

function checkCrown(crown, cells) {
  if (crown === undefined || crown === null) return null;
  if (typeof crown !== 'object') invalid('crown must be an object with standOf, stands and model10');
  const { stands, model10 } = crown;
  if (!Array.isArray(stands) || stands.length < 1) invalid('crown.stands must be a list of forest stands');
  stands.forEach((s, i) => {
    if (s === null || typeof s !== 'object' || typeof s.conifer !== 'boolean' || !(s.height > s.crownBase && s.height <= 150)) invalid(`forest stand ${i + 1} is not valid`);
    try { criticalIntensity(s.crownBase); criticalRate(s.canopyDensity); } catch (e) { invalid(`forest stand ${i + 1}: ${e.detail}`); }
  });
  if (model10?.code !== 'FM10' || checkLoadedModel(model10).length) invalid('crown.model10 must be fuel model FM10');
  const standOf = toNumbers(crown.standOf, 'crown.standOf', cells, { min: 0, max: stands.length });
  if (!standOf.every(isInt)) invalid('crown.standOf must hold whole numbers');
  return { standOf, stands, model10 };
}

/**
 * One run with Rothermel fire behaviour in every cell. Returns minutes until each cell burns (1e9 = never).
 *   details: true returns { T, rate (m/min), flame (m), intensity (kW/m), heat (kJ/m2), heading (degrees), crown (position in CROWN_TYPES) }: each cell's
 *   values in the direction the fire arrived from; from is the index of the cell it came from, -1 if none; heading is the compass bearing of fastest spread there; NaN where it did not arrive or where it started.
 *   mode: 'reference' (first hour of weather, one moisture set) or 'argus' (hourly weather; moisture one set or one per hour).
 *   Z (m, row 0 at the top), nx, ny, cs (m); fuel: nx*ny whole numbers, 0 = cannot burn, k = models[k - 1];
 *   models: fuel models from fuels.js; src: [[x, y], ...].
 *   weather: { wind10Kmh: [...], windFromDeg: [...] } one value per hour (wind from this direction).
 *   moisture: { h1, h10, h100, herb, woody } as fractions (argus: or a list of these, one per hour); or, for moisture that differs between
 *     cells, { classOf: nx*ny class numbers, series: [one list of hourly sets per class] } (reference: lists of one set; moisture-hourly.js).
 *   neighbours: 32 (default) or 16 steps per cell (32 adds the 3x1 and 3x2 steps; about twice the time; SPREAD_MODEL.md, C1).
 *   month: 1-12 (needed by models whose wind adjustment depends on the season).
 *   canopy: optional { coverPercent: nx*ny values 0-100, heightM: nx*ny values }; noTrees: optional nx*ny of 0 / 1.
 *   crown: optional { standOf: nx*ny whole numbers, 0 = no trees, k = stands[k - 1]; stands: [{ height, crownBase (m), canopyDensity (kg/m3), conifer }, ...];
 *     model10: fuel model FM10 from fuels.js }. Without it every fire stays on the surface (SPREAD_MODEL.md, 8.1).
 *   buildUp: optional, Argus mode only: how fast a new fire reaches its full speed, per minute (build-up.js). Without it the fire has its full speed at once.
 *   quiet: optional, Argus mode only: true or false for each weather hour; in a true hour the fire waits (quiet-hours.js). The list must cover the run.
 * Slope and aspect are computed from Z (terrain.js); there is no upper limit on slope.
 */
export function simulateRothermel({ mode, Z, fuel, nx, ny, cs, src, models, weather, moisture, month, canopy, noTrees, crown, buildUp = null, quiet = null, minutes = 360, neighbours = 32, details = false, limits, budgetMs }) {
  if (mode !== 'reference' && mode !== 'argus') invalid('mode must be "reference" or "argus"');
  if (neighbours !== 16 && neighbours !== 32) invalid('neighbours must be 16 or 32');
  if (typeof details !== 'boolean') invalid('details must be true or false');
  if (buildUp !== null) {
    if (mode !== 'argus') invalid('only Argus mode has a build-up');
    if (typeof buildUp !== 'number' || !(buildUp >= 0.01 && buildUp <= 10)) invalid('buildUp must be a number from 0.01 to 10');
  }
  const lim = limitsFrom(limits);
  if (!Array.isArray(models) || models.length < 1) invalid('models must be a list of fuel models');
  models.forEach((m, i) => { const p = checkLoadedModel(m); if (p.length) invalid(`fuel model ${i + 1}${m && m.code ? ` (${m.code})` : ''}: ${p.join('; ')}`); });
  const g = checkGrid({ Z, fuel, nx, ny, cs, src }, lim, models.length);
  const cells = nx * ny;
  for (let i = 0; i < cells; i++) if (!isInt(g.fuel[i])) invalid(`fuel at cell ${i} must be a whole number (0 = cannot burn, k = model k)`);
  if (weather === null || typeof weather !== 'object') invalid('weather must be an object with wind10Kmh and windFromDeg');
  const hours = weather.wind10Kmh && weather.wind10Kmh.length;
  if (!(hours >= 1)) invalid('weather needs at least one hour');
  if (hours > lim.maxWeatherHours) throw new EngineError('TOO_LARGE', `more than ${lim.maxWeatherHours} weather hours`);
  const speed = toNumbers(weather.wind10Kmh, 'wind speed', hours, { min: 0, max: 250 });
  if (quiet !== null) {
    if (mode !== 'argus') invalid('only Argus mode has quiet hours');
    if (!Array.isArray(quiet) || quiet.length !== hours || !quiet.every((q) => typeof q === 'boolean')) invalid('quiet must hold true or false for each weather hour');
    if (!(minutes <= hours * 60)) invalid('with quiet hours the weather must cover the whole run');
  }
  const wdir = toNumbers(weather.windFromDeg, 'wind direction', hours, { min: -3600, max: 3600 });
  if (month !== undefined && (!isInt(month) || month < 1 || month > 12)) invalid('month must be a whole number from 1 to 12');

  let moistureAt;
  if (moisture !== null && typeof moisture === 'object' && 'classOf' in moisture) {
    checkMoistureClasses(moisture, cells, mode === 'argus', lim);
    const { classOf, series } = moisture;
    moistureAt = (h, i) => { const list = series[classOf[i]]; return list[Math.min(h, list.length - 1)]; };
  } else if (Array.isArray(moisture)) {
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
    // Where there is canopy, its height must be one the wind formula can use; a missing height is not guessed.
    const lo = CANOPY_HEIGHT_FT[0] * 0.3048, hi = CANOPY_HEIGHT_FT[1] * 0.3048;
    for (let i = 0; i < cells; i++) {
      if (cover[i] > 0 && g.fuel[i] > 0 && !(height[i] >= lo && height[i] <= hi)) {
        invalid(`canopy height at cell ${i} is ${height[i]} m; where there is canopy cover it must be from ${lo.toFixed(2)} to ${hi.toFixed(0)} m`);
      }
    }
  }
  const nt = perCell(noTrees, 'noTrees', cells, { min: 0, max: 1 });

  const { slope, aspect } = slopeAspect({ Z: g.Z, nx, ny, csx: cs, csy: cs });
  const ctx = { mode, neighbours, details, argus: mode === 'argus', models, hours, speed, wdir, moisture: moistureAt, month, slope, aspect, cover, height, noTrees: nt, buildUp, quiet, crown: checkCrown(crown, cells) };
  try {
    const deadline = deadlineFrom(budgetMs);
    return runRothermel(g, ctx, checkMinutes(minutes, lim), deadline);
  } catch (e) {
    throw asEngineError(e);
  }
}
