// Access checks for the weather desk (PLAN section W): Open-Meteo upper-air and ensemble data, and ECMWF open data from a
// browser. The pure parts are tested; probe.js runs them with its own fetch.
import { aromeUrl, parseArome, runCandidates, fireUrl, parseFire, fireDayCandidates } from '../../site/js/mf2.js';
import { hdwUrl, parseHdw, HDW_MODELS } from '../../site/js/hdw-series.js';
import { pirUrl, parsePir } from '../../site/js/pir.js';

const LISBON = 'latitude=38.72&longitude=-9.14';
const PRESSURE_VARS = ['temperature_850hPa', 'dew_point_850hPa', 'geopotential_height_500hPa', 'wind_speed_500hPa'];
const AIR_VARS = ['pm10', 'pm2_5', 'carbon_monoxide'];
const CONV_VARS = ['cape', 'convective_inhibition', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high', 'lifted_index', 'boundary_layer_height'];
const CONV_MODELS = ['ecmwf_ifs025', 'ncep_gfs_seamless', 'dwd_icon_seamless'];
const CHAINES_VARS = ['temperature_850hPa', 'temperature_700hPa', 'dew_point_850hPa']; // inputs of the C-Haines index
const MODELS = ['ecmwf_ifs', 'ecmwf_ifs025', 'ncep_gfs_seamless', 'dwd_icon_seamless'];
const ECMWF_ROOT = 'https://data.ecmwf.int/forecasts';

/** What an Open-Meteo answer holds: { keys (hourly names without time), filled: { key: number of values that are not null }, reason }. */
export function hourlySummary(json) {
  if (json === null || typeof json !== 'object') return { keys: [], filled: {}, reason: 'not an object' };
  if (json.error) return { keys: [], filled: {}, reason: String(json.reason || 'error') };
  const h = json.hourly;
  if (h === null || typeof h !== 'object') return { keys: [], filled: {}, reason: 'no hourly data' };
  const keys = Object.keys(h).filter((k) => k !== 'time');
  const filled = {};
  for (const k of keys) filled[k] = Array.isArray(h[k]) ? h[k].filter((v) => v !== null && v !== undefined).length : 0;
  return { keys, filled, reason: null };
}

/** The first field of an ECMWF index file: { offset, length } of its bytes, or null. The index holds one JSON record per line. */
export function firstIndexRecord(text) {
  if (typeof text !== 'string') return null;
  const line = text.split('\n').find((l) => l.trim());
  if (!line) return null;
  try {
    const rec = JSON.parse(line);
    return Number.isInteger(rec._offset) && Number.isInteger(rec._length) && rec._length > 0 ? { offset: rec._offset, length: rec._length } : null;
  } catch { return null; }
}

const day = (ms) => new Date(ms).toISOString().slice(0, 10).replaceAll('-', '');

/** The addresses of the checks. now: ms. ECMWF files are asked for yesterday's 00 UTC run, which the server still holds. */
export function weatherChecks(now = Date.now()) {
  const d = day(now - 86400000);
  const base = `${ECMWF_ROOT}/${d}/00z/ifs/0p25`;
  return {
    pressure: MODELS.map((m) => ({
      id: `open-meteo pressure levels, ${m}`,
      url: `https://api.open-meteo.com/v1/forecast?${LISBON}&hourly=${PRESSURE_VARS.join(',')}&models=${m}&forecast_days=1`,
    })),
    ensemble: `https://ensemble-api.open-meteo.com/v1/ensemble?${LISBON}&hourly=temperature_2m&models=ecmwf_ifs025&forecast_days=1`,
    ensemblePressure: `https://ensemble-api.open-meteo.com/v1/ensemble?${LISBON}&hourly=temperature_850hPa&models=ecmwf_ifs025&forecast_days=1`,
    air: `https://air-quality-api.open-meteo.com/v1/air-quality?${LISBON}&hourly=${AIR_VARS.join(',')}&forecast_days=2`,
    convection: `https://api.open-meteo.com/v1/forecast?${LISBON}&hourly=${[...CONV_VARS, ...CHAINES_VARS].join(',')}&models=${CONV_MODELS.join(',')}&forecast_days=1`,
    hdw: hdwUrl(38.72, -9.14, 1),
    pir: pirUrl(0),
    indexUrl: `${base}/oper/${d}000000-24h-oper-fc.index`,
    gribUrl: `${base}/oper/${d}000000-24h-oper-fc.grib2`,
    ensembleIndexUrl: `${base}/enfo/${d}000000-24h-enfo-ef.index`,
  };
}

const parse = (res) => { try { return JSON.parse(res.text); } catch { return null; } };

/** Runs every check with `check(url, init)` (the probe's fetch: { ok, status, text, ms, why }). Returns rows { id, ok, ms, notes }. */
export async function runWeatherChecks(check, now = Date.now()) {
  const c = weatherChecks(now);
  const rows = [];
  const add = (id, ok, ms, ...notes) => rows.push({ id, ok, ms: ms ?? null, notes });

  for (const p of c.pressure) {
    const res = await check(p.url);
    if (!res.ok && !res.text) { add(p.id, false, res.ms, res.why || `HTTP ${res.status}`); continue; }
    const s = hourlySummary(parse(res));
    if (s.reason) { add(p.id, false, res.ms, `HTTP ${res.status}: ${s.reason}`); continue; }
    const empty = PRESSURE_VARS.filter((v) => !s.filled[v]);
    add(p.id, empty.length === 0, res.ms, empty.length ? `no values for: ${empty.join(', ')}` : `all ${PRESSURE_VARS.length} variables have values`);
  }

  const ens = await check(c.ensemble);
  const es = ens.ok || ens.text ? hourlySummary(parse(ens)) : null;
  if (!es || es.reason) add('open-meteo ensemble members', false, ens.ms, es ? `HTTP ${ens.status}: ${es.reason}` : (ens.why || `HTTP ${ens.status}`));
  else add('open-meteo ensemble members', es.keys.length > 1, ens.ms, `${es.keys.length} hourly series, for example: ${es.keys.slice(0, 3).join(', ')}, last: ${es.keys[es.keys.length - 1]}`);

  const ep = await check(c.ensemblePressure);
  const ps = ep.ok || ep.text ? hourlySummary(parse(ep)) : null;
  if (!ps) add('open-meteo ensemble, pressure level', false, ep.ms, ep.why || `HTTP ${ep.status}`);
  else if (ps.reason) add('open-meteo ensemble, pressure level', false, ep.ms, `HTTP ${ep.status}: ${ps.reason}`);
  else add('open-meteo ensemble, pressure level', ps.keys.some((k) => ps.filled[k] > 0), ep.ms, `${ps.keys.length} series with values: ${ps.keys.filter((k) => ps.filled[k] > 0).length}`);

  const air = await check(c.air);
  const as = air.ok || air.text ? hourlySummary(parse(air)) : null;
  if (!as) add('open-meteo air quality', false, air.ms, air.why || `HTTP ${air.status}`);
  else if (as.reason) add('open-meteo air quality', false, air.ms, `HTTP ${air.status}: ${as.reason}`);
  else {
    const empty = AIR_VARS.filter((v) => !as.filled[v]);
    add('open-meteo air quality', empty.length === 0, air.ms, empty.length ? `no values for: ${empty.join(', ')}` : `all ${AIR_VARS.length} variables have values`);
  }

  // Not every model gives every variable (lifted index and boundary-layer height are GFS only): the check needs CAPE from every
  // model and lists the series that stay empty as a note.
  const cv = await check(c.convection);
  const cs = cv.ok || cv.text ? hourlySummary(parse(cv)) : null;
  if (!cs) add('open-meteo convection and clouds', false, cv.ms, cv.why || `HTTP ${cv.status}`);
  else if (cs.reason) add('open-meteo convection and clouds', false, cv.ms, `HTTP ${cv.status}: ${cs.reason}`);
  else {
    const noCape = CONV_MODELS.filter((m) => !cs.filled[`cape_${m}`]);
    const empty = CONV_VARS.flatMap((v) => CONV_MODELS.map((m) => `${v}_${m}`)).filter((k) => !cs.filled[k]);
    const noHaines = CONV_MODELS.filter((m) => CHAINES_VARS.some((v) => !cs.filled[`${v}_${m}`]));
    const haines = noHaines.length ? `C-Haines inputs missing for: ${noHaines.join(', ')}` : `C-Haines inputs for all ${CONV_MODELS.length} models`;
    add('open-meteo convection and clouds', noCape.length === 0, cv.ms,
      noCape.length ? `no CAPE for: ${noCape.join(', ')}` : `CAPE for all ${CONV_MODELS.length} models; ${empty.length ? `empty series: ${empty.join(', ')}` : 'no empty series'}; ${haines}`);
  }

  // Hot-Dry-Windy index inputs: surface values and the pressure levels of the lowest 50 hPa and a little more, for every model.
  // ECMWF IFS 0.25 has no 975, 950 and 900 hPa levels (checked 2026-12-22), so a model with fewer levels is a note, not a failure.
  const hd = await check(c.hdw);
  let hdwRow;
  if (!hd.ok && !hd.text) hdwRow = [false, hd.ms, hd.why || `HTTP ${hd.status}`];
  else {
    const hs = hourlySummary(parse(hd));
    if (hs.reason) hdwRow = [false, hd.ms, `HTTP ${hd.status}: ${hs.reason}`];
    else {
      try {
        const h = parseHdw(parse(hd));
        const missing = HDW_MODELS.filter((m) => !h.levels[m]);
        hdwRow = [missing.length === 0, hd.ms, `${missing.length ? `no HDW for: ${missing.join(', ')}; ` : ''}levels used: ${Object.entries(h.levels).map(([m, l]) => `${m} ${l.join('/')}`).join('; ')}`];
      } catch (err) { hdwRow = [false, hd.ms, err.message]; }
    }
  }
  add('open-meteo HDW inputs (surface and pressure levels)', ...hdwRow);

  // IPMA's rural fire danger file (PIR), read by the page for the municipality of a point.
  const pr = await check(c.pir);
  let pirRow;
  if (!pr.ok && !pr.text) pirRow = [false, pr.ms, pr.why || `HTTP ${pr.status}`];
  else {
    try {
      const p = parsePir(parse(pr));
      pirRow = [true, pr.ms, `${Object.keys(p.classes).length} municipalities with a class for ${p.date}`];
    } catch (err) { pirRow = [false, pr.ms, err.message]; }
  }
  add('ipma rural fire danger (PIR) file', ...pirRow);

  // IPMA's AROME-PT through the MF2 map service, asked as the page asks it (newest run, then the one before).
  let aromeRow = null;
  for (const run of runCandidates(now)) {
    const res = await check(aromeUrl(38.72, -9.14, run));
    const label = new Date(run).toISOString().slice(0, 13).replace('T', ' ') + ' UTC run';
    if (!res.ok && !res.text) { aromeRow = aromeRow || [false, res.ms, res.why || `HTTP ${res.status}`]; continue; }
    try {
      const a = parseArome(parse(res), run);
      aromeRow = [true, res.ms, `${label}: ${a.values.temperature_2m.filter((x) => x !== null).length} of 48 temperature hours have values`];
      break;
    } catch (err) {
      aromeRow = [false, res.ms, `${label}: ${err.message}`];
    }
  }
  add('ipma mf2 AROME-PT at a point', ...aromeRow);

  // IPMA's daily fire indices (LSA SAF) through the same service, at an inland point (city pixels are masked).
  let fireRow = null;
  for (const day of fireDayCandidates(now)) {
    const res = await check(fireUrl(38.57, -7.91, day));
    if (!res.ok && !res.text) { fireRow = fireRow || [false, res.ms, res.why || `HTTP ${res.status}`]; continue; }
    try {
      const f = parseFire(parse(res), day);
      fireRow = [true, res.ms, `reference day ${new Date(day).toISOString().slice(0, 10)}: ${f.values.fwi.filter((x) => x !== null).length} of 11 days have an FWI`];
      break;
    } catch (err) {
      fireRow = [false, res.ms, err.message];
    }
  }
  add('ipma mf2 fire indices at a point', ...fireRow);

  const idx = await check(c.indexUrl);
  const rec = idx.ok ? firstIndexRecord(idx.text) : null;
  add('ECMWF open data, index file from the page', !!rec, idx.ms, idx.ok ? (rec ? `readable, first field ${rec.length} bytes at ${rec.offset}` : 'answered, but no field record found') : (idx.why || `HTTP ${idx.status}`));
  if (rec) {
    const r = await check(c.gribUrl, { headers: { Range: `bytes=${rec.offset}-${rec.offset + rec.length - 1}` } });
    add('ECMWF open data, byte range of one field', r.status === 206, r.ms, r.ok || r.status ? `HTTP ${r.status}${r.status === 206 ? ' (partial content: ranges work)' : ' (ranges not honoured or refused)'}` : (r.why || 'no answer'));
  } else add('ECMWF open data, byte range of one field', false, null, 'not tried: no index to take the byte range from');
  const ei = await check(c.ensembleIndexUrl);
  add('ECMWF open data, ensemble index', ei.ok && !!firstIndexRecord(ei.text), ei.ms, ei.ok ? 'readable' : (ei.why || `HTTP ${ei.status}`));
  return rows;
}
