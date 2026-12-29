// Crown fire in forest cells: do the crowns burn, how, and how fast (SPREAD_MODEL.md, section 8.1).
// Pure calculation, metric units: m, m/min, kW/m, kJ/m2, kg/m3.

import { surfaceFire, ellipseShape } from './rothermel.js';
import { windAt20ft } from './wind.js';

export class CrownError extends Error {
  constructor(detail) { super(`INVALID_INPUT: ${detail}`); this.name = 'CrownError'; this.code = 'INVALID_INPUT'; this.detail = detail; }
}
const invalid = (msg) => { throw new CrownError(msg); };
const num = (v, name, lo, hi) => { if (typeof v !== 'number' || !(v >= lo && v <= hi)) invalid(`${name} must be a number from ${lo} to ${hi}`); return v; };
const checkMode = (mode) => { if (mode !== 'reference' && mode !== 'argus') invalid('mode must be "reference" or "argus"'); };

export const FOLIAR_MOISTURE = 100; // %, Scott and Reinhardt (2001), examples
export const CANOPY_HEAT = 18000; // kJ/kg, Scott and Reinhardt (2001, eq. 22)
const CROWN_WAF = 0.4; // wind factor of fuel model 10 for crown fire (Finney 1998, eq. 24)
const ELLIPSE_WAF = 0.5; // share of the open wind that shapes a crown fire (Finney 1998, Elliptical Dimensions)
const KW_PER_BTU = 1.05505585 / 0.3048; // kW/m in 1 Btu/ft/s
const FT_PER_M = 1 / 0.3048;
const FT_PER_MIN_PER_KMH = 1000 / 60 * FT_PER_M;

// Plausibility ranges chosen for Argus, not published limits.
const density = (v) => num(v, 'canopyDensity', 0.001, 2);
const base = (v) => num(v, 'crownBase', 0, 60);

/** Surface intensity that sets the crowns alight, kW/m (Van Wagner 1977, eq. 4; Finney 1998, eq. 21). foliar: %. */
export function criticalIntensity(crownBase, foliar = FOLIAR_MOISTURE) {
  return Math.pow(0.010 * base(crownBase) * (460 + 25.9 * num(foliar, 'foliar', 20, 400)), 1.5);
}

/** Flame length in m of a surface fire, or of single burning trees (Byram 1959), from the intensity in kW/m. */
const byramFlame = (I) => (I > 0 ? 0.45 * Math.pow(I / KW_PER_BTU, 0.46) / FT_PER_M : 0);

/** Flame length in m of a fire running through the crowns (Thomas 1963, in Rothermel 1991, eq. 3), from the intensity in kW/m. */
export function crownFlame(intensity) {
  return 0.2 * Math.pow(num(intensity, 'intensity', 0, 1e8) / KW_PER_BTU, 2 / 3) / FT_PER_M;
}

/** Rate above which flames run from crown to crown, m/min (Van Wagner 1977, eq. 7; Finney 1998, eq. 22). */
export function criticalRate(canopyDensity) {
  return 3.0 / density(canopyDensity);
}

/** Active crown fire rate in conifers, m/min (Cruz et al. 2005, eq. 3). dead1h: fraction. */
export function coniferCrownRate({ wind10Kmh, dead1h, canopyDensity }) {
  const U = num(wind10Kmh, 'wind10Kmh', 0, 1000), M = 100 * num(dead1h, 'dead1h', 0, 5);
  return 11.02 * Math.pow(U, 0.90) * Math.pow(density(canopyDensity), 0.19) * Math.exp(-0.17 * M);
}

/**
 * Wind and slope joined for crown fire, with US fuel model 10 and a wind factor of 0.4.
 *   model10: FM10 from loadFuelModels. moisture: fractions, as in rothermel.js. slope: rise over run.
 *   windToUpslope: angle (deg) between the direction the wind blows towards and upslope.
 * Returns { rate10: head rate of model 10 (m/min), wind10Kmh: the 10 m wind that gives the same rate on level ground,
 *   direction: of fastest spread, degrees from upslope }.
 */
export function crownWind({ model10, moisture, wind10Kmh, slope = 0, windToUpslope = 0 }) {
  if (model10?.code !== 'FM10') invalid('model10 must be fuel model FM10');
  const wind = windAt20ft(num(wind10Kmh, 'wind10Kmh', 0, 1000)) * FT_PER_MIN_PER_KMH * CROWN_WAF;
  const f = surfaceFire({ model: model10, moisture, wind, slope, windToUpslope, mode: 'reference' });
  return { rate10: f.rateHead / FT_PER_M, wind10Kmh: f.effectiveWind / CROWN_WAF / FT_PER_MIN_PER_KMH * 1.15, direction: f.direction };
}

/**
 * Fastest rate of a fire in the crowns, at the head, m/min; null where the crowns have no rate of their own.
 *   reference: 3.34 times the rate of fuel model 10, all species (Rothermel 1991; Finney 1998, eq. 24).
 *   argus: Cruz et al. (2005) in conifers; null in eucalypt and other broadleaved forest, where the surface rate is kept.
 *   joined: from crownWind.
 */
