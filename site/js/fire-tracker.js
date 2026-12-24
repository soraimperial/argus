// Tracking of fires from satellite hotspots, after Chen et al. (2022), Scientific Data 9:249, doi 10.1038/s41597-022-01343-0
// (the NASA "FEDS" method). EXPERIMENTAL: the paper validated it on California only. Pure: no network, no page.
//
// What follows the paper: a time step of 12 h; new hotspots are clustered and either grow an active fire or start a new one;
// fires that come close are merged (the younger into the older); a fire with no new hotspot for 5 days is closed; the
// outline is an alpha shape of 1 km widened by half a pixel (alpha-shape.js); the active front is the outline within 500 m of the
// hotspots of the latest step; a small fire (< 20 km2) with more than 20 hotspots per km2 is a static source and is dropped.
// Where this file differs (decisions for Portugal, not the paper): ONE joining distance of 1 km for every fire (the paper uses 5 km
// for forest and 1 km for other types, from US land cover and fuel moisture); the same 1 km groups hotspots of one step (the paper
// does not give its first clustering distance); distances are measured on a flat plane centred on each fire; gaps inside an outline
// are filled in the results (see filledShape), not while tracking.
import { metresPerDegree } from './geo.js';
import { alphaRegion, pointInPolygon, pointInRing, ringArea, ringLength, CELL_M, MAX_CELLS, PIXEL_HALF_M } from './alpha-shape.js';
import { MAX_POINTS } from './delaunay.js';
import { siteAt } from './static-sites.js';

export const TRACK = Object.freeze({
  joinM: 1000, // a cluster within this distance of a fire's outline joins it; two fires this close merge
  activeMs: 5 * 86400000, // 5 days without a new hotspot ends a fire
  frontM: 500, // the active front: outline within this distance of the newest hotspots
  fillMaxM2: 100e6, // a gap inside an outline is filled up to this size (100 km2) ...
  fillMaxShare: 0.25, // ... and up to this share of the area inside the outline: a ring of fire round a wide unburned area stays a ring
  staticAreaM2: 20e6, // a fire smaller than this (20 km2) ...
  staticPerKm2: 20, // ... with more hotspots than this per km2 since its start is a static source (gas flare, landfill, solar panels)
  stepMs: 12 * 3600000, // the two overpasses a day
  stepOffsetMs: 6 * 3600000, // steps start at 06 and 18 UTC: over Portugal the satellites pass about 01-04 and 12-15 UTC, far from either cut
  maxPixels: MAX_POINTS, // hotspots of one fire (see fits)
  maxHotspots: 50000, // hotspots handed over in one step
  confidences: Object.freeze(['n', 'h']), // VIIRS nominal and high ("l" low is left out, as in the paper's near-real-time mode)
});

const M_LAT = metresPerDegree(0).lat;
const planeAt = (lon0, lat0) => {
  const m = metresPerDegree(lat0);
  return { x: (lon) => (lon - lon0) * m.lon, y: (lat) => (lat - lat0) * m.lat, lon: (x) => lon0 + x / m.lon, lat: (y) => lat0 + y / m.lat };
};

/**
 * Checks hotspots: [{ lon, lat, time (ms), frp (number or null, optional), confidence (optional "l" | "n" | "h") }].
 * Returns [{ lon, lat, t, frp }], leaving out those of low confidence. Throws on anything else that is not valid (never guessed).
 */
export function cleanHotspots(rows, { confidences = TRACK.confidences } = {}) {
  if (!Array.isArray(rows)) throw new TypeError('hotspots must be a list');
  if (rows.length > TRACK.maxHotspots) throw new RangeError(`at most ${TRACK.maxHotspots} hotspots in one step`);
  const out = [];
  for (const r of rows) {
    if (r === null || typeof r !== 'object') throw new TypeError('a hotspot must be an object');
    if (!(Number.isFinite(r.lon) && r.lon >= -180 && r.lon <= 180 && Number.isFinite(r.lat) && r.lat >= -90 && r.lat <= 90)) throw new RangeError('a hotspot has no valid position');
    if (!Number.isFinite(r.time)) throw new TypeError('a hotspot has no valid time');
    if (r.frp !== undefined && r.frp !== null && !(Number.isFinite(r.frp) && r.frp >= 0)) throw new RangeError('a hotspot has a bad fire radiative power');
    if (r.confidence !== undefined && typeof r.confidence !== 'string') throw new TypeError('a hotspot has a bad confidence');
    if (r.confidence !== undefined && !confidences.includes(r.confidence)) continue;
    out.push({ lon: r.lon, lat: r.lat, t: r.time, frp: r.frp ?? null });
  }
  return out;
}

