// Page helpers for a Rothermel run: the lists the controls offer, the job sent to the worker, and the numbers read
// back from the arrival times. No page code here, so each part is tested on its own (SPREAD_MODEL.md, sections 9 and 11).
import { loadFuelModels } from './fuels.js';
import { loadMoistureScenarios, loadMoistureTables, scenarioMoisture } from './moisture.js';
import { moistureFromWeather, RAIN } from './moisture-hourly.js';
import { slopeAspect } from './terrain.js';

export const MODES = Object.freeze(['reference', 'argus']);
export const HOURS = Object.freeze([3, 6, 12, 24]);
export const FROM_WEATHER = 'weather'; // dead fuel moisture worked out from the forecast, instead of a scenario
const FAR = 1e8; // arrival times from the engine: 1e9 = never

function invalid(msg) { throw new RangeError(msg); }

/**
 * Checks the three data files and returns what the controls offer.
 * fuelFiles: [{ group: 'portugal', file, variant }, { group: 'scott-burgan', file }]; scenarios: the moisture scenario file;
 * tables: the Rothermel moisture tables (without them, moisture from the weather is not offered).
 * Every file is checked whole; a bad one stops the page with a message naming the problem.
 */
export function loadChoices(fuelFiles, scenariosFile, tablesFile) {
  if (!Array.isArray(fuelFiles) || fuelFiles.length < 1) invalid('no fuel model files');
  const fuels = [];
  const seen = new Set();
  for (const f of fuelFiles) {
    if (!f || typeof f.group !== 'string' || !f.group) invalid('a fuel file needs a group name');
    const models = loadFuelModels(f.file, f.variant);
    for (const [code, model] of models) {
      const id = `${f.group}:${code}`;
      if (seen.has(id)) invalid(`fuel model ${id} appears twice`);
      seen.add(id);
      fuels.push({ id, group: f.group, code, number: model.number, model });
    }
  }
  const scenarios = loadMoistureScenarios(scenariosFile);
  return { fuels, scenarios, tables: tablesFile === undefined ? null : loadMoistureTables(tablesFile) };
}

/** The moisture values a pair of scenarios stands for, in percent, for showing next to the menus. */
export function moisturePercents(scenarios, dead, live) {
  const m = scenarioMoisture(scenarios, dead, live);
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Math.round(v * 100)]));
}

// Cells without a height take that of the nearest cell that has one (spreading outwards, ring by ring). The engine
// works slope out from the neighbouring cells, so a 0 left there would look like a cliff. They stay unburnable.
function fillGaps(Z, noData, nx, ny) {
  const out = Float64Array.from(Z);
  const done = Uint8Array.from(noData, (none) => (none ? 0 : 1));
  const queue = [];
  for (let i = 0; i < out.length; i++) if (done[i]) queue.push(i);
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q], x = i % nx, y = (i - x) / nx;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xn = x + dx, yn = y + dy, n = yn * nx + xn;
      if (xn < 0 || yn < 0 || xn >= nx || yn >= ny || done[n]) continue;
      out[n] = out[i];
      done[n] = 1;
      queue.push(n);
    }
  }
  return out;
}

// Every cell of the grid takes the one model chosen; a cell with no height cannot burn.
function oneFuel(choice, choices, noData) {
  if (typeof choice.noTrees !== 'boolean') invalid('noTrees must be true or false');
  const fuel = choices.fuels.find((f) => f.id === choice.fuelId);
  if (!fuel) invalid('unknown fuel model');
  return {
    models: [fuel.model],
    fuel: Float64Array.from(noData, (none) => (none ? 0 : 1)),
    noTrees: new Float64Array(noData.length).fill(choice.noTrees ? 1 : 0),
  };
}

