// Hot-Dry-Windy index (HDW), Srock et al. (2018), Atmosphere 9(7), 279, doi 10.3390/atmos9070279.
// HDW = highest wind speed x highest vapour pressure deficit (VPD, hPa) over the surface and the layer up to and
// including the first pressure level at or above 50 hPa over the surface (about 500 m). The VPD of each level is the
// one the air would have after being lowered dry-adiabatically to the surface. Units: wind m/s, VPD hPa, HDW hPa m/s.
//
// What the paper does not give, and what is used here instead:
// - Saturation vapour pressure over water: WMO Guide to Instruments and Methods of Observation (WMO-No. 8, 2024),
//   Annex 4.B, equation 4.B.1: e_w = 6.112 exp(17.62 t / (243.12 + t)) hPa, stated for -45 to 60 degrees C.
// - Lowering the air: Bolton (1980), Mon. Wea. Rev. 108, 1046-1053: potential temperature theta = T (1000/p)^k with
//   k = 0.2854 (1 - 0.28e-3 r) (eq. 7, r in g/kg), and e = p r / (622 + r) (eq. 16). The mixing ratio r is kept
//   constant while the air moves, so the temperature at the surface pressure follows from the same exponent.
// The daily value (highest of 12, 18 and 00 UTC) is taken by the caller, not here.

const T_MIN = -45; // degrees C, lower limit of the WMO formula
const T_MAX = 60;
const LAYER_HPA = 50;

/** Saturation vapour pressure over water in hPa, or null outside the range of the formula or for a non-number. */
export function saturationVapourPressure(tC) {
  if (!Number.isFinite(tC) || tC < T_MIN || tC > T_MAX) return null;
  return 6.112 * Math.exp((17.62 * tC) / (243.12 + tC));
}

function validLevel(l) {
  return l !== null && typeof l === 'object' && [l.p, l.t, l.td, l.wind].every(Number.isFinite) &&
    l.p > 0 && l.wind >= 0 && l.td <= l.t && saturationVapourPressure(l.t) !== null && saturationVapourPressure(l.td) !== null;
}

/**
 * VPD in hPa that the air of a level would have after being lowered dry-adiabatically to pressure p0.
 * level = {p (hPa), t (degrees C), td (dew point, degrees C)}. Returns null for a bad level, or when the result leaves
 * the range of the saturation formula.
 */
export function surfaceAdjustedVpd(level, p0) {
  if (!validLevel({ ...level, wind: 0 }) || !Number.isFinite(p0) || p0 <= 0) return null;
  const e = saturationVapourPressure(level.td);
  if (e >= level.p) return null;
  const r = (622 * e) / (level.p - e); // mixing ratio, g/kg (Bolton 16, solved for r)
  const kappa = 0.2854 * (1 - 0.28e-3 * r); // Bolton 7
  const t0 = (level.t + 273.15) * Math.pow(p0 / level.p, kappa) - 273.15;
  const es0 = saturationVapourPressure(t0);
  if (es0 === null) return null;
  const e0 = (p0 * r) / (622 + r);
  return Math.max(0, es0 - e0);
}

/**
 * HDW for one instant. surface = {p, t, td, wind} (2 m temperature and dew point, 10 m wind, surface pressure);
 * levels = pressure levels [{p, t, td, wind}, ...] in any order. Levels at or below the surface pressure are ignored.
 * Uses the surface and every level up to and including the first one at or above 50 hPa over the surface.
 * Returns {hdw, vpd, wind, levels} or null when an input in the layer is bad or the data do not reach 50 hPa up.
 */
export function hdw(surface, levels) {
  if (!validLevel(surface) || !Array.isArray(levels)) return null;
  const p0 = surface.p;
  const above = levels
    .filter((l) => l !== null && typeof l === 'object' && Number.isFinite(l.p) && l.p < p0)
    .sort((a, b) => b.p - a.p);
  const used = [surface];
  let reached = false;
  for (const l of above) {
    used.push(l);
    if (l.p <= p0 - LAYER_HPA) { reached = true; break; }
  }
  if (!reached) return null;
  let vpd = 0;
  let wind = 0;
  for (const l of used) {
    if (!validLevel(l)) return null;
    const v = surfaceAdjustedVpd(l, p0);
    if (v === null) return null;
    vpd = Math.max(vpd, v);
    wind = Math.max(wind, l.wind);
  }
  return { hdw: vpd * wind, vpd, wind, levels: used.length };
}