export function crownHeadRate({ mode, conifer, joined, dead1h, canopyDensity }) {
  checkMode(mode);
  if (typeof conifer !== 'boolean') invalid('conifer must be true or false');
  if (mode === 'reference') return 3.34 * num(joined?.rate10, 'joined.rate10', 0, 1e6);
  return conifer ? coniferCrownRate({ wind10Kmh: joined?.wind10Kmh, dead1h, canopyDensity }) : null;
}

/**
 * Crown fire in one direction of spread.
 *   stand: { height, crownBase, canopyDensity }. surfaceRate and heatPerArea: of the surface fire in that direction.
 *   crownRate: from crownHeadRate, already reduced to that direction by the ellipse; null where there is none.
 * Returns { type: 'surface' | 'passive' | 'active', rate, intensity, heatPerArea (with the canopy burnt), flame (m), share (of the canopy burnt, 0 to 1),
 *   surfaceIntensity, criticalIntensity, criticalRate }.
 */
export function crownFire({ mode, stand, surfaceRate, heatPerArea, crownRate, foliar = FOLIAR_MOISTURE }) {
  checkMode(mode);
  if (!stand || typeof stand !== 'object') invalid('stand missing');
  const Rs = num(surfaceRate, 'surfaceRate', 0, 1e6), HA = num(heatPerArea, 'heatPerArea', 0, 1e7);
  if (crownRate !== null) num(crownRate, 'crownRate', 0, 1e6);
  else if (mode === 'reference') invalid('crownRate is needed in reference mode');
  const depth = num(stand.height, 'height', 0.1, 150) - base(stand.crownBase);
  if (!(depth > 0)) invalid('crownBase must be below the height of the stand');
  const I0 = criticalIntensity(stand.crownBase, foliar), Rac = criticalRate(stand.canopyDensity);
  const Is = HA * Rs / 60;
  const out = (type, rate, share) => {
    const heat = HA + CANOPY_HEAT * stand.canopyDensity * depth * share, intensity = heat * rate / 60;
    return { type, rate, share, intensity, heatPerArea: heat, flame: type === 'active' ? crownFlame(intensity) : byramFlame(intensity),
      surfaceIntensity: Is, criticalIntensity: I0, criticalRate: Rac };
  };
  if (!(Is > 0) || Is < I0) return out('surface', Rs, 0);

  // Share of the canopy burnt (Finney 1998, eqs. 25 and 26). R0: surface rate at the critical intensity.
  // Where R0 is not below the critical rate, the fire is past both limits at once: the whole canopy burns.
  const R0 = 60 * I0 / HA;
  const share = Rac > R0 ? 1 - Math.exp(Math.log(0.1) / (0.9 * (Rac - R0)) * Math.max(0, Rs - R0)) : 1;

  if (mode === 'argus') {
    const Rc = crownRate === null ? Rs : crownRate;
    return Rc >= Rac ? out('active', Math.max(Rs, Rc), 1) : out('passive', Rs, share);
  }
  const Rc = Rs + share * (crownRate - Rs); // Finney (1998, eq. 23)
  return Rc >= Rac ? out('active', Rc, share) : out('passive', Rs, share);
}

const norm360 = (d) => ((d % 360) + 360) % 360;

/**
 * What one forest cell needs for crownFire in every direction, for one hour of weather; null if even the head of its surface fire is too weak
 * to set the crowns alight.
 *   stand: { height, crownBase, canopyDensity, conifer }. surface: the cell's cellBehaviour result. moisture, wind10Kmh, windFromDeg, slope, aspectDeg:
 *   as given to cellBehaviour.
 * Returns { runs: can the fire run from crown to crown in some direction, head: fastest rate in the crowns (m/min) or null,
 *   bearing (degrees from north) and eccentricity of the ellipse of the crown fire }. Finney (1998): the direction comes from fuel model 10, the
 *   shape from half the open wind joined with the wind that equals the slope for the surface fuel.
 */
export function crownCell({ mode, stand, surface, model10, moisture, wind10Kmh, windFromDeg = 0, slope = 0, aspectDeg = 0 }) {
  checkMode(mode);
  if (surface.firelineIntensity < criticalIntensity(stand.crownBase)) return null;
  const Rac = criticalRate(stand.canopyDensity);
  if (mode === 'argus' && !stand.conifer) return { runs: surface.rateHead >= Rac, head: null, bearing: surface.bearing, eccentricity: 0 };
  const upslope = norm360(aspectDeg + 180), windToUpslope = norm360(windFromDeg + 180 - upslope);
  const joined = crownWind({ model10, moisture, wind10Kmh, slope, windToUpslope });
  const head = crownHeadRate({ mode, conifer: stand.conifer, joined, dead1h: moisture.h1, canopyDensity: stand.canopyDensity });
  const half = ELLIPSE_WAF * windAt20ft(wind10Kmh) * FT_PER_MIN_PER_KMH, w = windToUpslope * Math.PI / 180;
  const LB = ellipseShape(Math.hypot(surface.fire.slopeWind + half * Math.cos(w), half * Math.sin(w)));
  return { runs: Math.max(head, surface.rateHead) >= Rac, head, bearing: norm360(upslope + joined.direction), eccentricity: Math.sqrt(LB * LB - 1) / LB };
}