// Each cell takes the model of its land cover class. It cannot burn if the class does not, if the map has nothing
// there (-1) or if it has no height. A fire cannot start on such a cell: the error code tells the two cases apart.
function fuelFromLandcover({ cls, classes, group }, choices, noData, start) {
  if (!cls || cls.length !== noData.length) invalid('the land cover does not match the grid');
  if (!Array.isArray(classes)) invalid('the list of land cover classes is missing');
  const models = [], numbers = new Map();
  const fuel = new Float64Array(cls.length), noTrees = new Float64Array(cls.length);
  for (let i = 0; i < cls.length; i++) {
    if (cls[i] === -1) continue;
    const c = classes[cls[i]];
    if (!c) invalid(`unknown land cover class ${cls[i]}`);
    if (c.fuel === null || noData[i]) continue;
    let n = numbers.get(c.fuel);
    if (n === undefined) {
      const found = choices.fuels.find((f) => f.id === `${group}:${c.fuel}`);
      if (!found) invalid(`the land cover map needs a fuel model that is not loaded: ${c.fuel}`);
      n = models.push(found.model);
      numbers.set(c.fuel, n);
    }
    fuel[i] = n;
    noTrees[i] = c.trees === 'forest' ? 0 : 1;
  }
  if (!(fuel[start] > 0)) {
    const err = new RangeError('the fire cannot start on ground that cannot burn');
    err.code = cls[start] === -1 ? 'OUTSIDE_MAP' : 'NO_FUEL';
    throw err;
  }
  return { models, fuel, noTrees };
}

// Moisture from the forecast, cell by cell. A forecast without the rain or cloud it needs is refused with its own code: neither is guessed.
function weatherMoisture({ choice, choices, grid, weather, startIndex, place }, Z, ground) {
  if (!choices.tables) invalid('the moisture tables are not loaded');
  const { herb, woody } = scenarioMoisture(choices.scenarios, 'D2', choice.live);
  const forest = ground.noTrees.map((none) => 1 - none);
  const known = (list, from, to) => Array.isArray(list) && from >= 0 && list.length >= to && list.slice(from, to).every((v) => typeof v === 'number');
  const argus = choice.mode === 'argus';
  const enough = argus
    ? !forest.some((f, i) => f === 1 && ground.fuel[i] > 0) || (startIndex >= RAIN.historyHours && known(weather.rain, 0, startIndex + choice.hours))
    : known(weather.cloud, startIndex, startIndex + 1);
  if (!enough) {
    const err = new RangeError(argus ? 'the forecast has no complete rain record for the days before the fire' : 'the forecast has no cloud cover for the first hour');
    err.code = 'NO_MOISTURE_WEATHER';
    throw err;
  }
  return moistureFromWeather({ mode: choice.mode, tables: choices.tables, place, weather, start: startIndex, hours: choice.hours, grid, Z,
    stationM: weather.elevation ?? null, fuel: ground.fuel, forest, live: { herb, woody } });
}

/**
 * The job for the worker's `rothermel` kind.
 *   choice: { mode, fuelId, dead, live, hours, noTrees (true: no trees over the fuel; some models have a second wind adjustment for that) }; choices: from loadChoices; grid: { nx, ny, cs, centreCell };
 *   terrain: { Z, noData } from gridElevation; a cell with no height cannot burn.
 *   weather: parseForecast result; startIndex: first forecast hour of the run.
 *   choice.dead: D1 to D4, or FROM_WEATHER: then place { latitude, longitude } is needed, and the forecast must hold the days before the run.
 *   landcover: optional { cls (from gridLandcover), classes (of the crosswalk), group (fuel file group of its models) }.
 *   With it, fuel and tree cover come from the map, and choice.fuelId and choice.noTrees are not used.
 * moistureNotes: what the page must tell about moisture from the weather (moisture-hourly.js), or null with a scenario.
 * The month is the UTC month of the first hour. Reference mode takes the first hour of weather only (the engine does that).
 */
