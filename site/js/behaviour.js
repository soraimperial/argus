// Fire behaviour of one grid cell: head rate, direction of fastest spread and ellipse shape,
// from fuel model, moisture, 10 m wind, canopy and terrain (SPREAD_MODEL.md, sections 5, 6, 7).
// Joins wind.js (midflame wind) and rothermel.js (surface fire). Metric in and out; the US units stay inside.

import { midflameWind } from './wind.js';
import { surfaceFire } from './rothermel.js';

export class BehaviourError extends Error {
  constructor(detail) { super(`INVALID_INPUT: ${detail}`); this.name = 'BehaviourError'; this.code = 'INVALID_INPUT'; this.detail = detail; }
}
const invalid = (msg) => { throw new BehaviourError(msg); };
const finite = (v, name) => { if (typeof v !== 'number' || !Number.isFinite(v)) invalid(`${name} must be a finite number`); return v; };

const FT_TO_M = 0.3048;
const BTU_TO_KJ = 1.05505585; // 1 Btu (International Table) = 1055.05585 J
const norm360 = (d) => ((d % 360) + 360) % 360;
const norm180 = (d) => { const x = norm360(d); return x > 180 ? x - 360 : x; };

/**
 * Behaviour of one cell.
 *   mode: 'reference' or 'argus'. model: from loadFuelModels. moisture: {h1,h10,h100,herb,woody} as fractions.
 *   wind10Kmh: 10 m wind speed, km/h. windFromDeg: compass bearing the wind comes from (as weather data gives it).
 *   slope: rise over run (tan, 0 and up, no upper limit). aspectDeg: compass bearing the slope faces (downhill direction); not needed when slope is 0.
 *   canopy, month, noTrees: as in wind.js midflameWind.
 * Returns rates in m/min, bearings in degrees clockwise from north (0 to 360):
 *   { rateHead, rateBack, rateFlank, bearing, eccentricity, lengthToBreadth, flameLength (m), firelineIntensity (kW/m),
 *     heatPerArea (kJ/m2), midflame (km/h), waf, wafSource, fire } where fire is the full surfaceFire result.
 */
export function cellBehaviour({ mode, model, moisture, wind10Kmh, windFromDeg = 0, slope = 0, aspectDeg = 0, canopy = null, month, noTrees }) {
  if (mode !== 'reference' && mode !== 'argus') invalid('mode must be "reference" or "argus"');
  finite(windFromDeg, 'windFromDeg');
  finite(aspectDeg, 'aspectDeg');
  if (typeof slope !== 'number' || !(slope >= 0 && Number.isFinite(slope))) invalid('slope must be a finite number from 0 (rise over run, no upper limit)');

  const mw = midflameWind({ mode, model, canopy, month, noTrees, wind10Kmh });
  const upslope = norm360(aspectDeg + 180);
  const windTo = norm360(windFromDeg + 180);
  const fire = surfaceFire({ model, moisture, wind: mw.midflame, slope, windToUpslope: norm180(windTo - upslope), mode });

  const LB = fire.lengthToBreadth;
  return {
    rateHead: fire.rateHead * FT_TO_M,
    rateBack: fire.rateBack * FT_TO_M,
    rateFlank: fire.rateFlank * FT_TO_M,
    bearing: norm360(upslope + fire.direction),
    eccentricity: Math.sqrt(LB * LB - 1) / LB,
    lengthToBreadth: LB,
    flameLength: fire.flameLength * FT_TO_M,
    firelineIntensity: fire.firelineIntensity * BTU_TO_KJ / FT_TO_M, // Btu/ft/s to kW/m
    heatPerArea: fire.heatPerArea * BTU_TO_KJ / (FT_TO_M * FT_TO_M), // Btu/ft2 to kJ/m2
    midflame: mw.midflame * FT_TO_M * 60 / 1000,
    waf: mw.waf,
    wafSource: mw.source,
    fire,
  };
}
