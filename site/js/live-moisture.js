// Live fuel moisture of a run: a standard scenario, two values entered, or, for shrubs in Argus mode, worked out from the
// Drought Code at the place of the fire (SPREAD_MODEL.md, section 4.4). Pure: no page, no network.
import { scenarioMoisture } from './moisture.js';

export const LIVE_FROM_WEATHER = 'weather';
export const LIVE_BASE = 'L2'; // for what the weather does not give: grass, Reference mode, and shrubs when there is no Drought Code
// moisture (%) = dry + range * exp(-DC / scale). less, more: 5 % of the samples of new places were below, and 5 % above, the
// value by more than this. tested: Drought Codes the samples cover (5 to 95 %).
export const SHRUB_LINE = Object.freeze({ dry: 56.4, range: 78.9, scale: 400, less: 25, more: 30, tested: Object.freeze([260, 930]) });
// Live fuel moisture a person may enter, in percent.
export const OWN_LIVE = Object.freeze({ keys: Object.freeze(['herb', 'woody']), min: 30, max: 300 });

function invalid(msg) { throw new RangeError(msg); }

/** Two typed values as { herb, woody } in percent, or null if one is missing or out of range. Nothing is corrected. */
export function ownLive(typed) {
  if (!typed || typeof typed !== 'object') return null;
  const out = {};
  for (const k of OWN_LIVE.keys) {
    const v = typeof typed[k] === 'string' && typed[k].trim() !== '' ? Number(typed[k].trim().replace(',', '.')) : typed[k];
    if (typeof v !== 'number' || !(v >= OWN_LIVE.min && v <= OWN_LIVE.max)) return null;
    out[k] = v;
  }
  return out;
}

/** Moisture of live shrubs (%) for a Drought Code. */
export function shrubMoisture(dc) {
  if (typeof dc !== 'number' || !Number.isFinite(dc) || dc < 0) invalid('the Drought Code must be a number of 0 or more');
  return SHRUB_LINE.dry + SHRUB_LINE.range * Math.exp(-dc / SHRUB_LINE.scale);
}

/** The Drought Code of one hour (ms) in the rows of getFireWeather, or null if they do not hold it. */
export function droughtCodeAt(rows, time) {
  const row = Array.isArray(rows) ? rows.find((r) => r?.time === time) : null;
  return row && Number.isFinite(row.dc) && row.dc >= 0 ? row.dc : null;
}

/**
 * Live moisture of a run. mode: 'reference' or 'argus'; live: L1 to L4, { herb, woody } in percent, or LIVE_FROM_WEATHER;
 * dc: Drought Code of the first hour, or null. Returns { herb, woody } as fractions and notes: null for values that were
 * chosen, else { dc, woody, low, high, tested } in percent, with dc null when there was none and the scenario stands in.
 */
export function liveMoisture({ scenarios, mode, live, dc = null }) {
  if (live !== null && typeof live === 'object') {
    const own = ownLive(live) ?? invalid(`live fuel moisture must be from ${OWN_LIVE.min} to ${OWN_LIVE.max} percent`);
    return { herb: own.herb / 100, woody: own.woody / 100, notes: null };
  }
  const { herb, woody } = scenarioMoisture(scenarios, 'D2', live === LIVE_FROM_WEATHER ? LIVE_BASE : live);
  if (live !== LIVE_FROM_WEATHER || mode !== 'argus') return { herb, woody, notes: null };
  if (dc === null) return { herb, woody, notes: { dc: null, woody: woody * 100, low: null, high: null, tested: false } };
  const percent = shrubMoisture(dc), { less, more, tested } = SHRUB_LINE;
  return { herb, woody: percent / 100, notes: { dc, woody: percent, low: percent - less, high: percent + more, tested: dc >= tested[0] && dc <= tested[1] } };
}