const metresBetween = (a, b) => {
  const k = Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
  return Math.hypot((b.lon - a.lon) * M_LAT * k, (b.lat - a.lat) * M_LAT);
};

/** Groups points that are within `joinM` of each other, directly or through others. Returns lists of indices. */
export function clusters(points, joinM) {
  const cellDeg = 0.02; // 2.2 km north-south, 1.6 km east-west at 42 N: above the joining distance
  if (joinM > 1500) throw new RangeError('joining distance too large for the grid');
  const parent = points.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const cells = new Map();
  points.forEach((p, i) => {
    const cx = Math.floor(p.lon / cellDeg), cy = Math.floor(p.lat / cellDeg);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const j of cells.get(`${cx + dx},${cy + dy}`) || []) if (metresBetween(p, points[j]) <= joinM) parent[find(i)] = find(j);
      }
    }
    const k = `${cx},${cy}`;
    if (cells.has(k)) cells.get(k).push(i); else cells.set(k, [i]);
  });
  const groups = new Map();
  points.forEach((_, i) => { const r = find(i); if (groups.has(r)) groups.get(r).push(i); else groups.set(r, [i]); });
  return [...groups.values()];
}

// ---------- outlines ----------

const shapes = new WeakMap(); // a fire record is never changed once made, so its outline is kept with it

/** Outline of a fire (or any { pixels } record) on a flat plane centred on it: { plane, polygons, areaM2, perimeterM, box }. */
function shapeOf(fire) {
  let s = shapes.get(fire);
  if (s) return s;
  const px = fire.pixels;
  if (px.length > TRACK.maxPixels) throw new RangeError('this fire has more hotspots than can be outlined');
  const lon0 = px.reduce((a, p) => a + p.lon, 0) / px.length, lat0 = px.reduce((a, p) => a + p.lat, 0) / px.length;
  const plane = planeAt(lon0, lat0);
  const region = alphaRegion(px.map((p) => [plane.x(p.lon), plane.y(p.lat)]));
  s = { plane, ...region, centre: [lon0, lat0] };
  shapes.set(fire, s);
  return s;
}

const inPlane = (shape, plane) => shape.polygons.map((poly) => poly.map((ring) => ring.map(([x, y]) => [plane.x(shape.plane.lon(x)), plane.y(shape.plane.lat(y))])));

function pointSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function segmentDistance(a, b, c, d) {
  if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0) return 0;
  return Math.min(pointSegment(a, c, d), pointSegment(b, c, d), pointSegment(c, a, b), pointSegment(d, a, b));
}
const boxOf = (ring) => ring.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const boxGap = (a, b) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));

/** Shortest distance between two sets of polygons ([outer, hole, ...] each, same plane); 0 when they touch or one holds the other. */
function polygonsDistance(A, B) {
  for (const a of A) for (const b of B) {
    if (pointInPolygon(b, a[0][0][0], a[0][0][1]) || pointInPolygon(a, b[0][0][0], b[0][0][1])) return 0;
  }
  let best = Infinity;
  const ringsA = A.flat().map((r) => ({ r, box: boxOf(r) })), ringsB = B.flat().map((r) => ({ r, box: boxOf(r) }));
  for (const ra of ringsA) {
    for (const rb of ringsB) {
      if (boxGap(ra.box, rb.box) >= best) continue;
      for (let i = 0; i + 1 < ra.r.length; i++) {
        for (let j = 0; j + 1 < rb.r.length; j++) {
          best = Math.min(best, segmentDistance(ra.r[i], ra.r[i + 1], rb.r[j], rb.r[j + 1]));
          if (best === 0) return 0;
        }
      }
    }
  }
  return best;
}

function fireDistance(fa, fb) {
  const sa = shapeOf(fa), sb = shapeOf(fb);
  return polygonsDistance(sa.polygons, inPlane(sb, sa.plane));
}