export function buildJob({ choice, choices, grid, terrain, weather, startIndex, landcover, place }) {
  if (!choice || !MODES.includes(choice.mode)) invalid('mode must be reference or argus');
  if (!HOURS.includes(choice.hours)) invalid(`hours must be one of ${HOURS.join(', ')}`);
  if (!grid || !(grid.nx >= 1) || !(grid.ny >= 1) || !(grid.cs > 0) || !Array.isArray(grid.centreCell)) invalid('grid is not valid');
  if (!weather || !Array.isArray(weather.time) || !Number.isInteger(startIndex) || startIndex < 0
    || startIndex + choice.hours > weather.time.length) invalid('the forecast does not cover the chosen hours');
  const month = new Date(weather.time[startIndex]).getUTCMonth() + 1;
  if (!(month >= 1 && month <= 12)) invalid('the forecast time is not valid');
  const cells = grid.nx * grid.ny;
  if (!terrain || !terrain.Z || !terrain.noData || terrain.Z.length !== cells || terrain.noData.length !== cells) invalid('the ground heights do not match the grid');
  const end = startIndex + choice.hours;
  const [cx, cy] = grid.centreCell;
  const ground = landcover ? fuelFromLandcover(landcover, choices, terrain.noData, cy * grid.nx + cx) : oneFuel(choice, choices, terrain.noData);
  const Z = fillGaps(terrain.Z, terrain.noData, grid.nx, grid.ny);
  const { moisture, notes } = choice.dead === FROM_WEATHER
    ? weatherMoisture({ choice, choices, grid, weather, startIndex, place }, Z, ground)
    : { moisture: scenarioMoisture(choices.scenarios, choice.dead, choice.live), notes: null };
  return {
    mode: choice.mode,
    models: ground.models,
    nx: grid.nx, ny: grid.ny, cs: grid.cs,
    Z,
    fuel: ground.fuel,
    noTrees: ground.noTrees,
    src: [grid.centreCell],
    weather: { wind10Kmh: weather.speed.slice(startIndex, end), windFromDeg: weather.wdir.slice(startIndex, end) },
    moisture,
    moistureNotes: notes,
    month,
    minutes: choice.hours * 60,
  };
}

/**
 * Slope and facing direction at a point, from the 3 x 3 cells of cs metres around it, as the engine computes them.
 * Returns { degrees, percent, faces }: faces is the downhill compass bearing, or null on ground that rounds to flat.
 */
export function pointSlope(Z, cs) {
  if (!Z || Z.length !== 9) invalid('slope at a point needs the 3 x 3 heights around it');
  const { slope, aspect } = slopeAspect({ Z, nx: 3, ny: 3, csx: cs, csy: cs });
  const percent = slope[4] * 100;
  return { degrees: Math.atan(slope[4]) * 180 / Math.PI, percent, faces: Math.round(percent) === 0 ? null : aspect[4] };
}

/** Burnt area (ha) at the end of each hour: cumulative, from the arrival times (minutes). */
export function burntAreaPerHour(T, hours, cs) {
  if (!T || typeof T.length !== 'number') invalid('arrival times missing');
  if (!Number.isInteger(hours) || hours < 1) invalid('hours must be a whole number of 1 or more');
  if (!(cs > 0)) invalid('cell size must be more than 0');
  const counts = new Float64Array(hours);
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    if (!(t >= 0) || t >= FAR) continue; // never reached (also catches NaN)
    counts[Math.min(hours - 1, Math.max(0, Math.ceil(t / 60) - 1))] += 1;
  }
  for (let h = 1; h < hours; h++) counts[h] += counts[h - 1];
  const ha = cs * cs / 1e4;
  return counts.map((c) => c * ha);
}

// Fireline intensity classes: the lower limit (kW/m) of classes 2 to 5 of the Portuguese fire danger
// interpretation table, from low (position 0) to extreme (position 4).
export const INTENSITY_LIMITS = Object.freeze([500, 2000, 4000, 10000]);

/** The class (0 to 4) of a fireline intensity in kW/m. */
export function intensityClass(kw) {
  if (typeof kw !== 'number' || !(kw >= 0)) invalid('intensity must be a number of 0 or more');
  return INTENSITY_LIMITS.filter((limit) => kw >= limit).length;
}

/**
 * Burnt area in each intensity class: five of { ha, percent }, percent of the cells that have an intensity, or null if
 * none has one.
 */
export function classAreas(values, cs) {
  if (!values || typeof values.length !== 'number') invalid('behaviour values missing');
  if (!(cs > 0)) invalid('cell size must be more than 0');
  const counts = new Array(INTENSITY_LIMITS.length + 1).fill(0);
  let n = 0;
  for (const v of values) {
    if (!(v >= 0 && Number.isFinite(v))) continue;
    counts[intensityClass(v)] += 1;
    n += 1;
  }
  return n ? counts.map((c) => ({ ha: c * cs * cs / 1e4, percent: 100 * c / n })) : null;
}

