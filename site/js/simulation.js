// Page helpers for a Rothermel run: the lists the controls offer, the job sent to the worker, and the numbers read
// back from the arrival times. No page code here, so each part is tested on its own (SPREAD_MODEL.md, sections 9 and 11).
import { loadFuelModels } from './fuels.js';
import { loadMoistureScenarios, scenarioMoisture } from './moisture.js';
import { slopeAspect } from './terrain.js';

export const MODES = Object.freeze(['reference', 'argus']);
export const HOURS = Object.freeze([3, 6, 12, 24]);
const FAR = 1e8; // arrival times from the engine: 1e9 = never

function invalid(msg) { throw new RangeError(msg); }

/**
 * Checks the three data files and returns what the controls offer.
 * fuelFiles: [{ group: 'portugal', file, variant }, { group: 'scott-burgan', file }]; scenarios: the moisture scenario file.
 * Every file is checked whole; a bad one stops the page with a message naming the problem.
 */
export function loadChoices(fuelFiles, scenariosFile) {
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
  return { fuels, scenarios };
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

/**
 * The job for the worker's `rothermel` kind.
 *   choice: { mode, fuelId, dead, live, hours, noTrees (true: no trees over the fuel; some models have a second wind adjustment for that) }; choices: from loadChoices; grid: { nx, ny, cs, centreCell };
 *   terrain: { Z, noData } from gridElevation; a cell with no height cannot burn.
 *   weather: parseForecast result; startIndex: first forecast hour of the run.
 *   landcover: optional { cls (from gridLandcover), classes (of the crosswalk), group (fuel file group of its models) }.
 *   With it, fuel and tree cover come from the map, and choice.fuelId and choice.noTrees are not used.
 * The month is the UTC month of the first hour. Reference mode takes the first hour of weather only (the engine does that).
 */
export function buildJob({ choice, choices, grid, terrain, weather, startIndex, landcover }) {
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
  return {
    mode: choice.mode,
    models: ground.models,
    nx: grid.nx, ny: grid.ny, cs: grid.cs,
    Z: fillGaps(terrain.Z, terrain.noData, grid.nx, grid.ny),
    fuel: ground.fuel,
    noTrees: ground.noTrees,
    src: [grid.centreCell],
    weather: { wind10Kmh: weather.speed.slice(startIndex, end), windFromDeg: weather.wdir.slice(startIndex, end) },
    moisture: scenarioMoisture(choices.scenarios, choice.dead, choice.live),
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

/**
 * True if a worker answer holds the arrival times and every behaviour value, one per cell. An older worker kept by
 * the browser answers in another shape.
 */
export function isRunResult(result, cells) {
  return !!result && ['T', 'rate', 'flame', 'intensity', 'heat'].every((k) => ArrayBuffer.isView(result[k]) && result[k].length === cells);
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