const lonLatBox = (fire) => fire.pixels.reduce((b, p) => [Math.min(b[0], p.lon), Math.min(b[1], p.lat), Math.max(b[2], p.lon), Math.max(b[3], p.lat)], [Infinity, Infinity, -Infinity, -Infinity]);
// Cheap test before the exact one: the outlines reach at most half a pixel (187.5 m) beyond the hotspots.
function farApart(fa, fb) {
  const a = lonLatBox(fa), b = lonLatBox(fb), k = Math.cos(((a[1] + a[3] + b[1] + b[3]) / 4) * Math.PI / 180);
  const gapX = Math.max(0, a[0] - b[2], b[0] - a[2]) * M_LAT * k, gapY = Math.max(0, a[1] - b[3], b[1] - a[3]) * M_LAT;
  return Math.hypot(gapX, gapY) - 400 > TRACK.joinM;
}

// ---------- tracking ----------

export function newState() {
  return { fires: [], nextId: 1 };
}

/** Start (ms) of the 12 h step that holds a time (ms). */
export function stepStart(time) {
  if (!Number.isFinite(time)) throw new TypeError('not a valid time');
  return Math.floor((time - TRACK.stepOffsetMs) / TRACK.stepMs) * TRACK.stepMs + TRACK.stepOffsetMs;
}

/**
 * Whether these hotspots can be outlined as one fire: their number, and the size of the outline grid (about 110 km across).
 * Hotspots that would take a fire past this limit are followed as a second fire next to it, so nothing is lost and no other fire stops.
 */
export function fits(pixels, { maxPixels = TRACK.maxPixels, maxCells = MAX_CELLS } = {}) {
  if (pixels.length > maxPixels) return false;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const p of pixels) { w = Math.min(w, p.lon); e = Math.max(e, p.lon); s = Math.min(s, p.lat); n = Math.max(n, p.lat); }
  const kx = M_LAT * Math.cos((s <= 0 && n >= 0 ? 0 : Math.min(Math.abs(s), Math.abs(n))) * Math.PI / 180); // widest of the box
  const cells = (m) => (m + 2 * PIXEL_HALF_M) / CELL_M + 8;
  return cells((e - w) * kx) * cells((n - s) * M_LAT) <= maxCells;
}

const isActive = (fire, now) => fire.valid && now - fire.tEnd <= TRACK.activeMs;

function checkState(state) {
  if (!state || !Array.isArray(state.fires) || !Number.isInteger(state.nextId) || state.nextId < 1) throw new TypeError('bad tracking state');
}

function makeFire(id, pixels, step) {
  return { id, pixels: pixels.map((p) => ({ ...p, step })), tStart: step, tEnd: step, valid: true, reason: null, mergedInto: null };
}

/**
 * One time step (a 12 h window; `step` = its start in ms). hotspots: [{ lon, lat, time, frp?, confidence? }] of that window.
 * Returns a new state (the old one is not changed). Steps must be given in time order. `limits` can only be used to tighten `fits`.
 * `sites` (from parseStaticSites): a group of hotspots that ALL lie on known permanent heat sources neither starts nor feeds a fire;
 * one hotspot of the group outside them is enough to keep the whole group, so that a wildfire next to a factory is followed.
 */
