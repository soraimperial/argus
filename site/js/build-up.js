// A new fire builds up to its full speed: R(t) = R (1 - e^(-a t)), t minutes after the ignition (SPREAD_MODEL.md, 9.6).
// McAlpine and Wakimoto (1991) and Forestry Canada (1992), as given by Finney (1998), eqs. 29 and 31. Pure calculation.

export const BUILD_UP = 0.115; // per minute, a fire from a point: 90 % of its full speed after 20 minutes

/** Share of the full speed, 0 to 1, t minutes after the ignition. */
export const speedShare = (t, a = BUILD_UP) => -Math.expm1(-a * t);

/** Minutes a fire at full speed would need for the distance that a new fire covers in its first t minutes. */
export const fullSpeedMinutes = (t, a = BUILD_UP) => t - speedShare(t, a) / a;

/** The inverse of fullSpeedMinutes: minutes after the ignition at which that distance is covered. */
export function realMinutes(s, a = BUILD_UP) {
  if (!(s > 0)) return 0;
  const q = a * s;
  if (q > 40) return s + 1 / a;
  if (q < 1e-9) return Math.sqrt(2 * q) / a;
  let u = q < 1 ? Math.sqrt(2 * q) : q + 1; // u + e^-u - 1 = q, by Newton's method
  for (let k = 0; k < 30; k++) {
    const step = (u + Math.expm1(-u) - q) / -Math.expm1(-u);
    u -= step;
    if (Math.abs(step) <= 1e-12 * u) break;
  }
  return u / a;
}

/** Minutes after the ignition at which the fire has this share of its full speed; Infinity from 1 up. */
export const minutesToShare = (share, a = BUILD_UP) => (share >= 1 ? Infinity : share <= 0 ? 0 : -Math.log1p(-share) / a);
