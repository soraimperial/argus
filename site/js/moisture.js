// Fine dead fuel moisture from the tables of Rothermel (1983, Exhibit II-2, Tables A-F).
// Method and limits: SPREAD_MODEL.md, sections 4.2 and 4.3. Table file: tables/rothermel-1983-fine-dead-moisture.json.
// Inputs in metric (deg C, metres); the tables themselves are in deg F and ft.

export class MoistureError extends Error {
  constructor(detail) { super(`INVALID_INPUT: ${detail}`); this.name = 'MoistureError'; this.code = 'INVALID_INPUT'; this.detail = detail; }
}
const invalid = (msg) => { throw new MoistureError(msg); };

const FT = 0.3048;
const TEMP_KEYS = ['10-29', '30-49', '50-69', '70-89', '90-109', '109+'];
const ASPECTS = ['N', 'E', 'S', 'W'];
const CORRECTION_KEYS = { 1: 'novJanCorrections', 2: 'febAprAugOctCorrections', 3: 'febAprAugOctCorrections', 4: 'febAprAugOctCorrections',
  5: 'mayJulyCorrections', 6: 'mayJulyCorrections', 7: 'mayJulyCorrections', 8: 'febAprAugOctCorrections', 9: 'febAprAugOctCorrections',
  10: 'febAprAugOctCorrections', 11: 'novJanCorrections', 12: 'novJanCorrections' };

const isList = (a, n, allowPlus) => Array.isArray(a) && a.length === n &&
  a.every((v) => (Number.isFinite(v) && v >= 0 && v <= 100) || (allowPlus && v === '25+'));

/** Checks a table file and returns it. A bad file is refused whole. */
export function loadMoistureTables(json) {
  if (json === null || typeof json !== 'object' || json.format !== 'argus-moisture-tables') invalid('not a moisture table file');
  for (const [key, plus] of [['dayReference', false], ['nightReference', true]]) {
    const t = json[key];
    if (t === null || typeof t !== 'object') invalid(`${key} missing`);
    for (const k of TEMP_KEYS) if (!isList(t[k], 21, plus)) invalid(`${key} ${k} must hold 21 values`);
  }
  for (const key of new Set(Object.values(CORRECTION_KEYS))) {
    const t = json[key];
    if (t === null || typeof t !== 'object' || !t.exposed || !t.shaded) invalid(`${key} missing`);
    for (const a of ASPECTS) {
      for (const s of ['0-30', '31+']) if (!isList(t.exposed[a]?.[s], 18)) invalid(`${key} exposed ${a} ${s} must hold 18 values`);
      if (!isList(t.shaded[a], 18)) invalid(`${key} shaded ${a} must hold 18 values`);
    }
  }
  const f = json.nightInversionCorrections;
  for (const g of ['N+E', 'S+W']) if (!f || !Array.isArray(f[g]) || f[g].length !== 18 || !f[g].every(Number.isFinite)) invalid(`nightInversionCorrections ${g} must hold 18 values`);
  return json;
}

const aspectClass = (deg) => ASPECTS[Math.round((((deg % 360) + 360) % 360) / 90) % 4];
const num = (v, name, lo, hi) => { if (typeof v !== 'number' || !(v >= lo && v <= hi)) invalid(`${name} must be a number from ${lo} to ${hi}`); return v; };

/**
 * Fine (1-h) dead fuel moisture, in percent, from the tables.
 * in: tempC, rh (%), month (1-12), hour (0-23, local solar time), aspect (degrees, 0 = north), slopePercent, shaded (true = 50% or more shading),
 *     elevationDiffM (site minus weather source), latitude (degrees), inversion (night only, true = strong inversion),
 *     siteAspect (optional, degrees, aspect of the weather site; night inversion method only, default = aspect).
 * Returns { percent, atLeast } or { percent: null, reason } when the tables do not apply (nothing is guessed).
 */
export function fineDeadMoisture(tables, p) {
  if (p === null || typeof p !== 'object') invalid('input must be an object');
  const tempF = num(p.tempC, 'tempC', -90, 70) * 1.8 + 32;
  const rh = num(p.rh, 'rh', 0, 100);
  const month = num(p.month, 'month', 1, 12);
  const hour = Math.floor(num(p.hour, 'hour', 0, 23.999));
  const aspect = aspectClass(num(p.aspect, 'aspect', 0, 360));
  // Optional: aspect of the weather site (Exhibit II-2, line r). Used only in the night inversion method; absent = same as the cell.
  const siteAspect = p.siteAspect === undefined ? aspect : aspectClass(num(p.siteAspect, 'siteAspect', 0, 360));
  const slope = num(p.slopePercent, 'slopePercent', 0, 1000);
  const elevFt = num(p.elevationDiffM, 'elevationDiffM', -9000, 9000) / FT;
  const lat = num(p.latitude, 'latitude', -90, 90);
  if (!Number.isInteger(month)) invalid('month must be a whole number');
  if (lat < 0) return { percent: null, reason: 'southern-hemisphere' };
  if (Math.abs(elevFt) > 2000) return { percent: null, reason: 'elevation-difference' };
  const elev = Math.abs(elevFt) <= 1000 ? 1 : elevFt < 0 ? 0 : 2;

  const tf = Math.round(tempF);
  if (tf < 10) return { percent: null, reason: 'temperature' };
  const tKey = TEMP_KEYS[tf >= 110 ? 5 : Math.min(4, Math.floor((tf - 10) / 20))];
  const rhIdx = rh >= 100 ? 20 : Math.min(19, Math.floor(rh / 5));
  const day = hour >= 8 && hour < 20;

  if (day) {
    const base = tables.dayReference[tKey][rhIdx];
    const t = tables[CORRECTION_KEYS[month]];
    const at = Math.floor((hour - 8) / 2) * 3 + elev;
    const add = p.shaded ? t.shaded[aspect][at] : t.exposed[aspect][Math.round(slope) <= 30 ? '0-30' : '31+'][at];
    return { percent: base + add, atLeast: false };
  }
  const ref = tables.nightReference[tKey][rhIdx];
  const block = Math.floor((hour >= 20 ? hour - 20 : hour + 4) / 2);
  let add = 0;
  if (p.inversion === true) {
    // Table F: correction at the projection point (its aspect and elevation) minus the correction at the weather site (its aspect, level).
    const group = (a) => tables.nightInversionCorrections[a === 'N' || a === 'E' ? 'N+E' : 'S+W'];
    add = group(aspect)[block * 3 + elev] - group(siteAspect)[block * 3 + 1];
  }
  if (ref === '25+') return { percent: 25 + add, atLeast: true };
  return { percent: ref + add, atLeast: false };
}