export function trackStep(state, hotspots, step, { sites = [], ...limits } = {}) {
  const room = (px) => fits(px) && fits(px, limits);
  checkState(state);
  if (!Number.isFinite(step)) throw new TypeError('step must be a time in ms');
  const last = state.fires.reduce((m, f) => Math.max(m, f.tEnd), -Infinity);
  if (step < last) throw new RangeError('steps must come in time order');
  const pixels = cleanHotspots(hotspots);
  let fires = state.fires.slice();
  let nextId = state.nextId;
  const touched = new Set();
  for (const group of clusters(pixels, TRACK.joinM)) {
    if (sites.length && group.every((i) => siteAt(sites, pixels[i]))) continue;
    const cluster = makeFire(0, group.map((i) => pixels[i]), step);
    if (!room(cluster.pixels)) { // one step alone is past the limit: kept in the list with its reason, not outlined
      fires.push({ ...makeFire(nextId, cluster.pixels, step), valid: false, reason: 'too-large' });
      nextId += 1;
      continue;
    }
    let best = null;
    fires.forEach((f, k) => {
      if (!isActive(f, step) || farApart(f, cluster)) return;
      const d = fireDistance(f, cluster);
      if (d < TRACK.joinM && (best === null || d < best.d) && room([...f.pixels, ...cluster.pixels])) best = { k, d };
    });
    if (best) {
      const f = fires[best.k];
      fires[best.k] = { ...f, pixels: [...f.pixels, ...cluster.pixels], tEnd: step };
      touched.add(f.id);
    } else {
      fires.push(makeFire(nextId, group.map((i) => pixels[i]), step));
      touched.add(nextId);
      nextId += 1;
    }
  }
  // fires that have grown together are one fire: the younger (higher id) goes into the older
  for (let changed = true; changed;) {
    changed = false;
    const live = fires.map((f, k) => k).filter((k) => isActive(fires[k], step));
    search: for (const a of live) {
      for (const b of live) {
        if (fires[a].id >= fires[b].id || !(touched.has(fires[a].id) || touched.has(fires[b].id)) || farApart(fires[a], fires[b])) continue;
        if (room([...fires[a].pixels, ...fires[b].pixels]) && fireDistance(fires[a], fires[b]) < TRACK.joinM) {
          const target = fires[a], source = fires[b];
          fires[a] = { ...target, pixels: [...target.pixels, ...source.pixels], tStart: Math.min(target.tStart, source.tStart), tEnd: Math.max(target.tEnd, source.tEnd) };
          fires[b] = { ...source, pixels: [], valid: false, reason: 'merged', mergedInto: target.id };
          touched.add(target.id);
          changed = true;
          break search;
        }
      }
    }
  }
  // a small fire that keeps showing the same hotspots is not a fire
  fires = fires.map((f) => {
    if (!f.valid || !touched.has(f.id)) return f;
    const s = shapeOf(f);
    return s.areaM2 < TRACK.staticAreaM2 && f.pixels.length / (s.areaM2 / 1e6) > TRACK.staticPerKm2 ? { ...f, valid: false, reason: 'static' } : f;
  });
  return { fires, nextId };
}

/** Groups hotspots into 12 h steps (06 and 18 UTC) and runs them in time order from an empty state. Returns the final state. */
export function trackAll(hotspots, state = newState(), options = {}) {
  if (!Array.isArray(hotspots)) throw new TypeError('hotspots must be a list');
  const windows = new Map();
  for (const h of hotspots) {
    if (h === null || typeof h !== 'object' || !Number.isFinite(h.time)) throw new TypeError('a hotspot has no valid time');
    const key = stepStart(h.time);
    if (windows.has(key)) windows.get(key).push(h); else windows.set(key, [h]);
  }
  let s = state;
  for (const key of [...windows.keys()].sort((a, b) => a - b)) s = trackStep(s, windows.get(key), key, options);
  return s;
}

// ---------- results ----------

const round5 = (v) => Math.round(v * 1e5) / 1e5;

const filledShapes = new WeakMap();

/**
 * The outline with its gaps filled. A gap is ground wholly enclosed by the outline of one fire where no satellite pass caught a hotspot:
 * mostly land the fire crossed between two passes. A bay open to the outside is never closed. A gap is left open when it is larger
 * than TRACK.fillMaxM2 or TRACK.fillMaxShare, or when a hotspot of the latest step is inside it or within TRACK.frontM of its edge
 * (fire may still be burning into ground that has not burned). The paper does not say how it treats gaps: this rule is Argus's own.
 */
function filledShape(fire) {
  let r = filledShapes.get(fire);
  if (r) return r;
  const s = shapeOf(fire);
  const fresh = fire.pixels.filter((p) => p.step === fire.tEnd).map((p) => [s.plane.x(p.lon), s.plane.y(p.lat)]);
  let filledM2 = 0, perimeterM = s.perimeterM;
  const polygons = s.polygons.map(([outer, ...holes]) => {
    const most = Math.min(TRACK.fillMaxM2, TRACK.fillMaxShare * ringArea(outer));
    return [outer, ...holes.filter((h) => {
      const area = Math.abs(ringArea(h));
      if (area > most) return true;
      if (fresh.some((c) => pointInRing(h, c[0], c[1]) || h.some((q, i) => i > 0 && pointSegment(c, h[i - 1], q) <= TRACK.frontM))) return true;
      filledM2 += area;
      perimeterM -= ringLength(h);
      return false;
    })];
  });
  r = { plane: s.plane, polygons, areaM2: s.areaM2 + filledM2, filledM2, perimeterM };
  filledShapes.set(fire, r);
  return r;
}

