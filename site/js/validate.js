// Argus data formats and their validators. No dependencies.
// Every check returns a list of problems in plain words; an empty list means valid.
// Formats are described in docs/FORMATS.md.

export const LANGS = Object.freeze(['en', 'pt']);
export const LAYER_KINDS = Object.freeze(['wms', 'wmts', 'xyz', 'vector', 'geojson', 'api', 'cog', 'static']);
export const LAYER_ROLES = Object.freeze(['display', 'simulator']);
export const SIM_VARIABLES = Object.freeze(['elevation', 'fuel', 'weather', 'fire']);
export const REFRESH = Object.freeze(['static', 'daily', 'hourly', 'minutes', 'live']);
export const LAYER_STATUS = Object.freeze(['candidate', 'checked', 'blocked']);
export const FEATURES = Object.freeze([
  'layers', 'simulator', 'inspector', 'risk', 'statistics',
  'early_warning', 'news', 'cameras', 'radio',
]);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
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
  if (l.kind === 'vector') need(isObj(l.params) && isHttpsUrl(l.params.glyphs), `${name}: a vector layer needs params.glyphs, the https address of its letters`);
  if (isObj(l.params) && l.params.format !== undefined) {
    need(['image/png', 'image/jpeg'].includes(l.params.format), `${name}: params.format must be image/png or image/jpeg`);
  }
  if (isObj(l.params) && l.params.maxzoom !== undefined) {
    need(Number.isInteger(l.params.maxzoom) && l.params.maxzoom >= 0 && l.params.maxzoom <= 22, `${name}: params.maxzoom must be a whole number from 0 to 22`);
  }
  if (isObj(l.params) && l.params.dated !== undefined) {
    need(l.params.dated === true && l.kind === 'wms', `${name}: params.dated is true, and only for a WMS layer`);
    need(Number.isInteger(l.params.maxzoom) && l.params.maxzoom >= 0 && l.params.maxzoom <= 22, `${name}: dated pictures need params.maxzoom`);
  }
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
  need(r.fuel === null || (isObj(r.fuel) && isStr(r.fuel.crosswalk)), `${name}: fuel must be null or { crosswalk: "file.json" }`);
  need(r.fuel?.stands === undefined || (isStr(r.fuel.stands) && /^[\w.-]+\.json$/.test(r.fuel.stands)), `${name}: fuel.stands must be a file name ending in .json`);
  need(r.fuel?.irrigated === undefined || ID_RE.test(r.fuel.irrigated), `${name}: fuel.irrigated must be a layer id`);
  need(r.fuel?.map === undefined || (typeof r.fuel.map === 'string' && r.fuel.map.endsWith('/') && (isHttpsUrl(r.fuel.map) || /^(\.\.\/){0,3}([\w-]+\/)+$/.test(r.fuel.map))),
    `${name}: fuel.map must be the address of a folder, ending in /`);
  need(r.fwiClasses === undefined || (isStr(r.fwiClasses) && /^[\w.-]+\.json$/.test(r.fwiClasses)),
    `${name}: fwiClasses must be a file name ending in .json`);
  need(r.calibration === null || isStr(r.calibration), `${name}: calibration must be null or a file name`);
  return problems;
}

const LANDCOVER_KEYS = ['format', 'version', 'name', 'source', 'layer', 'classes'];
const CLASS_KEYS = ['code', 'name', 'colour', 'fuel', 'trees', 'irrigable'];
const CODE_RE = /^\d{1,2}(\.\d{1,2}){0,5}$/;
const COLOUR_RE = /^#[0-9a-f]{6}$/i;

/**
 * A crosswalk from land cover classes to fuel models. fuelCodes: a Set of the model codes it may use.
 * The map is read by colour, so every class needs its own.
 */
