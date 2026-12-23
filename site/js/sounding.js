// The air above one point: temperature, dew point and wind at the pressure levels of one model (Open-Meteo), and what
// follows from them. Pure calculation and one request; drawing in sounding-chart.js. Equations and sources: WEATHER.md 5.4.
import { fetchJson } from './net.js';

const BASE = 'https://api.open-meteo.com/v1/forecast';
// Not ECMWF: its free data have only 3 or 4 levels in the lowest 3000 m, too few for a sounding.
export const SOUNDING_MODELS = ['ncep_gfs_seamless', 'dwd_icon_seamless'];
export const cleanSoundingModel = (m) => (SOUNDING_MODELS.includes(m) ? m : 'dwd_icon_seamless');
const LEVELS = [1000, 975, 950, 925, 900, 850, 800, 750, 700, 650, 600, 550, 500, 450, 400, 350, 300, 250, 200, 150, 100]; // hPa; no model has all, the absent ones come empty
const SURFACE = ['surface_pressure', 'temperature_2m', 'dew_point_2m', 'wind_speed_10m', 'wind_direction_10m'];
const UPPER = ['temperature', 'dew_point', 'wind_speed', 'wind_direction', 'geopotential_height'];

const K = 273.15, RD = 287.05, CP = 1004.7, LV = 2.501e6, EPS = 0.622, G = 9.80665; // SI units; latent heat at 0 °C
const KAPPA = 0.2854; // Bolton (1980)
const LOW_M = 3000; // the "low levels" of the reading, metres above ground
const STEP = 0.005; // step of the ascent in ln p
export const DRY_RATE = (1000 * G) / CP; // °C/km

export function soundingUrl(lat, lon, model, days = 7) {
  if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) throw new RangeError('point outside the map');
  if (!SOUNDING_MODELS.includes(model)) throw new RangeError('unknown model');
  if (!Number.isInteger(days) || days < 1 || days > 7) throw new RangeError('forecast days must be 1 to 7');
  const u = new URL(BASE);
  u.searchParams.set('latitude', lat.toFixed(4));
  u.searchParams.set('longitude', lon.toFixed(4));
  u.searchParams.set('hourly', [...SURFACE, ...LEVELS.flatMap((p) => UPPER.map((v) => `${v}_${p}hPa`))].join(','));
  u.searchParams.set('models', model);
  u.searchParams.set('wind_speed_unit', 'kmh');
  u.searchParams.set('timeformat', 'unixtime');
  u.searchParams.set('timezone', 'GMT');
  u.searchParams.set('forecast_days', String(days));
  return u.href;
}

const within = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi;

/** One point of a profile, or null when its temperature, dew point or height cannot be used. A bad wind only leaves the wind out. */
function node(p, t, td, speed, dir, z) {
  if (!within(p, 50, 1100) || !within(t, -110, 60) || !within(td, -150, t + 0.5) || !within(z, -500, 40000)) return null;
  const wind = within(speed, 0, 500) && within(dir, 0, 360);
  return { p, t, td: Math.min(td, t), z, speed: wind ? speed : null, dir: wind ? dir : null };
}

/**
 * Checks an answer. Returns { time (ms), model, profiles: [profile or null for each hour] }; a profile is a list from the ground up
 * [{ p hPa, t °C, td °C, z m above sea level, speed km/h, dir ° }], first the ground (2 m and 10 m values). Levels under the ground are left out.
 * An hour without ground values or with fewer than 5 levels above it is null. Throws when no hour is left.
 */
export function parseSounding(json, model) {
  const h = json?.hourly;
  if (!h || !Array.isArray(h.time) || !h.time.length || !h.time.every(Number.isFinite)) throw new Error('sounding answer has no hourly data');
  if (!within(json.elevation, -500, 9000)) throw new Error('sounding answer has no height of the ground');
  const at = (name, i) => (Array.isArray(h[name]) && h[name].length === h.time.length ? h[name][i] : null);
  const profiles = h.time.map((_, i) => {
    const ground = node(...SURFACE.map((v) => at(v, i)), json.elevation);
    if (!ground) return null;
    const above = LEVELS.map((p) => node(p, ...UPPER.map((v) => at(`${v}_${p}hPa`, i)))).filter((n) => n && n.p < ground.p && n.z > ground.z);
    const list = [ground];
    for (const n of above) if (n.z > list.at(-1).z) list.push(n);
    return list.length > 5 ? list : null;
  });
  if (!profiles.some(Boolean)) throw new Error('sounding answer has no usable hour');
  return { time: h.time.map((t) => t * 1000), model, profiles };
}

export async function getSounding(lat, lon, model, { signal } = {}) {
  return parseSounding(await fetchJson(soundingUrl(lat, lon, model), { signal, timeoutMs: 30000, maxBytes: 3_000_000 }), model);
}

// ---------- moist air ----------

