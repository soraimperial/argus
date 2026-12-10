// Argus data formats and their validators. No dependencies.
// Every check returns a list of problems in plain words; an empty list means valid.
// Formats are described in docs/FORMATS.md.

export const LANGS = Object.freeze(['en', 'pt']);
export const LAYER_KINDS = Object.freeze(['wms', 'wmts', 'xyz', 'geojson', 'api', 'cog', 'static']);
export const LAYER_ROLES = Object.freeze(['display', 'simulator']);
export const SIM_VARIABLES = Object.freeze(['elevation', 'fuel', 'weather', 'fire']);
export const REFRESH = Object.freeze(['static', 'daily', 'hourly', 'minutes', 'live']);
export const LAYER_STATUS = Object.freeze(['candidate', 'checked', 'blocked']);
export const FEATURES = Object.freeze([
  'layers', 'simulator', 'inspector', 'risk', 'statistics',
  'early_warning', 'news', 'cameras', 'radio',
]);

// Allowed ranges for engine parameters. A calibration outside these is rejected.
export const PARAM_RANGES = Object.freeze({
  kr: [0.05, 20], bw: [0, 3], pw: [0.3, 3], km: [0, 3], ew: [0.1, 5], slope_c: [0, 6], lwmax: [1.5, 30],
});

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isInt = (v) => Number.isInteger(v);
const isText = (v) => isObj(v) && LANGS.every((l) => isStr(v[l]));
const ID_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/;

export function isHttpsUrl(u) {
  if (typeof u !== 'string') return false;
  try { return new URL(u).protocol === 'https:'; } catch { return false; }
}

function collector() {
  const problems = [];
  return { problems, need(ok, msg) { if (!ok) problems.push(msg); } };
}

/** One map layer or data source. */
export function checkLayer(l) {
  if (!isObj(l)) return ['layer is not an object'];
  const { problems, need } = collector();
  const name = isStr(l.id) ? l.id : '(no id)';
  need(ID_RE.test(l.id ?? ''), `${name}: id must be lowercase letters, digits, _ . - (max 64)`);
  need(isText(l.title), `${name}: title needs text in ${LANGS.join(' and ')}`);
  need(LAYER_KINDS.includes(l.kind), `${name}: kind must be one of ${LAYER_KINDS.join(', ')}`);
  need(isHttpsUrl(l.url), `${name}: url must be a valid https address`);
  need(LAYER_ROLES.includes(l.role), `${name}: role must be display or simulator`);
  if (l.role === 'simulator') {
    need(SIM_VARIABLES.includes(l.variable), `${name}: a simulator layer needs variable = ${SIM_VARIABLES.join(', ')}`);
  }
  need(REFRESH.includes(l.refresh), `${name}: refresh must be one of ${REFRESH.join(', ')}`);
  need(LAYER_STATUS.includes(l.status), `${name}: status must be candidate, checked or blocked`);
  need(isObj(l.licence) && isStr(l.licence.name) && isStr(l.licence.attribution),
    `${name}: licence needs a name and an attribution line`);
  if (isObj(l.licence) && l.licence.url !== undefined) need(isHttpsUrl(l.licence.url), `${name}: licence.url must be https`);
  const access = isObj(l.access) ? l.access : {};
  need(['none', 'public', 'secret'].includes(access.key), `${name}: access.key must be none, public or secret`);
  need(['direct', 'action'].includes(access.via), `${name}: access.via must be direct (the page) or action (a scheduled job)`);
  if (access.key === 'secret') {
    need(access.via === 'action', `${name}: a secret key may only be used by a scheduled job, never in the page`);
  }
  if (l.kind === 'wms') need(isObj(l.params) && isStr(l.params.layers), `${name}: a WMS layer needs params.layers`);
  if (l.probe !== undefined) need(isHttpsUrl(l.probe), `${name}: probe must be an https address`);
  return problems;
}