/**
 * Average, high (95 % of cells are at or below it) and maximum of one behaviour value over the burnt cells,
 * or null if no cell has one. NaN (not reached, or where the fire started) is left out.
 */
export function summarise(values) {
  if (!values || typeof values.length !== 'number') invalid('behaviour values missing');
  const v = Float64Array.from(values).filter((x) => x >= 0 && Number.isFinite(x)).sort();
  if (!v.length) return null;
  let sum = 0;
  for (const x of v) sum += x;
  return { mean: sum / v.length, high: v[Math.ceil(v.length * 95 / 100) - 1], max: v[v.length - 1] };
}

export const SECTORS = Object.freeze(['head', 'flank', 'back']);

// The burnt cells up to a time, on a grid with a frame of one unburnt cell all round, and which of the unburnt cells
// connect to that frame: those are outside the fire, the rest are unburnt patches inside it.
function edgeGrid(T, nx, ny, until) {
  if (!T || T.length !== nx * ny) invalid('arrival times do not match the grid');
  const w = nx + 2, h = ny + 2;
  const burnt = (x, y) => {
    if (x < 1 || y < 1 || x > nx || y > ny) return false;
    const t = T[(y - 1) * nx + x - 1];
    return t >= 0 && t < FAR && t <= until;
  };
  const outside = new Uint8Array(w * h);
  const queue = [0];
  outside[0] = 1;
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q], x = i % w, y = (i - x) / w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xn = x + dx, yn = y + dy, n = yn * w + xn;
      if (xn < 0 || yn < 0 || xn >= w || yn >= h || outside[n] || burnt(xn, yn)) continue;
      outside[n] = 1;
      queue.push(n);
    }
  }
  return { w, h, outside };
}

// Marching squares: every piece of the outer edge, with its length in cells, the top left corner of its 2 x 2 block
// and the four corners inside the fire.
function edgePieces({ w, h, outside }, piece) {
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const corners = [y * w + x, y * w + x + 1, (y + 1) * w + x, (y + 1) * w + x + 1];
      const [a, b, c, d] = corners.map((i) => 1 - outside[i]);
      const n = a + b + c + d;
      if (n === 0 || n === 4) continue;
      const length = n !== 2 ? Math.SQRT1_2 : (a === d ? Math.SQRT2 : 1);
      piece(length, x, y, corners.filter((i) => !outside[i]));
    }
  }
}

/**
 * Length in metres of the outer edge of the burnt area at a time (minutes; the whole run if left out). Unburnt patches
 * inside the fire are not counted. The line runs half way between burnt and unburnt cell centres.
 */
export function perimeterMetres(T, nx, ny, cs, until = FAR) {
  if (!(cs > 0)) invalid('cell size must be more than 0');
  let length = 0;
  edgePieces(edgeGrid(T, nx, ny, until), (l) => { length += l; });
  return length * cs;
}

/**
 * The outer edge of the burnt area at the end of each hour, as line segments [[x0, y0], [x1, y1]] in cell units from
 * the north west corner of the grid (cell centres are at .5). The same line that perimeterMetres measures.
 */
export function hourContours(T, nx, ny, hours) {
  if (!Number.isInteger(hours) || hours < 1) invalid('hours must be a whole number of 1 or more');
  const w = nx + 2;
  return Array.from({ length: hours }, (_, hour) => {
    const lines = [];
    edgePieces(edgeGrid(T, nx, ny, (hour + 1) * 60), (length, x, y, inside) => {
      const [a, b, c, d] = [y * w + x, y * w + x + 1, (y + 1) * w + x, (y + 1) * w + x + 1].map((i) => inside.includes(i));
      // Middle of each side of the 2 x 2 block that the edge crosses.
      const top = a !== b && [x, y - 0.5], bottom = c !== d && [x, y + 0.5];
      const left = a !== c && [x - 0.5, y], right = b !== d && [x + 0.5, y];
      const ends = [top, right, bottom, left].filter(Boolean);
      if (ends.length === 2) lines.push(ends);
      else if (a) lines.push([top, left], [right, bottom]); // two corners touching only diagonally
      else lines.push([top, right], [left, bottom]);
    });
    return lines;
  });
}

