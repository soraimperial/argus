// Weather maps drawn from global model fields (ECMWF; GFS where a map says so): which fields each map needs, its colours, and the drawing as plain numbers
// (picture, lines, arrows, centres). Pure: no page, no network. Downloads: synoptic-load.js; the map on screen: synoptic-view.js.
import { cHaines } from './chaines.js';
import { saturationVapourPressure } from './hdw.js';

export const STEP_HOURS = 6;
export const LAST_STEP = 240; // the 00 and 12 UTC runs go on to 360 hours

const KMH = 3.6, KNOT = 1.943844; // from m/s
const speed = (u, v) => Math.sqrt(u * u + v * v);

/** Relative humidity (%) from temperature and dew point in kelvin, over water. NaN outside the range of the formula. */
export function humidity(tK, tdK) {
  const e = saturationVapourPressure(tdK - 273.15), es = saturationVapourPressure(tK - 273.15);
  return e === null || es === null ? NaN : Math.min(100, (100 * e) / es);
}

/** Dew point (degrees C) from specific humidity (kg/kg) and pressure (hPa): the vapour pressure formula of hdw.js turned round. */
export function dewPoint(q, p) {
  const e = Math.max(1e-3, (q * p) / (0.622 + 0.378 * q)), x = Math.log(e / 6.112);
  return (243.12 * x) / (17.62 - x);
}

const range = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** One colour per band, blended between stops [[value, '#rrggbb'], ...]: the band below the first limit, between limits, above the last. */
export function ramp(limits, stops) {
  const at = (x) => {
    if (x <= stops[0][0]) return rgb(stops[0][1]);
    for (let i = 1; i < stops.length; i++) {
      const [b, cb] = stops[i], [a, ca] = stops[i - 1];
      if (x <= b) { const f = (x - a) / (b - a), A = rgb(ca), B = rgb(cb); return A.map((c, k) => Math.round(c + f * (B[k] - c))); }
    }
    return rgb(stops[stops.length - 1][1]);
  };
  return [at(limits[0]), ...limits.slice(1).map((l, i) => at((l + limits[i]) / 2)), at(limits[limits.length - 1])];
}

const HEIGHT = range(496, 600, 4);
const WARM = range(-24, 34, 2);
const MOIST = range(10, 90, 10);
const JET = range(100, 300, 20);
const WIND = [10, 20, 30, 40, 50, 60, 70, 80, 100, 120];
const CAPE = [25, 50, 100, 300, 500, 700, 1000, 1300, 1600, 2000, 3000];
const SHEAR = range(20, 100, 5);
const MOIST_COLOURS = ramp(MOIST, [[10, '#7f3b08'], [30, '#e08214'], [50, '#f7f0d8'], [70, '#7fbfb0'], [90, '#01665e']]);
const WIND_STOPS = [[10, '#ffffcc'], [30, '#fecc5c'], [50, '#fd8d3c'], [70, '#e31a1c'], [100, '#800026'], [120, '#4a0033']];
const CAPE_COLOURS = [null, ...ramp(CAPE, [[25, '#e3e1da'], [75, '#ffffb2'], [300, '#fee06a'], [700, '#fd8d3c'], [1300, '#e31a1c'], [2000, '#99002f'], [3000, '#6a0f8e']]).slice(1)];

const SEA_LEVEL = { fields: ['msl'], calc: (p) => p / 100, levels: range(920, 1080, 4), bold: 20, centres: true };
const SHEAR_FIELDS = ['u500', 'v500', '10u', '10v'];
const shearKnots = (u, v, u0, v0) => KNOT * speed(u - u0, v - v0);