const DEAD_IDS = ['D1', 'D2', 'D3', 'D4'];
const LIVE_IDS = ['L1', 'L2', 'L3', 'L4'];
const pct = (v) => typeof v === 'number' && v >= 1 && v <= 300;

/** Checks a moisture scenario file (Scott and Burgan 2005, Tables 3 and 4) and returns it. A bad file is refused whole. */
export function loadMoistureScenarios(json) {
  if (json === null || typeof json !== 'object' || json.format !== 'argus-moisture-scenarios') invalid('not a moisture scenario file');
  for (const [key, ids, fields] of [['dead', DEAD_IDS, ['h1', 'h10', 'h100']], ['live', LIVE_IDS, ['herb', 'woody']]]) {
    const t = json[key];
    if (t === null || typeof t !== 'object') invalid(`${key} scenarios missing`);
    for (const id of ids) {
      const s = t[id];
      if (s === null || typeof s !== 'object') invalid(`scenario ${id} missing`);
      for (const f of fields) if (!pct(s[f])) invalid(`scenario ${id} ${f} must be a percent from 1 to 300`);
    }
  }
  return json;
}

/**
 * Moisture set for rothermel.js (fractions) from a dead scenario (D1-D4) and a live scenario (L1-L4).
 * Same in both modes: these are fixed published values, not an estimate from weather.
 */
export function scenarioMoisture(scenarios, dead, live) {
  const d = DEAD_IDS.includes(dead) ? scenarios.dead[dead] : invalid(`unknown dead scenario "${dead}"`);
  const l = LIVE_IDS.includes(live) ? scenarios.live[live] : invalid(`unknown live scenario "${live}"`);
  return { h1: d.h1 / 100, h10: d.h10 / 100, h100: d.h100 / 100, herb: l.herb / 100, woody: l.woody / 100 };
}

/**
 * Dead moisture for every hour of a weather series (the shape returned by weather.js parseForecast: time in ms UTC, temp, rh).
 * The tables want local time of day and month, so each UTC time is moved to mean solar time (longitude / 15 hours).
 * site: { latitude, longitude, aspect, slopePercent, shaded, elevationDiffM, inversion }.
 * Returns one entry per hour: { time, moisture, atLeast, approximation } or { time, moisture: null, reason }.
 */
export function moistureSeries(tables, wx, site) {
  if (wx === null || typeof wx !== 'object' || !Array.isArray(wx.time) || !Array.isArray(wx.temp) || !Array.isArray(wx.rh) ||
    wx.time.length < 1 || wx.temp.length !== wx.time.length || wx.rh.length !== wx.time.length) invalid('weather needs time, temp and rh of equal length');
  if (site === null || typeof site !== 'object') invalid('site must be an object');
  const lon = num(site.longitude, 'longitude', -180, 180);
  return wx.time.map((t, i) => {
    if (typeof t !== 'number' || !Number.isFinite(t)) invalid('weather time must be a number');
    const solar = new Date(t + (lon / 15) * 3600_000);
    const r = deadFuelMoisture(tables, { ...site, tempC: wx.temp[i], rh: wx.rh[i], month: solar.getUTCMonth() + 1, hour: solar.getUTCHours() });
    return { time: t, ...r };
  });
}

/**
 * 1-h, 10-h and 100-h dead moisture as fractions for rothermel.js. Rothermel (1983, p. 14): 10-h = 1-h + 1 point, 100-h = 1-h + 2 points
 * (a first approximation). Returns null when the tables do not apply.
 */
export function deadFuelMoisture(tables, p) {
  const r = fineDeadMoisture(tables, p);
  if (r.percent === null) return { moisture: null, reason: r.reason };
  return { moisture: { h1: r.percent / 100, h10: (r.percent + 1) / 100, h100: (r.percent + 2) / 100 }, atLeast: r.atLeast, approximation: ['h10', 'h100'] };
}