/** Vapour pressure (hPa) of saturated air over water at t °C: the WMO formula of hdw.js, used below -45 °C too, where it hardly matters. */
export const vapour = (t) => 6.112 * Math.exp((17.62 * t) / (243.12 + t));
/** Mixing ratio (kg/kg) from pressure and dew point. */
export const mixingRatio = (p, td) => { const e = Math.min(vapour(td), p / 2); return (EPS * e) / (p - e); };
/** Dew point (°C) of air with mixing ratio r at pressure p. */
export const dewPointOf = (p, r) => { const x = Math.log((p * r) / (EPS + r) / 6.112); return (243.12 * x) / (17.62 - x); };
export const relativeHumidity = (t, td) => (100 * vapour(td)) / vapour(t);
/** Temperature °C -> potential temperature K, and back. */
export const theta = (t, p) => (t + K) * (1000 / p) ** KAPPA;
export const fromTheta = (th, p) => th * (p / 1000) ** KAPPA - K;
const virtual = (tK, r) => (tK * (1 + r / EPS)) / (1 + r);

/** The level where lifted air becomes saturated: { p, t }. Bolton (1980), eq. 15. */
export function condensation(p, t, td) {
  const T = t + K, D = Math.min(td, t) + K, tl = 56 + 1 / (1 / (D - 56) + Math.log(T / D) / 800);
  return { p: Math.min(p, p * (tl / T) ** (1 / KAPPA)), t: Math.min(t, tl - K) };
}

/** Equivalent potential temperature (K), Bolton (1980). */
export function thetaE(p, t, td) {
  const T = t + K, tl = condensation(p, t, td).t + K, r = mixingRatio(p, td), e = vapour(td);
  return T * (1000 / (p - e)) ** 0.28571 * (T / tl) ** (0.28 * r) * Math.exp((3036 / tl - 1.78) * r * (1 + 0.448 * r));
}

/** p dT/dp (K) of saturated rising air whose water falls out. Bakhshaii and Stull (2013). */
function moistSlope(tK, p) {
  const r = mixingRatio(p, tK - K);
  return (RD * tK + LV * r) / (CP + (LV * LV * r * EPS) / (RD * tK * tK));
}

/** Temperature (°C) of saturated air taken from p to p2 (Runge-Kutta in ln p). */
export function moistTo(t, p, p2) {
  const n = Math.max(1, Math.ceil(Math.abs(Math.log(p2 / p)) / 0.02)), h = Math.log(p2 / p) / n;
  let T = t + K;
  for (let i = 0; i < n; i++) {
    const q = p * Math.exp(i * h), mid = q * Math.exp(h / 2), end = q * Math.exp(h);
    const a = moistSlope(T, q), b = moistSlope(T + (a * h) / 2, mid), c = moistSlope(T + (b * h) / 2, mid), d = moistSlope(T + c * h, end);
    T += ((a + 2 * b + 2 * c + d) * h) / 6;
  }
  return T - K;
}

/** Cooling with height of saturated rising air, °C/km. */
export const moistRate = (t, p) => (1000 * G * moistSlope(t + K, p)) / (RD * (t + K));

// ---------- a profile ----------

/** Values of a profile at pressure p, straight lines in ln p between its points. Null outside it. */
export function valueAt(profile, p, key) {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1], b = profile[i];
    if (p <= a.p && p >= b.p) return a[key] + ((b[key] - a[key]) * Math.log(a.p / p)) / Math.log(a.p / b.p);
  }
  return null;
}

/**
 * Lifts the air of point `from` of a profile: dry to the condensation level, then saturated.
 * Returns { path: [[p, t]], lcl: { p, t, z }, lfc, el (pressure, or null when there is none), cape, cin (J/kg, cin <= 0, null without free ascent) }.
 * CAPE and CIN use the virtual temperature. lfc: lowest level at or above the condensation level where the air is lighter than what surrounds it;
 * el: highest level where it stops being lighter (null when that lies above the data).
 */
export function ascend(profile, from = 0) {
  const start = profile[from], top = profile.at(-1).p, th = theta(start.t, start.p), r0 = mixingRatio(start.p, start.td);
  const lcl = condensation(start.p, start.t, start.td), path = [], lift = [];
  const count = Math.ceil(Math.log(start.p / top) / STEP), h = Math.log(start.p / top) / count;
  let last = lcl;
  for (let i = 0; i <= count; i++) {
    const p = i === count ? top : start.p * Math.exp(-i * h);
    let t, r = r0;
    if (p >= lcl.p) t = fromTheta(th, p);
    else { t = moistTo(last.t, last.p, p); last = { p, t }; r = mixingRatio(p, t); }
    path.push([p, t]);
    const env = virtual(valueAt(profile, p, 't') + K, mixingRatio(p, valueAt(profile, p, 'td')));
    lift.push(virtual(t + K, r) - env);
  }
  const base = path.findIndex(([p], i) => p <= lcl.p && lift[i] > 0);
  const out = { path, lcl: { ...lcl, z: valueAt(profile, Math.max(top, lcl.p), 'z') }, lfc: null, el: null, cape: 0, cin: null };
  if (base < 0) return out;
  let end = path.length - 1;
  while (end > base && lift[end] <= 0) end--;
  out.lfc = path[base][0];
  out.el = end === path.length - 1 ? null : path[end][0];
  let up = 0, down = 0;
  for (let i = 1; i <= end; i++) {
    const area = (RD * h * (lift[i - 1] + lift[i])) / 2;
    if (i > base) up += Math.max(0, area); else down += Math.min(0, area);
  }
  out.cape = up;
  out.cin = down;
  return out;
}