// fields: names of ecmwfField(). shade: bands of colour (null = nothing drawn). lines: contour lines. arrows: [u, v, colour].
// numbers: values written on the map where `show` says so. model: 'gfs' when it is not ECMWF.
export const MAPS = Object.freeze({
  z500: { shade: { fields: ['gh500'], calc: (z) => z / 10, limits: HEIGHT, unit: 'dam', every: 4,
    colours: ramp(HEIGHT, [[496, '#3b0f70'], [520, '#3a5fb0'], [544, '#8fc3dd'], [560, '#f3f0dc'], [576, '#f6b15e'], [588, '#d7402b'], [600, '#7a0b1e']]) }, lines: SEA_LEVEL },
  t850: { shade: { fields: ['t850'], calc: (t) => t - 273.15, limits: WARM, unit: '°C', every: 4,
    colours: ramp(WARM, [[-24, '#3b0f70'], [-10, '#3a5fb0'], [0, '#a9d3e6'], [8, '#f3f0dc'], [16, '#f6b15e'], [24, '#d7402b'], [34, '#5c0616']]) }, arrows: [['u850', 'v850', '#111']] },
  rh700: { shade: { fields: ['r700'], calc: (r) => r, limits: MOIST, unit: '%', every: 1, colours: MOIST_COLOURS } },
  rh850: { shade: { fields: ['r850'], calc: (r) => r, limits: MOIST, unit: '%', every: 1, colours: MOIST_COLOURS } },
  jet: { shade: { fields: ['u300', 'v300'], calc: (u, v) => KMH * speed(u, v), limits: JET, unit: 'km/h', every: 2,
    colours: [null, ...ramp(JET, [[100, '#d5e8f5'], [160, '#6baed6'], [220, '#4a3fa0'], [300, '#c51b8a']]).slice(1)] }, arrows: [['u300', 'v300', '#111']] },
  wind: { shade: { fields: ['10u', '10v'], calc: (u, v) => KMH * speed(u, v), limits: WIND, unit: 'km/h', every: 1, colours: [null, ...ramp(WIND, WIND_STOPS).slice(1)] }, arrows: [['10u', '10v', '#111']] },
  rh2m: { shade: { fields: ['2t', '2d'], calc: humidity, limits: MOIST, unit: '%', every: 1, colours: MOIST_COLOURS } },
  cape: { shade: { fields: ['mucape'], calc: (c) => c, limits: CAPE, unit: 'J/kg', every: 1, colours: CAPE_COLOURS } },
  shear: { shade: { fields: SHEAR_FIELDS, calc: shearKnots, limits: SHEAR, unit: 'kt', every: 2,
    colours: [null, ...ramp(SHEAR, [[20, '#ffffcc'], [35, '#fecc5c'], [50, '#e8601c'], [65, '#a50f5e'], [80, '#5e3c99'], [100, '#7fd4e6']]).slice(1)] },
  lines: { fields: ['gh500'], calc: (z) => z / 10, levels: range(480, 600, 4), bold: 20 }, arrows: [['10u', '10v', '#111'], ['u500', 'v500', '#fff']] },
  // Both from GFS: the ECMWF open data hold no CIN, and the two numbers of one map must come from one model.
  capecin: { model: 'gfs', shade: { fields: ['gfs_cape'], calc: (c) => c, limits: CAPE, unit: 'J/kg', every: 1, colours: CAPE_COLOURS },
    numbers: { fields: ['gfs_cape', 'gfs_cin'], show: (cape, cin) => (cape >= 25 && cin <= -25 ? cin : null) } },
  // The classes of chaines.js: below 4, 4 to 8, 8 to 10, above 10.
  chaines: { shade: { fields: ['t850', 't700', 'q850'], calc: (t8, t7, q) => cHaines(t8 - 273.15, t7 - 273.15, dewPoint(q, 850)), limits: [4, 8, 10], unit: '', top: '14', every: 1,
    colours: ['#66bd63', '#fee08b', '#f98e52', '#b2182b'].map(rgb) } },
});

/** The groups of the picker, in order. */
export const GROUPS = Object.freeze({ synoptic: ['z500', 't850', 'rh700', 'rh850', 'jet'], surface: ['wind', 'rh2m'], fire: ['cape', 'capecin', 'shear', 'chaines'] });

