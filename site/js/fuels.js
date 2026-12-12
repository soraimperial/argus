// Fuel model files: checking, unit conversion and variants. See SPREAD_MODEL.md, section 2.
// A file with any problem is refused as a whole. Models come out in the US customary units of the
// Rothermel equations: depth ft, load lb/ft², surface-area-to-volume ratio 1/ft, heat Btu/lb,
// moisture of extinction as a fraction.

// Constants for every custom model (Scott and Burgan 2005, p. 2): 10-h and 100-h SAV (1/ft),
// total and effective mineral content, particle density (lb/ft³).
export const CONSTANTS = Object.freeze({ sav10: 109, sav100: 30, st: 0.0555, se: 0.010, rhop: 32 });

const UNIT_SETS = {
  metric: { depth: 'm', load: 't/ha', sav: '1/m', heat: 'kJ/kg', mx: '%' },
  us: { depth: 'ft', load: 'ton/ac', sav: '1/ft', heat: 'Btu/lb', mx: '%' },
};
const TO_US = {
  metric: { depth: 1 / 0.3048, load: 0.0204816, sav: 0.3048, heat: 1 / 2.326 },
  us: { depth: 1, load: 0.0459137, sav: 1, heat: 1 },
};

// Plausibility bounds in US units, wide enough for the standard and Portuguese sets.
const BOUNDS = { depth: [0.01, 10], load: [0, 1.5], sav: [300, 4000], heat: [6000, 12000], mx: [0.05, 0.6], waf: [0.01, 1] };

const LOADS = ['h1', 'h10', 'h100', 'herb', 'woody'];
const SAVS = ['h1', 'herb', 'woody'];
const FILE_KEYS = ['format', 'version', 'name', 'source', 'licence', 'typeSource', 'units', 'models', 'variants'];
const MODEL_KEYS = ['code', 'number', 'type', 'name', 'depth', 'load', 'sav', 'heat', 'mx', 'waf'];
const WAF_KEYS = ['value', 'novToApr', 'noTrees'];

const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function unknownKeys(obj, allowed, where, problems) {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) problems.push(`${where}: unknown field "${k}"`);
}

function unitSystem(units) {
  if (!isObj(units)) return null;
  for (const [name, set] of Object.entries(UNIT_SETS)) {
    if (Object.keys(set).length === Object.keys(units).length && Object.entries(set).every(([k, v]) => units[k] === v)) return name;
  }
  return null;
}

/** Converts one raw model to US units and checks it. Returns the model, or null with problems added. */
function convertModel(m, sys, problems) {
  const where = isObj(m) && typeof m.code === 'string' ? `model ${m.code}` : 'a model';
  const before = problems.length;
  const bad = (msg) => problems.push(`${where}: ${msg}`);
  if (!isObj(m)) { bad('must be an object'); return null; }
  unknownKeys(m, MODEL_KEYS, where, problems);
  if (typeof m.code !== 'string' || !/^[A-Za-z0-9-]{1,12}$/.test(m.code)) bad('code must be 1 to 12 letters, digits or dashes');
  if (!Number.isInteger(m.number) || m.number < 1 || m.number > 999) bad('number must be a whole number from 1 to 999');
  if (m.type !== 'static' && m.type !== 'dynamic') bad('type must be "static" or "dynamic"');
  if (m.name !== undefined && typeof m.name !== 'string') bad('name must be text');
  const f = TO_US[sys];
  const inRange = (v, [lo, hi], label) => {
    if (!isNum(v) || v < lo || v > hi) { bad(`${label} is missing or outside the plausible range`); return false; }
    return true;
  };
  const out = { code: m.code, number: m.number, type: m.type, ...CONSTANTS };
  out.depth = isNum(m.depth) ? m.depth * f.depth : NaN;
  inRange(out.depth, BOUNDS.depth, 'depth');
  out.mx = isNum(m.mx) ? m.mx / 100 : NaN;
  inRange(out.mx, BOUNDS.mx, 'moisture of extinction');
  out.load = {};
  if (!isObj(m.load)) bad('load is missing');
  else {
    unknownKeys(m.load, LOADS, `${where} load`, problems);
    for (const k of LOADS) {
      out.load[k] = isNum(m.load[k]) ? m.load[k] * f.load : NaN;
      inRange(out.load[k], BOUNDS.load, `${k} load`);
    }
    if (!(out.load.h1 > 0)) bad('1-h load must be more than 0');
  }
  out.sav = {};
  if (!isObj(m.sav)) bad('sav is missing');
  else {
    unknownKeys(m.sav, SAVS, `${where} sav`, problems);
    for (const k of SAVS) {
      const v = m.sav[k];
      if (v === null || v === undefined) {
        if (out.load[k] > 0) bad(`${k} has load but no surface-area-to-volume ratio`);
        out.sav[k] = null;
      } else {
        out.sav[k] = isNum(v) ? v * f.sav : NaN;
        inRange(out.sav[k], BOUNDS.sav, `${k} surface-area-to-volume ratio`);
      }
    }
  }
  out.heat = {};
  if (!isObj(m.heat)) bad('heat is missing');
  else {
    unknownKeys(m.heat, ['dead', 'live'], `${where} heat`, problems);
    for (const k of ['dead', 'live']) {
      out.heat[k] = isNum(m.heat[k]) ? m.heat[k] * f.heat : NaN;
      inRange(out.heat[k], BOUNDS.heat, `${k} heat content`);
    }
  }
  if (m.waf !== undefined) {
    if (!isObj(m.waf)) bad('waf must be an object');
    else {
      unknownKeys(m.waf, WAF_KEYS, `${where} waf`, problems);
      if (m.waf.novToApr !== undefined && m.waf.noTrees !== undefined) bad('waf has two alternative values');
      for (const k of WAF_KEYS) if (k === 'value' || m.waf[k] !== undefined) inRange(m.waf[k], BOUNDS.waf, `waf ${k}`);
      out.waf = { ...m.waf };
    }
  }
  return problems.length === before ? Object.freeze(out) : null;
}