const shapeFor = (fire, fill) => (fill ? filledShape(fire) : shapeOf(fire));

/** The outline as GeoJSON geometry (MultiPolygon, longitude and latitude), or null for a fire that is invalid. fill: false keeps every gap. */
export function fireOutline(fire, { fill = true } = {}) {
  if (!fire || !fire.valid || !fire.pixels.length) return null;
  const s = shapeFor(fire, fill);
  return {
    type: 'MultiPolygon',
    coordinates: s.polygons.map((poly) => poly.map((ring) => ring.map(([x, y]) => [round5(s.plane.lon(x)), round5(s.plane.lat(y))]))),
  };
}

/** The active front: the outline within 500 m of the hotspots of the fire's latest step. GeoJSON MultiLineString, or null when there is none. */
export function fireFront(fire) {
  if (!fire || !fire.valid || !fire.pixels.length) return null;
  const s = shapeOf(fire);
  const centres = fire.pixels.filter((p) => p.step === fire.tEnd).map((p) => [s.plane.x(p.lon), s.plane.y(p.lat)]);
  const r = TRACK.frontM;
  const lines = [];
  for (const poly of s.polygons) {
    for (const ring of poly) {
      const pieces = [];
      let cur = null;
      for (let i = 0; i + 1 < ring.length; i++) {
        const p = ring[i], q = ring[i + 1], dx = q[0] - p[0], dy = q[1] - p[1], a = dx * dx + dy * dy;
        const spans = [];
        if (a > 0) {
          for (const c of centres) {
            const b = 2 * (dx * (p[0] - c[0]) + dy * (p[1] - c[1])), cc = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 - r * r, disc = b * b - 4 * a * cc;
            if (disc < 0) continue;
            const t0 = Math.max(0, (-b - Math.sqrt(disc)) / (2 * a)), t1 = Math.min(1, (-b + Math.sqrt(disc)) / (2 * a));
            if (t0 <= t1) spans.push([t0, t1]);
          }
        }
        spans.sort((u, v) => u[0] - v[0]);
        const merged = [];
        for (const sp of spans) {
          if (merged.length && sp[0] <= merged[merged.length - 1][1]) merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], sp[1]);
          else merged.push([...sp]);
        }
        for (const [t0, t1] of merged) {
          const start = [p[0] + dx * t0, p[1] + dy * t0], end = [p[0] + dx * t1, p[1] + dy * t1];
          if (cur && t0 === 0) cur.push(end); else { if (cur) pieces.push(cur); cur = [start, end]; }
          if (t1 < 1) { pieces.push(cur); cur = null; }
        }
        if (cur && !(merged.length && merged[merged.length - 1][1] === 1)) { pieces.push(cur); cur = null; }
      }
      if (cur) pieces.push(cur);
      lines.push(...pieces);
    }
  }
  const out = lines.filter((l) => l.length >= 2).map((l) => l.map(([x, y]) => [round5(s.plane.lon(x)), round5(s.plane.lat(y))]));
  return out.length ? { type: 'MultiLineString', coordinates: out } : null;
}

/** Numbers of one fire at time `now` (ms): { id, active, tStart, tEnd, durationH, pixels, areaKm2, filledKm2 (the part
 * of areaKm2 that is filled gaps, without any hotspot), perimeterKm, newPixels, meanFrp }. */
export function fireProperties(fire, now, { fill = true } = {}) {
  if (!fire || !fire.valid) throw new TypeError('not a valid fire');
  const s = shapeFor(fire, fill);
  const fresh = fire.pixels.filter((p) => p.step === fire.tEnd);
  const frps = fresh.map((p) => p.frp).filter(Number.isFinite);
  return {
    id: fire.id, active: isActive(fire, now), tStart: fire.tStart, tEnd: fire.tEnd, durationH: (fire.tEnd - fire.tStart) / 3600000,
    pixels: fire.pixels.length, areaKm2: s.areaM2 / 1e6, filledKm2: (s.filledM2 ?? 0) / 1e6, perimeterKm: s.perimeterM / 1e3, newPixels: fresh.length,
    meanFrp: frps.length ? frps.reduce((a, b) => a + b, 0) / frps.length : null,
  };
}
