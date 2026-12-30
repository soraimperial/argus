// Dead fuel moisture of every cell of a run, from the weather (SPREAD_MODEL.md, 4.2, 4.5 and 4.7.10).
//   Argus mode: forest = Rothermel tables read as shaded + rain term + evening rule, giving way to the FFMC in damp air; shrubland and grassland = MK5. Hour by hour.
//   Reference mode: the Rothermel tables as published, read once at the first hour.
// Cells that share the same reading share one class, so a run holds a few short series and not one per cell.
import { fineDeadMoisture, MoistureError } from './moisture.js';
import { slopeAspect } from './terrain.js';
import { weatherAtHeight } from './heights.js';
import { ffmcToMoisture, runFwi } from './fwi.js';

const invalid = (msg) => { throw new MoistureError(msg); };
const HOUR = 3600_000;
const TABLE_LIMIT_M = 2000 * 0.3048; // the tables apply up to 2000 ft above or below the weather point (Rothermel 1983, p. 14)
const HEIGHTS = [-450, 0, 450]; // a height inside each class of the tables: below, level, above (metres)
const LEVEL_M = 1000 * 0.3048;
const BAND_M = 50; // cells within the same 50 m of height share their weather

// Calibration of 4.7.9: points of moisture per ln(1 + mm), and hours in which the memory of rain falls to 1/e.
export const RAIN = Object.freeze({ gain: 7.54, memoryHours: 24, historyHours: 120 });
// Limits of the result. No fuel model of Argus burns above 45 %, so a higher value changes nothing.
export const PERCENT = Object.freeze({ min: 1, max: 60 });
// Vapour pressure deficit (kPa) from which the FFMC begins to replace the tables, and at which it has replaced them (4.7.12). A choice of Argus, not a published rule.
export const DAMP = Object.freeze({ begins: 1, full: 0.5 });
// Rain after which MK5 was found too dry (4.7.11).
const WET_MM = 1, WET_HOURS = 48;
const clamp = (v) => Math.min(PERCENT.max, Math.max(PERCENT.min, v));

const number = (v, name, lo, hi) => { if (typeof v !== 'number' || !(v >= lo && v <= hi)) invalid(`${name} must be a number from ${lo} to ${hi}`); return v; };

/**
 * MK5, the moisture equation of the McArthur Mark 5 grassland meter at full curing (Noble et al. 1980, p. 202), in percent.
 * Below 0 degrees the value at 0 is used: the equation has no meaning near -6.
 */
export function mk5(tempC, rh) {
  const t = Math.max(0, number(tempC, 'tempC', -90, 70)), h = number(rh, 'rh', 0, 100);
  return (97.7 + 4.06 * h) / (t + 6) - 0.00854 * h;
}

/** Vapour pressure deficit in kPa: how dry the air is. Used only to compare one hour with another. */
export function airDryness(tempC, rh) {
  const t = number(tempC, 'tempC', -90, 70), h = number(rh, 'rh', 0, 100);
  return 0.6112 * Math.exp(17.62 * t / (243.12 + t)) * (1 - h / 100);
}

/** Rain remembered at each hour (mm): every hour's rain counts less as it ages. rain[i] = mm fallen in the hour that ends at time i. */
export function rainMemory(rain) {
  if (!Array.isArray(rain) || !rain.length) invalid('rain must be a list of hourly amounts');
  const keep = Math.exp(-1 / RAIN.memoryHours);
  let sum = 0;
  return rain.map((mm, i) => (sum = sum * keep + number(mm, `rain at hour ${i}`, 0, 500)));
}

/** Points of moisture added in forest for the rain remembered. */
export const rainTerm = (mm) => RAIN.gain * Math.log(1 + number(mm, 'rain remembered', 0, 1e5));

/** Share of the FFMC in the forest estimate, 0 in dry air to 1 in damp air. */
export const dampShare = (kPa) => Math.min(1, Math.max(0, (DAMP.begins - number(kPa, 'vapour pressure deficit', 0, 30)) / (DAMP.begins - DAMP.full)));

/** Moisture (%) of the FFMC of FWI2025 for hours start to end - 1, from the RAIN.historyHours before the run: enough, since the code forgets its start in days. */
export function ffmcMoisture(w, place, start, end) {
  const from = Math.max(0, start - RAIN.historyHours);
  const hours = w.time.slice(from, end).map((time, k) => ({ time, temp: w.temp[from + k], rh: w.rh[from + k], ws: w.speed[from + k], prec: w.rain[from + k] }));
  let rows;
  try { rows = runFwi(hours, { lat: place.latitude, lon: place.longitude }).rows; } catch (err) { invalid(`the FFMC cannot be worked out: ${err.message}`); }
  return rows.slice(start - from).map((r) => ffmcToMoisture(r.ffmc));
}