const FORBIDDEN_KEYS = ['__proto__', 'constructor', 'prototype'];

/** True if any key, at any depth, could reach the object prototype when merged. */
function hasForbiddenKey(o) {
  if (!isObj(o)) return false;
  return Object.keys(o).some((k) => FORBIDDEN_KEYS.includes(k) || hasForbiddenKey(o[k]));
}

/**
 * Problems with a model that is already in US units (the output of loadFuelModels, or a model passed straight to the engine).
 * Same bounds as the file check. Empty list = the numbers are usable.
 */
export function checkLoadedModel(m) {
  const problems = [];
  if (!isObj(m)) return ['model must be an object'];
  const within = (v, [lo, hi]) => isNum(v) && v >= lo && v <= hi;
  if (!within(m.depth, BOUNDS.depth)) problems.push('depth is missing or outside the plausible range');
  if (!within(m.mx, BOUNDS.mx)) problems.push('moisture of extinction is missing or outside the plausible range');
  if (!isObj(m.load) || !isObj(m.sav) || !isObj(m.heat)) return [...problems, 'load, sav and heat must be objects'];
  for (const k of LOADS) if (!within(m.load[k], BOUNDS.load)) problems.push(`${k} load is missing or outside the plausible range`);
  if (!(m.load.h1 > 0)) problems.push('1-h load must be more than 0');
  for (const k of SAVS) {
    if (m.sav[k] === null || m.sav[k] === undefined) { if (m.load[k] > 0) problems.push(`${k} has load but no surface-area-to-volume ratio`); }
    else if (!within(m.sav[k], BOUNDS.sav)) problems.push(`${k} surface-area-to-volume ratio is outside the plausible range`);
  }
  for (const k of ['dead', 'live']) if (!within(m.heat[k], BOUNDS.heat)) problems.push(`${k} heat content is missing or outside the plausible range`);
  for (const [k, lo, hi] of [['sav10', 1, 4000], ['sav100', 1, 4000], ['st', 0.001, 1], ['se', 0.0001, 1], ['rhop', 1, 100]]) {
    if (!within(m[k], [lo, hi])) problems.push(`${k} is missing or outside the plausible range`);
  }
  if (m.waf !== undefined) {
    if (!isObj(m.waf)) problems.push('waf must be an object');
    else for (const k of WAF_KEYS) if ((k === 'value' || m.waf[k] !== undefined) && !within(m.waf[k], BOUNDS.waf)) problems.push(`waf ${k} is outside the plausible range`);
  }
  return problems;
}

function applyChanges(model, change) {
  const out = structuredClone(model);
  for (const [k, v] of Object.entries(change)) {
    if (isObj(v) && isObj(out[k])) Object.assign(out[k], v); else out[k] = v;
  }
  return out;
}

/** Problems with a fuel model file, in plain words. Empty list = file is good. */
export function checkFuelFile(file, variant) {
  return readFile(file, variant).problems;
}

function readFile(file, variant) {
  const problems = [];
  if (!isObj(file)) return { problems: ['fuel model file must be an object'] };
  unknownKeys(file, FILE_KEYS, 'file', problems);
  if (file.format !== 'argus-fuel-models' || file.version !== 1) problems.push('not an argus-fuel-models file, version 1');
  if (typeof file.source !== 'string' || !file.source) problems.push('the source of the values must be given');
  const sys = unitSystem(file.units);
  if (!sys) problems.push('units must be exactly the metric or the US set (see docs/FORMATS.md)');
  if (!Array.isArray(file.models) || file.models.length < 1 || file.models.length > 300) problems.push('models must be a list of 1 to 300 models');
  if (problems.length) return { problems };

  let raw = file.models;
  if (variant !== undefined) {
    const v = Array.isArray(file.variants) ? file.variants.find((x) => isObj(x) && x.name === variant) : undefined;
    if (!v || !isObj(v.changes)) return { problems: [`variant "${variant}" not found`] };
    const codes = new Set(raw.map((m) => isObj(m) && m.code));
    if (hasForbiddenKey(v.changes)) return { problems: [`variant "${variant}" uses a field name that is not allowed`] };
    for (const c of Object.keys(v.changes)) if (!codes.has(c)) problems.push(`variant "${variant}" changes unknown model ${c}`);
    raw = raw.map((m) => (isObj(m) && isObj(v.changes[m.code]) ? applyChanges(m, v.changes[m.code]) : m));
  }
  const models = new Map();
  const numbers = new Set();
  for (const m of raw) {
    const out = convertModel(m, sys, problems);
    if (!out) continue;
    if (models.has(out.code)) problems.push(`model code ${out.code} appears twice`);
    if (numbers.has(out.number)) problems.push(`model number ${out.number} appears twice`);
    models.set(out.code, out); numbers.add(out.number);
  }
  return { problems, models };
}

/**
 * Checks a fuel model file and returns its models (Map by code) in US units.
 * variant: optional name of a variant in the file. Throws an Error listing every problem.
 */
export function loadFuelModels(file, variant) {
  const { problems, models } = readFile(file, variant);
  if (problems.length) throw new Error(`fuel model file refused: ${problems.join('; ')}`);
  return models;
}