/** Every field a map needs, each once. */
export function fieldsOf(id) {
  if (!Object.hasOwn(MAPS, id)) throw new RangeError('unknown weather map');
  const m = MAPS[id];
  return [...new Set([...m.shade.fields, ...(m.lines?.fields ?? []), ...(m.numbers?.fields ?? []), ...(m.arrows ?? []).flatMap(([u, v]) => [u, v])])];
}

/** The model a map is drawn from. */
export const modelOf = (id) => MAPS[id].model ?? 'ecmwf';

/** 'gh500' -> { param: 'gh', level: '500' }; '10u', '2t', 'msl' and 'mucape' are surface fields (level null). */
export function ecmwfField(name) {
  const m = /^(gh|t|r|q|u|v)(\d{3})$/.exec(name);
  return m ? { param: m[1], level: m[2] } : { param: name, level: null };
}

/** A new field of the same grid, one calculation for each point. fields: { name: field of readField() }. */
export function combine(fields, names, calc) {
  const src = names.map((n) => fields[n]);
  for (const f of src) if (!f || f.nx !== src[0].nx || f.ny !== src[0].ny || f.west !== src[0].west || f.north !== src[0].north) throw new Error('the fields are not on one grid');
  const n = src[0].values.length, values = new Float32Array(n), [a, b, c, d] = src.map((f) => f.values);
  for (let i = 0; i < n; i++) values[i] = calc(a[i], b?.[i], c?.[i], d?.[i]) ?? NaN;
  return { ...src[0], values };
}

/** Value at a longitude and latitude, blended between the four points around it. The grid closes round the globe. */
export function sample(f, lon, lat) {
  const { nx, ny, values } = f;
  const x = (((lon - f.west) % 360) + 360) % 360 / f.dx, y = Math.min(ny - 1, Math.max(0, (f.north - lat) / f.dy));
  const i = Math.floor(x) % nx, j = Math.min(ny - 2, Math.floor(y)), fx = x - Math.floor(x), fy = y - j, i1 = (i + 1) % nx;
  const top = values[j * nx + i] * (1 - fx) + values[j * nx + i1] * fx, low = values[(j + 1) * nx + i] * (1 - fx) + values[(j + 1) * nx + i1] * fx;
  return top * (1 - fy) + low * fy;
}

const MAX_LAT = 85; // the web map ends there
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const mercLat = (y) => (Math.atan(Math.exp(y)) * 360) / Math.PI - 90;

/** The area to draw for what is on screen: a quarter more on every side, inside the web map. bounds and result: [west, south, east, north]. */
export function drawnArea([west, south, east, north]) {
  if (![west, south, east, north].every(Number.isFinite) || !(east > west) || !(north > south)) throw new RangeError('the area on screen is not valid');
  const px = (east - west) / 4, py = (north - south) / 4;
  let w = west - px, e = east + px;
  if (e - w > 360) { const mid = (w + e) / 2; w = mid - 180; e = mid + 180; }
  return [w, Math.max(-MAX_LAT, south - py), e, Math.min(MAX_LAT, north + py)];
}

/** The shaded picture of an area: { px (RGBA), width, height }, rows spaced as on the web map (Mercator). */
export function shadePicture(f, area, { limits, colours }, width = 900) {
  const [w, s, e, n] = area, top = mercY(n), low = mercY(s);
  const height = Math.max(2, Math.min(1400, Math.round((width * (top - low)) / (((e - w) * Math.PI) / 180))));
  const px = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const lat = mercLat(top - ((y + 0.5) / height) * (top - low));
    for (let x = 0; x < width; x++) {
      const v = sample(f, w + ((x + 0.5) / width) * (e - w), lat);
      if (Number.isNaN(v)) continue;
      let band = 0;
      while (band < limits.length && v >= limits[band]) band++;
      const c = colours[band];
      if (!c) continue;
      const k = 4 * (y * width + x);
      px[k] = c[0]; px[k + 1] = c[1]; px[k + 2] = c[2]; px[k + 3] = 255;
    }
  }
  return { px, width, height };
}