// True if 48 hours up to any hour of the run hold WET_MM of rain or more; null if an hour of rain is missing.
function recentRain(rain, start, end) {
  const from = start - WET_HOURS + 1;
  if (!Array.isArray(rain) || from < 0 || !rain.slice(from, end).every((mm) => typeof mm === 'number' && mm >= 0)) return null;
  for (let i = start; i < end; i++) if (rain.slice(i - WET_HOURS + 1, i + 1).reduce((a, b) => a + b, 0) >= WET_MM - 1e-9) return true;
  return false;
}

function checkWeather(w, withRain) {
  if (w === null || typeof w !== 'object') invalid('weather must be an object');
  for (const k of ['time', 'temp', 'rh', ...(withRain ? ['rain', 'speed'] : [])]) {
    if (!Array.isArray(w[k]) || w[k].length < 1 || w[k].length !== w.time?.length) invalid(`weather needs an hourly list of ${k}, as long as the others`);
  }
  w.time.forEach((t, i) => {
    if (typeof t !== 'number' || !Number.isFinite(t) || (i && t - w.time[i - 1] !== HOUR)) invalid('weather times must follow each other hour by hour');
  });
}

const tableReading = (tables, w, i, place, cell) => {
  const solar = new Date(w.time[i] + (place.longitude / 15) * HOUR); // the tables use local solar time
  const hour = solar.getUTCHours();
  const r = fineDeadMoisture(tables, { ...cell, tempC: w.temp[i], rh: w.rh[i], month: solar.getUTCMonth() + 1, hour, latitude: place.latitude });
  if (r.percent === null) invalid(`the moisture tables do not apply here (${r.reason})`);
  return { percent: r.percent, atLeast: r.atLeast, hour };
};

/**
 * Forest, Argus mode, in percent for hours start to end - 1.
 * Evening rule: from 20:00 to 07:59 solar time the table value is not allowed below that of the last daytime hour,
 * unless the air is drier than it was then. The rain term is added after it.
 * In damp air the result gives way to the moisture of the FFMC, which remembers the days before (4.7.12). fine: that moisture, hour by hour.
 */
export function forestSeries(tables, w, place, cell, start, end, fine = ffmcMoisture(w, place, start, end)) {
  const memory = rainMemory(w.rain.slice(0, end));
  const out = [];
  let last = null; // last daytime hour: { percent, dryness }
  for (let i = Math.max(0, start - 24); i < end; i++) {
    const r = tableReading(tables, w, i, place, { ...cell, shaded: true });
    const dryness = airDryness(w.temp[i], w.rh[i]);
    let base = r.percent;
    if (r.hour >= 8 && r.hour < 20) last = { percent: base, dryness };
    else if (last && base < last.percent && dryness <= last.dryness) base = last.percent;
    if (i < start) continue;
    const tabled = base + rainTerm(memory[i]);
    out.push(clamp(tabled + dampShare(dryness) * (fine[i - start] - tabled)));
  }
  return out;
}

// 10-h and 100-h fuel: 1 and 2 points above 1-h, a first approximation (Rothermel 1983, p. 14).
const moistureSet = (percent, live) => ({ h1: percent / 100, h10: (percent + 1) / 100, h100: (percent + 2) / 100, herb: live.herb, woody: live.woody });

/**
 * The moisture of a run, in the shape the engine takes: { classOf, series }, and what the page must tell about it.
 *   mode: 'argus' or 'reference'. tables: from loadMoistureTables. place: { latitude, longitude }.
 *   weather: { time (ms UTC), temp (deg C), rh (%), rain (mm in the hour before) and speed (wind at 10 m, km/h; both: argus with forest), cloud (%, reference) }, hourly, with the hours
 *     before the run in it; start: position of the first hour of the run; hours: length of the run. Forest in argus mode needs RAIN.historyHours before start.
 *   byHeight (optional, argus only): forecasts at two heights or more, lowest first (orderByHeight in heights.js), each { elevation, time, temp, rh, rain, speed } with the
 *     hours of `weather`. Every cell then takes the weather at its own height, and `weather` and stationM are not used for it.
 *   grid: { nx, ny, cs }; Z: heights (m); stationM: height of the weather point, or null if unknown (then every cell counts as level with it);
 *   fuel: 0 = cannot burn; forest: 1 where trees stand over the fuel, 0 elsewhere. live: { herb, woody } as fractions.
 * notes: { noStation, heights: null or { count, low, high } of the forecasts used, classes: one entry per series, so that the page speaks only of cells the fire
 *   reached: { wet: shrubs or grass within 48 hours of 1 mm of rain or more, which MK5 does not see (null: rain not known; argus only), far: beyond the height limit
 *   of the tables, read with the nearest height class, atLeast: a table value was "25 or more" } }.
 */