export function checkCrosswalk(x, fuelCodes) {
  if (!isObj(x)) return ['crosswalk is not an object'];
  const { problems, need } = collector();
  for (const k of Object.keys(x)) need(LANDCOVER_KEYS.includes(k), `unknown field "${k}"`);
  need(x.format === 'argus-landcover' && x.version === 1, 'format must be argus-landcover, version 1');
  for (const k of ['name', 'source', 'layer']) need(isStr(x[k]), `${k} must be text`);
  if (!Array.isArray(x.classes) || x.classes.length < 1 || x.classes.length > 1000) {
    problems.push('classes must be a list of 1 to 1000 classes');
    return problems;
  }
  const codes = new Set();
  const colours = new Set();
  x.classes.forEach((c, i) => {
    if (!isObj(c)) { problems.push(`class ${i + 1} is not an object`); return; }
    const at = `class ${typeof c.code === 'string' ? c.code : i + 1}`;
    for (const k of Object.keys(c)) need(CLASS_KEYS.includes(k), `${at}: unknown field "${k}"`);
    need(typeof c.code === 'string' && CODE_RE.test(c.code), `${at}: code must be numbers joined by dots`);
    need(!codes.has(c.code), `${at}: code used twice`);
    codes.add(c.code);
    need(isStr(c.name), `${at}: name must be text`);
    if (typeof c.colour !== 'string' || !COLOUR_RE.test(c.colour)) problems.push(`${at}: colour must look like #1a2b3c`);
    else {
      need(!colours.has(c.colour.toLowerCase()), `${at}: colour used twice`);
      colours.add(c.colour.toLowerCase());
    }
    need(c.irrigable === undefined || (c.irrigable === true && c.fuel !== null), `${at}: irrigable is true, and only on a class that burns`);
    if (c.fuel === null) need(c.trees === undefined, `${at}: a class that does not burn has no trees field`);
    else {
      need(typeof c.fuel === 'string' && fuelCodes.has(c.fuel), `${at}: fuel must be null (does not burn) or a known fuel model`);
      need(['forest', 'sparse', 'none'].includes(c.trees), `${at}: trees must be forest, sparse or none`);
    }
  });
  return problems;
}

const STANDS_KEYS = ['format', 'version', 'name', 'source', 'licence', 'units', 'stands'];
const STAND_KEYS = ['code', 'group', 'conifer', 'plots', 'height', 'diameter', 'trees', 'crownBase', 'cover', 'crownDensity', 'canopyDensity', 'coefficients', 'crownBaseFromHeight', 'basis'];
const STAND_UNITS = { height: 'm', diameter: 'cm', trees: '1/ha', crownBase: 'm', cover: '%', crownDensity: 'kg/m3', canopyDensity: 'kg/m3' };

/** Typical forest stands: exactly one for each forest class of a crosswalk. classes: those of an already checked crosswalk. */
export function checkStands(x, classes) {
  if (!isObj(x)) return ['stands file is not an object'];
  const { problems, need } = collector();
  for (const k of Object.keys(x)) need(STANDS_KEYS.includes(k), `unknown field "${k}"`);
  need(x.format === 'argus-stands' && x.version === 1, 'format must be argus-stands, version 1');
  for (const k of ['name', 'source', 'licence']) need(isStr(x[k]), `${k} must be text`);
  need(isObj(x.units) && Object.keys(x.units).length === Object.keys(STAND_UNITS).length
    && Object.entries(STAND_UNITS).every(([k, u]) => x.units[k] === u), 'units are not the expected ones');
  if (!Array.isArray(x.stands)) return [...problems, 'stands must be a list'];
  const missing = new Set(classes.filter((c) => c.trees === 'forest').map((c) => c.code));
  x.stands.forEach((s, i) => {
    if (!isObj(s)) { problems.push(`stand ${i + 1} is not an object`); return; }
    const at = `stand ${typeof s.code === 'string' ? s.code : i + 1}`;
    const between = (k, min, max) => need(typeof s[k] === 'number' && s[k] >= min && s[k] <= max, `${at}: ${k} must be a number from ${min} to ${max}`);
    for (const k of Object.keys(s)) need(STAND_KEYS.includes(k), `${at}: unknown field "${k}"`);
    need(missing.delete(s.code), `${at}: code must be a forest class of the crosswalk, used once`);
    need(isStr(s.group), `${at}: group must be text`);
    need(typeof s.conifer === 'boolean', `${at}: conifer must be true or false`);
    between('height', 1, 100);
    between('crownBase', 0.1, 100);
    between('cover', 1, 100);
    between('canopyDensity', 0.001, 2);
    need(s.crownBase < s.height, `${at}: crownBase must be below height`);
    const power = s.crownBaseFromHeight;
    need(power === undefined || (Array.isArray(power) && power.length === 2 && power.every((v) => typeof v === 'number') && power[0] >= 0.01 && power[0] <= 0.5 && power[1] >= 0.5 && power[1] <= 1.3),
      `${at}: crownBaseFromHeight must be two numbers, from 0.01 to 0.5 and from 0.5 to 1.3`);
  });
  for (const code of missing) problems.push(`forest class ${code} has no stand`);
  return problems;
}