/**
 * The field's own points inside an area, thinned to at most `max` columns or rows; a thinned point is the mean of the
 * points around it, so that the lines stay smooth. { nx, ny, west, north, step (degrees), values }.
 */
export function windowOf(f, [w, s, e, n], max = 160) {
  const k = Math.max(1, Math.ceil(Math.max((e - w) / f.dx, (n - s) / f.dy) / max)), step = k * f.dx, r = k >> 1;
  const i0 = Math.floor((w - f.west) / f.dx), j0 = Math.max(0, Math.floor((f.north - n) / f.dy));
  const nx = Math.ceil((e - w) / step) + 1, ny = Math.min(Math.ceil((n - s) / step) + 1, Math.floor((f.ny - 1 - j0) / k) + 1);
  const values = new Float32Array(nx * ny);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    let sum = 0, count = 0;
    for (let dy = -r; dy <= r; dy++) {
      const j = j0 + y * k + dy;
      if (j < 0 || j >= f.ny) continue;
      for (let dx = -r; dx <= r; dx++) { sum += f.values[j * f.nx + ((((i0 + x * k + dx) % f.nx) + f.nx) % f.nx)]; count++; }
    }
    values[y * nx + x] = sum / count;
  }
  return { nx, ny, west: f.west + i0 * f.dx, north: f.north - j0 * f.dy, step, values };
}

/** Contour lines of one level through a window (marching squares), joined: [[[lon, lat], ...], ...]. */
export function isolines(g, level) {
  const { nx, ny, values: z } = g;
  const links = new Map(), points = new Map(); // crossing of a grid edge -> its neighbours, its place
  const place = (a, b) => { // a, b: indexes of two neighbour points, a first
    const key = 2 * a + (b === a + 1 ? 0 : 1);
    if (!points.has(key)) {
      const t = (level - z[a]) / (z[b] - z[a]), x = a % nx, y = (a - x) / nx;
      points.set(key, [g.west + (x + (b === a + 1 ? t : 0)) * g.step, g.north - (y + (b === a + 1 ? 0 : t)) * g.step]);
    }
    return key;
  };
  const join = (p, q) => { for (const [a, b] of [[p, q], [q, p]]) { if (links.has(a)) links.get(a).push(b); else links.set(a, [b]); } };
  for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    const a = y * nx + x, b = a + 1, c = a + nx, d = c + 1;
    const A = z[a] >= level, B = z[b] >= level, C = z[c] >= level, D = z[d] >= level;
    if (A === B && B === C && C === D) continue;
    if (![a, b, c, d].every((i) => Number.isFinite(z[i]))) continue;
    const cut = [];
    if (A !== B) cut.push(place(a, b));
    if (B !== D) cut.push(place(b, d));
    if (C !== D) cut.push(place(c, d));
    if (A !== C) cut.push(place(a, c));
    if (cut.length === 2) join(cut[0], cut[1]);
    else if (((z[a] + z[b] + z[c] + z[d]) / 4 >= level) === A) { join(cut[0], cut[1]); join(cut[2], cut[3]); } // a and d are joined through the middle
    else { join(cut[0], cut[3]); join(cut[1], cut[2]); }
  }
  const seen = new Set(), out = [];
  const walk = (from) => {
    const line = [points.get(from)];
    seen.add(from);
    for (let at = from; ;) {
      const next = links.get(at).find((k) => !seen.has(k));
      if (next === undefined) { if (line.length > 2 && links.get(at).includes(from)) line.push(line[0]); break; }
      seen.add(next); line.push(points.get(next)); at = next;
    }
    if (line.length > 1) out.push(line);
  };
  for (const [k, l] of links) if (l.length === 1 && !seen.has(k)) walk(k); // open lines from their ends
  for (const k of links.keys()) if (!seen.has(k)) walk(k); // closed ones
  return out;
}