export function moistureFromWeather({ mode, tables, place, weather, start, hours, grid, Z, stationM, fuel, forest, live, byHeight = null }) {
  if (mode !== 'argus' && mode !== 'reference') invalid('mode must be reference or argus');
  const argus = mode === 'argus';
  if (!place || typeof place !== 'object') invalid('place must have a latitude and a longitude');
  number(place.latitude, 'latitude', -90, 90); number(place.longitude, 'longitude', -180, 180);
  if (!live || typeof live !== 'object') invalid('live moisture is missing');
  number(live.herb, 'live herbaceous moisture', 0.01, 3); number(live.woody, 'live woody moisture', 0.01, 3);
  if (!grid || !(grid.nx >= 1) || !(grid.ny >= 1) || !(grid.cs > 0)) invalid('grid is not valid');
  const cells = grid.nx * grid.ny;
  for (const [v, name] of [[Z, 'heights'], [fuel, 'fuel'], [forest, 'forest']]) if (!v || v.length !== cells) invalid(`${name} must have one value per cell`);
  if (stationM !== null) number(stationM, 'height of the weather point', -500, 9000);
  let anyForest = false;
  for (let i = 0; i < cells; i++) {
    if (forest[i] !== 0 && forest[i] !== 1) invalid('forest must be 0 or 1 in every cell');
    if (forest[i] === 1 && fuel[i] > 0) anyForest = true;
  }
  checkWeather(weather, argus && anyForest);
  if (byHeight !== null) {
    if (!argus || !Array.isArray(byHeight) || byHeight.length < 2) invalid('weather by height needs argus mode and two heights or more');
    byHeight.forEach((w, k) => {
      checkWeather(w, anyForest);
      number(w.elevation, 'height of a forecast', -500, 9000);
      if (k && !(w.elevation > byHeight[k - 1].elevation)) invalid('forecasts must go from the lowest to the highest');
      if (w.time.length !== weather.time.length || w.time[start] !== weather.time[start]) invalid('forecasts by height must have the hours of the run');
    });
  }
  if (!Number.isInteger(start) || start < 0 || !Number.isInteger(hours) || hours < 1 || start + hours > weather.time.length) invalid('the weather does not cover the run');
  if (argus && anyForest && start < RAIN.historyHours) invalid(`the rain of the ${RAIN.historyHours} hours before the run is needed`);
  const cloudy = argus ? false : number(weather.cloud?.[start], 'cloud cover at the first hour', 0, 100) >= 50;

  const { slope, aspect } = slopeAspect({ Z, nx: grid.nx, ny: grid.ny, csx: grid.cs, csy: grid.cs });
  const classOf = new Uint16Array(cells), series = [], known = new Map();
  const low = byHeight ? byHeight[0].elevation : stationM, high = byHeight ? byHeight[byHeight.length - 1].elevation : stationM;
  const notes = { noStation: low === null, heights: byHeight && { count: byHeight.length, low, high }, classes: [] };
  const bands = new Map();
  const weatherIn = (band) => {
    if (!byHeight) return weather;
    if (!bands.has(band)) bands.set(band, weatherAtHeight(byHeight, Math.min(high, low + band * BAND_M)));
    return bands.get(band);
  };
  const fines = new Map(); // FFMC moisture of each band of height
  const fineIn = (band) => {
    if (!fines.has(band)) fines.set(band, ffmcMoisture(weatherIn(band), place, start, start + hours));
    return fines.get(band);
  };
  const seriesOf = (cell, far, band) => {
    const w = weatherIn(band);
    const note = { wet: argus && cell === null ? recentRain(w.rain, start, start + hours) : false, far, atLeast: false };
    notes.classes.push(note);
    if (argus) {
      const percents = cell === null
        ? Array.from({ length: hours }, (_, h) => clamp(mk5(w.temp[start + h], w.rh[start + h])))
        : forestSeries(tables, w, place, cell, start, start + hours, fineIn(band));
      return percents.map((p) => moistureSet(p, live));
    }
    const r = tableReading(tables, w, start, place, cell);
    note.atLeast = r.atLeast;
    return [moistureSet(r.percent, live)];
  };
  for (let i = 0; i < cells; i++) {
    if (!(fuel[i] > 0)) continue; // class 0, never read
    const inside = low === null ? 0 : Math.min(high, Math.max(low, Z[i])); // the height whose weather the cell takes
    const band = byHeight ? Math.round((inside - low) / BAND_M) : 0;
    let key = `${band}`, cell = null, far = false;
    if (!argus || forest[i] === 1) {
      const above = low === null ? 0 : Z[i] - inside; // what the forecasts do not cover is left to the height classes of the tables
      far = Math.abs(above) > TABLE_LIMIT_M;
      const height = Math.abs(above) <= LEVEL_M ? 1 : above < 0 ? 0 : 2;
      const facing = (Math.round(aspect[i] / 90) % 4) * 90;
      const shaded = argus || cloudy || forest[i] === 1;
      const steep = !shaded && Math.round(slope[i] * 100) > 30; // the shaded tables do not depend on slope
      key = `${band} ${facing} ${height} ${shaded} ${steep} ${far}`;
      cell = { aspect: facing, slopePercent: steep ? 40 : 0, shaded, elevationDiffM: HEIGHTS[height] };
    }
    let n = known.get(key);
    if (n === undefined) { n = series.push(seriesOf(cell, far, band)) - 1; known.set(key, n); }
    classOf[i] = n;
  }
  if (!series.length) invalid('no cell of the grid can burn');
  return { moisture: { classOf, series }, notes };
}