/**
 * The routes the fire went on travelling along. from holds, for each cell, the cell its fire came from (-1 where it
 * started or never arrived). A step is kept if the cell it ends in leads on to at least `share` of the burnt cells,
 * itself included. Returns segments [[x0, y0], [x1, y1]] in cell units, cell centres at .5.
 */
export function majorPaths(T, from, nx, share = 0.05) {
  if (!T || !from || T.length !== from.length) invalid('travel paths do not match the arrival times');
  if (!Number.isInteger(nx) || nx < 1 || T.length % nx) invalid('grid size does not match');
  if (!(share > 0 && share <= 1)) invalid('share must be more than 0 and at most 1');
  const reached = [];
  for (let i = 0; i < T.length; i++) if (T[i] >= 0 && T[i] < FAR) reached.push(i);
  reached.sort((a, b) => T[b] - T[a]); // latest first, so each cell is complete before it is added to its origin
  const leads = new Uint32Array(T.length);
  for (const i of reached) {
    leads[i] += 1;
    const p = from[i];
    if (p === -1) continue;
    if (!(Number.isInteger(p) && p >= 0 && T[p] < T[i])) invalid('a travel path does not lead back in time');
    leads[p] += leads[i];
  }
  const least = Math.max(2, share * reached.length);
  const centre = (i) => [(i % nx) + 0.5, Math.floor(i / nx) + 0.5];
  return reached.filter((i) => from[i] >= 0 && leads[i] >= least).map((i) => [centre(from[i]), centre(i)]);
}

export const PARTS = Object.freeze(['head', 'flank', 'back']);
const NORMAL_REACH = 4; // cells looked at on each side to find which way a piece of edge faces

/**
 * The outer edge at the end of the run: its length, the length in each intensity class, and its head, flanks and back
 * with their length and average rate, flame length and intensity. A piece of edge is head where it faces within 45
 * degrees of the direction of fastest spread there, back where it faces more than 135 degrees from it, flank otherwise.
 * A part with no edge is null.
 */
export function edgeSummary({ T, rate, flame, intensity, heading }, nx, ny, cs) {
  if (!rate || !flame || !intensity || !heading) invalid('behaviour values missing');
  if (!(cs > 0)) invalid('cell size must be more than 0');
  const grid = edgeGrid(T, nx, ny, FAR);
  const { w, h, outside } = grid;
  const byClass = new Array(INTENSITY_LIMITS.length + 1).fill(0);
  const sums = PARTS.map(() => ({ length: 0, rate: 0, flame: 0, intensity: 0 }));
  let total = 0;
  edgePieces(grid, (length, x, y, inside) => {
    total += length;
    const cells = inside.map((i) => (Math.floor(i / w) - 1) * nx + (i % w) - 1).filter((c) => intensity[c] >= 0);
    if (!cells.length) return; // only the cell where the fire started
    const mean = (v) => cells.reduce((s, c) => s + v[c], 0) / cells.length;
    // The edge faces where the outside cells around it lie (compass bearing, row 0 north).
    let east = 0, south = 0;
    for (let dy = -NORMAL_REACH; dy <= NORMAL_REACH + 1; dy++) {
      for (let dx = -NORMAL_REACH; dx <= NORMAL_REACH + 1; dx++) {
        const xn = Math.max(0, Math.min(w - 1, x + dx)), yn = Math.max(0, Math.min(h - 1, y + dy));
        if (outside[yn * w + xn]) { east += dx - 0.5; south += dy - 0.5; }
      }
    }
    const faces = Math.atan2(east, -south) * 180 / Math.PI;
    const angle = Math.abs(((faces - heading[cells[0]]) % 360 + 540) % 360 - 180);
    const part = sums[angle <= 45 ? 0 : angle > 135 ? 2 : 1];
    const kw = mean(intensity);
    byClass[intensityClass(kw)] += length * cs;
    part.length += length; part.rate += length * mean(rate); part.flame += length * mean(flame); part.intensity += length * kw;
  });
  return {
    metres: total * cs,
    byClass,
    parts: Object.fromEntries(sums.map((s, k) => [PARTS[k], s.length
      ? { metres: s.length * cs, rate: s.rate / s.length, flame: s.flame / s.length, intensity: s.intensity / s.length }
      : null])),
  };
}

