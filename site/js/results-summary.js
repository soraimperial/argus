// The few numbers that answer "how bad is this run" at the top of the results page, and the one line each card shows
// while it is folded. Only numbers here; results.js turns them into words.
import { burntAreaPerHour, perimeterMetres, summarise, intensityClass } from './simulation.js';

/**
 * r: the page's run result. fwi: null, or { status: 'loading' | 'failed' | 'ok', run: { peak: { fwi, cls } } | null }.
 * Returns { hours, mode, areaHa, edgeKm, rate, flame, intensity (each { mean, high, max } or null), intensityClass
 * ({ average, high } or null), wind: { min, max } in km/h, fwi: null | { status, peak: { fwi, cls } | null } }.
 */
export function resultSummary(r, fwi = null) {
  if (!r || typeof r !== 'object' || !r.T || !r.wind || !Number.isInteger(r.hours) || r.hours < 1) {
    throw new TypeError('not a run result');
  }
  const area = burntAreaPerHour(r.T, r.hours, r.cs);
  const intensity = summarise(r.intensity);
  // Reference mode holds the first hour's wind for the whole run, so that is the wind that drove every hour.
  const winds = Array.from({ length: r.hours }, (_, h) => r.wind.wind10Kmh[r.mode === 'reference' ? 0 : h]);
  return {
    hours: r.hours,
    mode: r.mode,
    areaHa: area[r.hours - 1],
    edgeKm: perimeterMetres(r.T, r.nx, r.ny, r.cs) / 1000,
    rate: summarise(r.rate),
    flame: summarise(r.flame),
    intensity,
    intensityClass: intensity ? { average: intensityClass(intensity.mean), high: intensityClass(intensity.high) } : null,
    wind: { min: Math.min(...winds), max: Math.max(...winds) },
    fwi: fwi && { status: fwi.status, peak: fwi.status === 'ok' && fwi.run ? { fwi: fwi.run.peak.fwi, cls: fwi.run.peak.cls } : null },
  };
}