/** Index of the point with the highest equivalent potential temperature in the lowest 300 hPa: the most unstable air. */
export function mostUnstable(profile) {
  let best = 0;
  profile.forEach((n, i) => { if (n.p >= profile[0].p - 300 && thetaE(n.p, n.t, n.td) > thetaE(profile[best].p, profile[best].t, profile[best].td)) best = i; });
  return best;
}

/** Height above ground (m) that dry air rising from the ground reaches before what surrounds it is lighter: the parcel method. 0 = no mixing. */
export function mixingHeight(profile) {
  const g = profile[0], th = (n) => virtual(theta(n.t, n.p), mixingRatio(n.p, n.td)), th0 = th(g);
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1], b = profile[i], ta = i === 1 ? th0 : th(a), tb = th(b);
    if (tb >= th0) return i === 1 || tb === ta ? (i === 1 ? 0 : a.z - g.z) : a.z + ((b.z - a.z) * (th0 - ta)) / (tb - ta) - g.z;
  }
  return profile.at(-1).z - g.z;
}

/** Layers of the lowest 3000 m where temperature rises with height by 0.5 °C or more: [{ from, to (m above ground), rise (°C) }]. */
export function inversions(profile) {
  const out = [], z0 = profile[0].z;
  for (let i = 0; i < profile.length - 1; i++) {
    if (!(profile[i + 1].t > profile[i].t) || profile[i].z - z0 > LOW_M) continue;
    let j = i + 1;
    while (j < profile.length - 1 && profile[j + 1].t > profile[j].t) j++;
    const rise = profile[j].t - profile[i].t;
    if (rise >= 0.5) out.push({ from: profile[i].z - z0, to: profile[j].z - z0, rise });
    i = j - 1;
  }
  return out;
}

/** Fall of temperature with height between two levels, °C/km, with the class of parcel theory: 'stable', 'conditional' or 'unstable'. */
export function lapse(profile, low, high) {
  const a = profile.find((n) => n.p === low), b = profile.find((n) => n.p === high);
  if (!a || !b) return null;
  const rate = (-1000 * (b.t - a.t)) / (b.z - a.z), wet = moistRate((a.t + b.t) / 2, Math.sqrt(low * high));
  return { rate, cls: rate > DRY_RATE ? 'unstable' : rate > wet ? 'conditional' : 'stable' };
}

/**
 * Strongest wind of the lowest 3000 m: { speed (km/h), dir, z (m above ground), jet }. jet: Bonner's first category, at least 12 m/s and at least
 * 6 m/s more than the weakest wind between it and 3000 m. Null without wind.
 */
export function lowWind(profile) {
  const low = profile.filter((n) => n.speed !== null && n.z - profile[0].z <= LOW_M);
  if (!low.length) return null;
  const m = low.reduce((a, b) => (b.speed > a.speed ? b : a));
  const least = Math.min(...low.filter((n) => n.z >= m.z).map((n) => n.speed));
  return { speed: m.speed, dir: m.dir, z: m.z - profile[0].z, jet: m.speed >= 12 * 3.6 && m.speed - least >= 6 * 3.6 };
}

/** Driest point of the lowest 3000 m above the ground: { rh, z (m above ground) }, or null. */
export function driest(profile) {
  const low = profile.slice(1).filter((n) => n.z - profile[0].z <= LOW_M);
  if (!low.length) return null;
  const n = low.reduce((a, b) => (relativeHumidity(b.t, b.td) < relativeHumidity(a.t, a.td) ? b : a));
  return { rh: relativeHumidity(n.t, n.td), z: n.z - profile[0].z };
}

/** Everything the page shows for one profile. */
export function analyse(profile) {
  const i = mostUnstable(profile), ground = ascend(profile);
  return { ground, levels: profile.slice(1).filter((n) => n.z - profile[0].z <= LOW_M).length, unstable: i === 0 ? ground : ascend(profile, i), unstableFrom: profile[i].z - profile[0].z, mixing: mixingHeight(profile), inversions: inversions(profile),
    low: lapse(profile, 850, 700), mid: lapse(profile, 700, 500), wind: lowWind(profile), dry: driest(profile) };
}
