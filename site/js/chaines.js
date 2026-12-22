// Continuous Haines index (C-Haines), the form IPMA uses for fire weather (scale 0 to 14).
// Formula as printed in Bugalho, L. (2018), Advances in Forest Fire Research, doi 10.14195/978-989-26-16-506_12
// (restating Mills and McCaw 2010, CAWCR Technical Report 20; the original report was not read).
// Inputs in degrees Celsius: temperature at 850 and 700 hPa, dew point at 850 hPa.

/** C-Haines from T850, T700 and the 850 hPa dew point. Returns a number from 0 up, or null when an input is not a number. */
export function cHaines(t850, t700, dp850) {
  if (![t850, t700, dp850].every(Number.isFinite)) return null;
  const ca = 0.5 * (t850 - t700) - 2;
  const depression = Math.min(t850 - dp850, 30); // a depression above 30 counts as 30
  let cb = 0.3333 * depression - 1;
  if (cb > 5) cb = 5 + (cb - 5) / 2;
  return Math.max(0, ca + cb);
}

/**
 * IPMA's classes (guide "Documentacao produtos fogos IPMA", section 3.5): below 4, 4 to 8, 8 to 10, above 10.
 * The table does not say where exactly 8 and 10 fall: here 8 is in "4 to 8" and 10 in "8 to 10", only above 10 is the top class.
 * Returns the end of a locale key (low, moderate, high, extreme), or null for a value that is not a number or is below 0.
 */
export function cHainesClass(value) {
  if (!Number.isFinite(value) || value < 0) return null;
  return value < 4 ? 'low' : value <= 8 ? 'moderate' : value <= 10 ? 'high' : 'extreme';
}