const FWI_CLASSES_KEYS = ['format', 'version', 'name', 'source', 'basis', 'classes'];
const FWI_CLASS_KEYS = ['min', 'name', 'behaviour'];

/** Fire danger classes by Fire Weather Index: the lowest value of each class, in rising order, starting at 0. */
export function checkFwiClasses(x) {
  if (!isObj(x)) return ['FWI classes file is not an object'];
  const { problems, need } = collector();
  for (const k of Object.keys(x)) need(FWI_CLASSES_KEYS.includes(k), `unknown field "${k}"`);
  need(x.format === 'argus-fwi-classes' && x.version === 1, 'format must be argus-fwi-classes, version 1');
  for (const k of ['name', 'source', 'basis']) need(isStr(x[k]), `${k} must be text`);
  if (!Array.isArray(x.classes) || x.classes.length < 2 || x.classes.length > 20) {
    problems.push('classes must be a list of 2 to 20 classes');
    return problems;
  }
  let before = -Infinity;
  x.classes.forEach((c, i) => {
    if (!isObj(c)) { problems.push(`class ${i + 1} is not an object`); return; }
    const at = `class ${i + 1}`;
    for (const k of Object.keys(c)) need(FWI_CLASS_KEYS.includes(k), `${at}: unknown field "${k}"`);
    need(isNum(c.min) && c.min >= 0 && c.min <= 1000, `${at}: min must be a number from 0 to 1000`);
    if (i === 0) need(c.min === 0, `${at}: the first class must start at 0`);
    else need(isNum(c.min) && c.min > before, `${at}: min must be higher than the class before`);
    if (isNum(c.min)) before = c.min;
    need(isText(c.name), `${at}: name must be text in every language`);
    need(isText(c.behaviour), `${at}: behaviour must be text in every language`);
  });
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

/** A GeoJSON file of multipolygon outlines in longitude and latitude. */
export function checkOutlines(x) {
  if (!isObj(x) || x.type !== 'FeatureCollection' || !Array.isArray(x.features) || !x.features.length) return ['not a list of outlines'];
  const point = (p) => Array.isArray(p) && isNum(p[0]) && isNum(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
  const ring = (r) => Array.isArray(r) && r.length >= 4 && r.every(point);
  const bad = x.features.findIndex((f) => !(isObj(f) && f.geometry?.type === 'MultiPolygon' && Array.isArray(f.geometry.coordinates)
    && f.geometry.coordinates.every((p) => Array.isArray(p) && p.length && p.every(ring))));
  return bad < 0 ? [] : [`outline ${bad + 1} is not valid`];
}

/** The country outline file: outlines, each with a three-letter code. */
export function checkCountries(x) {
  const problems = checkOutlines(x);
  if (problems.length) return problems;
  const bad = x.features.findIndex((f) => !/^[A-Z]{3}$/.test(f.properties?.code));
  return bad < 0 ? [] : [`country outline ${bad + 1} has no code`];
}