/**
 * Shape of the burnt area: run (metres from where it started to the farthest burnt cell), length (the longest extent
 * in any direction), width (the extent across it) and ratio length / width. origin: [x, y] cell. Null if nothing burnt.
 */
export function fireShape(T, nx, ny, cs, origin) {
  if (!T || T.length !== nx * ny) invalid('arrival times do not match the grid');
  if (!(cs > 0)) invalid('cell size must be more than 0');
  if (!Array.isArray(origin)) invalid('the starting cell is missing');
  const xs = [], ys = [];
  const burnt = (x, y) => x >= 0 && y >= 0 && x < nx && y < ny && T[y * nx + x] >= 0 && T[y * nx + x] < FAR;
  let run = 0;
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      if (!burnt(x, y)) continue;
      run = Math.max(run, Math.hypot(x - origin[0], y - origin[1]));
      if (burnt(x - 1, y) && burnt(x + 1, y) && burnt(x, y - 1) && burnt(x, y + 1)) continue; // inside: never an extreme
      xs.push(x); ys.push(y);
    }
  }
  if (!xs.length) return null;
  const extent = (degrees) => {
    const c = Math.cos(degrees * Math.PI / 180), s = Math.sin(degrees * Math.PI / 180);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < xs.length; i++) {
      const p = xs[i] * c + ys[i] * s;
      if (p < lo) lo = p;
      if (p > hi) hi = p;
    }
    return (hi - lo + 1) * cs; // + 1: a cell has a size
  };
  let length = 0, along = 0;
  for (let a = 0; a < 180; a += 2) {
    const l = extent(a);
    if (l > length) { length = l; along = a; }
  }
  const width = extent(along + 90);
  return { run: run * cs, length, width, ratio: length / width };
}

/** For each hour, the high value (see summarise) of a behaviour among the cells first reached in that hour, or null. */
export function highPerHour(T, values, hours) {
  if (!T || !values || T.length !== values.length) invalid('behaviour values do not match the arrival times');
  if (!Number.isInteger(hours) || hours < 1) invalid('hours must be a whole number of 1 or more');
  const lists = Array.from({ length: hours }, () => []);
  for (let i = 0; i < T.length; i++) {
    if (T[i] >= 0 && T[i] < FAR && values[i] >= 0) lists[Math.min(hours - 1, Math.max(0, Math.ceil(T[i] / 60) - 1))].push(values[i]);
  }
  return lists.map((list) => summarise(list)?.high ?? null);
}

/**
 * True if a worker answer holds the arrival times and every behaviour value, one per cell. An older worker kept by
 * the browser answers in another shape.
 */
export function isRunResult(result, cells) {
  return !!result && ['T', 'rate', 'flame', 'intensity', 'heat', 'heading', 'from'].every((k) => ArrayBuffer.isView(result[k]) && result[k].length === cells);
}

/** What a person must know about a run before reading its numbers, as translated lines. */
export function runNotes(r, t) {
  const notes = [];
  if (reachedEdge(r.T, r.nx, r.ny)) notes.push(t('sim.edge'));
  if (r.noHeight) notes.push(t('sim.no_height_cells', { n: r.noHeight }));
  if (r.noIrrigation) notes.push(t('sim.no_irrigation'));
  return notes;
}

/** True if the fire reached a cell on the border of the grid, so it would have continued outside it. */
export function reachedEdge(T, nx, ny) {
  if (!T || T.length !== nx * ny) invalid('arrival times do not match the grid');
  const hit = (i) => T[i] >= 0 && T[i] < FAR;
  for (let x = 0; x < nx; x++) if (hit(x) || hit((ny - 1) * nx + x)) return true;
  for (let y = 0; y < ny; y++) if (hit(y * nx) || hit(y * nx + nx - 1)) return true;
  return false;
}

/**
 * Smallest box of grid cells holding every cell reached by the fire: { x0, x1, y0, y1 } (cell indices, inclusive),
 * or null if no cell was reached.
 */
export function burntBounds(T, nx, ny) {
  if (!T || T.length !== nx * ny) invalid('arrival times do not match the grid');
  let x0 = nx, x1 = -1, y0 = ny, y1 = -1;
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      const t = T[y * nx + x];
      if (!(t >= 0) || t >= FAR) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x0, x1, y0, y1 };
}