/** A region pack: where it applies, which layers and features it switches on. */
export function checkRegion(r, knownLayerIds = null) {
  if (!isObj(r)) return ['region is not an object'];
  const { problems, need } = collector();
  const name = isStr(r.id) ? r.id : '(no id)';
  need(ID_RE.test(r.id ?? ''), `${name}: id must be lowercase letters, digits, _ . -`);
  need(isText(r.name), `${name}: name needs text in ${LANGS.join(' and ')}`);
  need(r.parent === null || ID_RE.test(r.parent ?? ''), `${name}: parent must be null or a region id`);
  const b = r.bbox;
  const bboxOk = Array.isArray(b) && b.length === 4 && b.every(isNum)
    && b[0] >= -180 && b[2] <= 180 && b[1] >= -90 && b[3] <= 90 && b[0] < b[2] && b[1] < b[3];
  need(bboxOk, `${name}: bbox must be [west, south, east, north] in degrees`);
  need(typeof r.crs === 'string' && /^EPSG:\d{4,6}$/.test(r.crs), `${name}: crs must look like EPSG:3763`);
  need(LANGS.includes(r.defaultLanguage), `${name}: defaultLanguage must be ${LANGS.join(' or ')}`);
  if (!isObj(r.features)) problems.push(`${name}: features must be an object of on/off switches`);
  else {
    for (const [k, v] of Object.entries(r.features)) {
      need(FEATURES.includes(k), `${name}: unknown feature "${k}"`);
      need(typeof v === 'boolean', `${name}: feature "${k}" must be true or false`);
    }
  }
  if (!Array.isArray(r.layers)) problems.push(`${name}: layers must be a list of layer ids`);
  else {
    const seen = new Set();
    for (const id of r.layers) {
      need(typeof id === 'string', `${name}: layer ids must be text`);
      need(!seen.has(id), `${name}: layer "${id}" listed twice`);
      seen.add(id);
      if (knownLayerIds) need(knownLayerIds.has(id), `${name}: layer "${id}" is not in any layers file`);
    }
  }
  need(r.fuel === null || (isObj(r.fuel) && isStr(r.fuel.crosswalk)), `${name}: fuel must be null or { crosswalk: "file.csv" }`);
  need(r.calibration === null || isStr(r.calibration), `${name}: calibration must be null or a file name`);
  return problems;
}

/** One fire detection or report, after conversion from any source. */
export function checkFire(f) {
  if (!isObj(f)) return ['fire is not an object'];
  const { problems, need } = collector();
  need(isStr(f.id), 'fire id must be text');
  need(isNum(f.lon) && f.lon >= -180 && f.lon <= 180, 'lon must be between -180 and 180');
  need(isNum(f.lat) && f.lat >= -90 && f.lat <= 90, 'lat must be between -90 and 90');
  const t = typeof f.time === 'string' && /Z$|[+-]\d\d:\d\d$/.test(f.time) ? Date.parse(f.time) : NaN;
  need(Number.isFinite(t), 'time must be an ISO date with a time zone, e.g. 2026-08-01T14:30:00Z');
  need(isStr(f.source), 'source must be text');
  for (const k of ['confidence', 'frp', 'area_ha']) {
    if (f[k] === undefined || f[k] === null) continue;
    need(isNum(f[k]) && f[k] >= 0, `${k} must be a number of 0 or more`);
  }
  if (isNum(f.confidence)) need(f.confidence <= 1, 'confidence must be between 0 and 1');
  return problems;
}

/** Engine parameters: only known names, each inside its range. */
export function checkParams(p) {
  if (!isObj(p)) return ['params must be an object'];
  const problems = [];
  for (const [k, v] of Object.entries(p)) {
    const range = PARAM_RANGES[k];
    if (!range) { problems.push(`unknown parameter "${k}"`); continue; }
    if (!isNum(v) || v < range[0] || v > range[1]) problems.push(`parameter ${k} must be between ${range[0]} and ${range[1]}`);
  }
  return problems;
}

/** The file written by tools/calibration/calibrate.py. */
export function checkCalibration(c) {
  if (!isObj(c)) return ['calibration is not an object'];
  const { problems, need } = collector();
  problems.push(...checkParams(c.params));
  need(Array.isArray(c.fuel_factors) && c.fuel_factors.every((x) => isNum(x) && x >= 0 && x <= 10),
    'fuel_factors must be a list of numbers between 0 and 10');
  need(isInt(c.n_fires) && c.n_fires >= 0, 'n_fires must be a whole number');
  need(Array.isArray(c.years) && c.years.length === 2 && c.years.every(isInt) && c.years[0] <= c.years[1],
    'years must be [first, last]');
  return problems;
}

/** English and Portuguese text files must have the same keys, all filled. */
export function checkLocales(a, b, names = ['en', 'pt']) {
  const flat = (o, pre = '', out = {}) => {
    for (const [k, v] of Object.entries(o ?? {})) {
      if (isObj(v)) flat(v, pre + k + '.', out); else out[pre + k] = v;
    }
    return out;
  };
  const A = flat(a), B = flat(b), problems = [];
  for (const k of Object.keys(A)) {
    if (!(k in B)) problems.push(`"${k}" is in ${names[0]} but missing in ${names[1]}`);
    if (!isStr(A[k])) problems.push(`"${k}" is empty in ${names[0]}`);
  }
  for (const k of Object.keys(B)) {
    if (!(k in A)) problems.push(`"${k}" is in ${names[1]} but missing in ${names[0]}`);
    if (!isStr(B[k])) problems.push(`"${k}" is empty in ${names[1]}`);
  }
  return problems;
}