/** Highs and lows of a window: [{ lon, lat, value, high }], points that beat every other within `reach` degrees. */
export function centres(g, reach = 5) {
  const r = Math.round(reach / g.step), out = [];
  if (r < 1) return out;
  for (let y = r; y < g.ny - r; y++) for (let x = r; x < g.nx - r; x++) {
    const v = g.values[y * g.nx + x];
    let high = true, low = true;
    for (let dy = -r; dy <= r && (high || low); dy++) for (let dx = -r; dx <= r; dx++) {
      if (!dx && !dy) continue;
      const o = g.values[(y + dy) * g.nx + x + dx], first = dy < 0 || (dy === 0 && dx < 0); // of two equal points the first one counts
      if (o > v || (o === v && first)) high = false;
      if (o < v || (o === v && first)) low = false;
    }
    if (high !== low) out.push({ lon: g.west + x * g.step, lat: g.north - y * g.step, value: v, high });
  }
  return out;
}

const SPACINGS = [0.25, 0.5, 1, 2, 2.5, 5, 10, 20];

/** Wind arrows over an area: lines from a point to where the air goes, all of one length (the colours tell the speed). */
export function arrows(u, v, [w, s, e, n], across = 16) {
  const gap = SPACINGS.find((d) => (e - w) / d <= across * 1.5) ?? 20, long = 0.6 * gap, out = [];
  for (let lat = Math.ceil(s / gap) * gap; lat <= n; lat += gap) for (let lon = Math.ceil(w / gap) * gap; lon <= e; lon += gap) {
    const a = sample(u, lon, lat), b = sample(v, lon, lat), size = speed(a, b);
    if (!(size > 0.5)) continue; // nearly calm: no direction to show
    const dx = a / size, dy = b / size, shrink = Math.cos((lat * Math.PI) / 180); // keeps the angle on the web map
    const at = (f, side) => [lon + long * (f * dx - side * dy), lat + long * (f * dy + side * dx) * shrink];
    out.push([[lon, lat], at(1, 0)], [at(0.68, 0.18), at(1, 0), at(0.68, -0.18)]);
  }
  return out;
}

/** Values written on the map: [{ lon, lat, text }], the lowest value `show` gives in each square. numbers: of MAPS, with its fields. */
export function numbers({ fields, show }, [w, s, e, n], across = 18) {
  const gap = SPACINGS.find((d) => (e - w) / d <= across * 1.5) ?? 20, out = [];
  for (let lat = Math.ceil(s / gap) * gap; lat <= n; lat += gap) for (let lon = Math.ceil(w / gap) * gap; lon <= e; lon += gap) {
    const n1 = Math.min(6, Math.round(gap / fields[0].dx)) || 1; // points looked at along each side of the square
    let best = null;
    for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
      const x = lon + (i * gap) / n1, y = lat + (j * gap) / n1, value = show(...fields.map((f) => sample(f, x, y)));
      if (value !== null && (!best || value < best.value)) best = { lon: x, lat: y, value };
    }
    if (best) out.push({ lon: best.lon, lat: best.lat, text: String(Math.round(best.value)) });
  }
  return out;
}

/** Everything drawn for a map over the area on screen, from its downloaded fields. */
export function prepare(id, fields) {
  const m = MAPS[id];
  const shade = combine(fields, m.shade.fields, m.shade.calc);
  const line = m.lines ? combine(fields, m.lines.fields, m.lines.calc) : null;
  return { id, shade, line, numbers: m.numbers ? { fields: m.numbers.fields.map((n) => fields[n]), show: m.numbers.show } : null, arrows: (m.arrows ?? []).map(([u, v, colour]) => ({ u: fields[u], v: fields[v], colour })) };
}
