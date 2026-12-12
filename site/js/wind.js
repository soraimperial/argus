// Midflame wind: from the 10 m forecast wind to the wind at flame height (SPREAD_MODEL.md, section 5).
// US customary units: heights in ft. Equations: Andrews (2012, eqs. 8-12), after Albini and Baughman (1979).

export class WindError extends Error {
  constructor(detail) { super(`INVALID_INPUT: ${detail}`); this.name = 'WindError'; this.code = 'INVALID_INPUT'; this.detail = detail; }
}
const invalid = (msg) => { throw new WindError(msg); };
const num = (v, name, lo, hi) => { if (typeof v !== 'number' || !(v >= lo && v <= hi)) invalid(`${name} must be a number from ${lo} to ${hi}`); return v; };

/** Wind at 20 ft above the vegetation from the 10 m wind (section 5.1; Andrews 2012, p. 16). Same unit in and out. */
export function windAt20ft(wind10m) {
  return num(wind10m, 'wind10m', 0, 1000) / 1.15;
}

/** WAF for fuel with no overstory (eq. 8). depthFt: fuel bed depth. */
export function wafUnsheltered(depthFt) {
  const h = num(depthFt, 'depthFt', 0.01, 10);
  return 1.83 / Math.log((20 + 0.36 * h) / (0.13 * h));
}

// Canopy heights (ft) accepted by the sheltered form: a plausibility range chosen for Argus, not a limit published with eq. 12.
export const CANOPY_HEIGHT_FT = Object.freeze([1, 500]);

/** WAF for fuel under a canopy (eq. 12). canopyHeightFt: canopy height; f: crown fill portion (0 < f <= 1). */
export function wafSheltered(canopyHeightFt, f) {
  const h = num(canopyHeightFt, 'canopyHeightFt', CANOPY_HEIGHT_FT[0], CANOPY_HEIGHT_FT[1]);
  if (typeof f !== 'number' || !(f > 0 && f <= 1)) invalid('f must be a number above 0 and up to 1');
  return 0.555 / (Math.sqrt(f * h) * Math.log((20 + 0.36 * h) / (0.13 * h)));
}

export const CANOPY_RULES = ['behaveplus', 'farsite'];
const checkRule = (rule) => { if (!CANOPY_RULES.includes(rule)) invalid('rule must be "behaveplus" or "farsite"'); };

/**
 * Crown fill portion f of the canopy layer.
 * behaveplus: f = CR * CC/3 (eqs. 9, 10). farsite (and FlamMap): f = CC * pi/12, crown ratio not used (Andrews 2012, pp. 11, 31).
 * coverPercent: canopy cover, 0-100. crownRatio: 0-1 (default 1).
 */
export function crownFill(rule, coverPercent, crownRatio = 1) {
  checkRule(rule);
  const cc = num(coverPercent, 'coverPercent', 0, 100) / 100;
  const cr = num(crownRatio, 'crownRatio', 0, 1);
  return rule === 'farsite' ? cc * Math.PI / 12 : cr * cc / 3;
}

/**
 * Wind adjustment factor for one cell by one published rule.
 * rule: 'behaveplus' (sheltered form only if f > 0.05) or 'farsite' (sheltered form whenever cover > 0, as FARSITE and FlamMap).
 * depthFt: fuel bed depth. canopy: null (no canopy data: treated as open) or { coverPercent, heightFt, crownRatio? }.
 * Returns { waf, sheltered }.
 */
export function wafByRule(rule, depthFt, canopy = null) {
  checkRule(rule);
  const open = wafUnsheltered(depthFt);
  if (canopy === null) return { waf: open, sheltered: false };
  if (typeof canopy !== 'object' || canopy === undefined) invalid('canopy must be null or an object');
  const f = crownFill(rule, canopy.coverPercent, canopy.crownRatio === undefined ? 1 : canopy.crownRatio);
  const applies = rule === 'farsite' ? canopy.coverPercent > 0 : f > 0.05;
  if (!applies) return { waf: open, sheltered: false };
  return { waf: wafSheltered(canopy.heightFt, f), sheltered: true };
}

const FT_PER_MIN_PER_KMH = 1000 / 0.3048 / 60;

/**
 * Wind adjustment factor for one cell and the rule behind it (SPREAD_MODEL.md, 5.2).
 * mode 'reference': the FARSITE/FlamMap rule, always; a model's published factor is never used.
 * mode 'argus': the model's published factor first (Fernandes and Loureiro 2025: it multiplies the 10 m wind directly);
 *   where the model has none, the BehavePlus rule.
 * model: from fuels.js (depth in ft; optional waf {value, novToApr?, noTrees?}). canopy: see wafByRule.
 * month (1-12): needed when the model's factor changes from November to April. noTrees (true/false): needed when the factor
 *   has a value for sparse forest or no trees; the caller decides it from the land cover class.
 * Returns { waf, source: 'farsite' | 'behaveplus' | 'model', from10m, sheltered } where from10m is true when the factor
 * multiplies the 10 m wind (no division by 1.15).
 */
export function midflameFactor({ mode, model, canopy = null, month, noTrees }) {
  if (mode !== 'reference' && mode !== 'argus') invalid('mode must be "reference" or "argus"');
  if (model === null || typeof model !== 'object') invalid('fuel model missing');
  if (mode === 'argus' && model.waf !== undefined && model.waf !== null) {
    const w = model.waf;
    let value = num(w.value, 'waf.value', 0.01, 1);
    if (w.novToApr !== undefined) {
      if (!Number.isInteger(month) || month < 1 || month > 12) invalid('month (1-12) is needed for this fuel model');
      if (month >= 11 || month <= 4) value = num(w.novToApr, 'waf.novToApr', 0.01, 1);
    }
    if (w.noTrees !== undefined) {
      if (typeof noTrees !== 'boolean') invalid('noTrees (true or false) is needed for this fuel model');
      if (noTrees) value = num(w.noTrees, 'waf.noTrees', 0.01, 1);
    }
    return { waf: value, source: 'model', from10m: true, sheltered: false };
  }
  const rule = mode === 'reference' ? 'farsite' : 'behaveplus';
  const r = wafByRule(rule, model.depth, canopy);
  return { waf: r.waf, source: rule, from10m: false, sheltered: r.sheltered };
}

/**
 * Midflame wind in ft/min for rothermel.js from the 10 m forecast wind in km/h.
 * Returns { midflame, waf, source, sheltered }.
 */
export function midflameWind({ wind10Kmh, ...cell }) {
  const f = midflameFactor(cell);
  const w10 = num(wind10Kmh, 'wind10Kmh', 0, 1000) * FT_PER_MIN_PER_KMH;
  const midflame = f.from10m ? w10 * f.waf : (w10 / 1.15) * f.waf;
  return { midflame, waf: f.waf, source: f.source, sheltered: f.sheltered };
}
