// Rothermel engine: fire shape on a uniform landscape against the exact ellipse of SPREAD_MODEL.md, section 7.2,
// on flat and tilted ground; mode guard at engine level. The shape error is printed as a baseline for the
// comparison of 16 and 32 steps (SPREAD_MODEL.md, C1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';
import { cellBehaviour } from '../site/js/behaviour.js';
import { simulateRothermel } from '../site/js/engine.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const sb = loadFuelModels(read('fuels/scott-burgan-2005.json'));
const pt = loadFuelModels(read('regions/portugal/fuels.json'));
const model = sb.get('GR4');
const dry = { h1: 0.06, h10: 0.07, h100: 0.08, herb: 0.9, woody: 1.0 };
const CS = 30, N = 141, C = 70, MINUTES = 72 * 60;
const STEPS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1],
  [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1]];

// Wind from the west is 270 deg, so the head of the fire points east (bearing 90).
const behave = (wind, extra = {}) => cellBehaviour({ mode: 'reference', model, moisture: dry, wind10Kmh: wind, windFromDeg: 270, ...extra });
const bearingOf = (dx, dy) => (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360; // row 0 is north
const rateAt = (b, bearing) => { // polar ellipse, section 7.2
  const g = (bearing - b.bearing) * Math.PI / 180, e = b.eccentricity;
  return b.rateHead * (1 - e) / (1 - e * Math.cos(g));
};

function windFor(target) { // wind speed giving the length-to-breadth ratio nearest to the target
  let best = 0, err = Infinity;
  for (let w = 0; w <= 120; w += 0.25) {
    const d = Math.abs(behave(w).lengthToBreadth - target);
    if (d < err) { err = d; best = w; }
  }
  return best;
}

function run(wind, Z) {
  return simulateRothermel({
    mode: 'reference', models: [model], nx: N, ny: N, cs: CS, Z: Z || new Float64Array(N * N), fuel: new Float64Array(N * N).fill(1),
    src: [[C, C]], weather: { wind10Kmh: [wind], windFromDeg: [270] }, moisture: dry, month: 7, minutes: MINUTES, neighbours: 16,
  });
}

// Exact time to the cell (i, j) from the source: ground length over the rate in that direction.
function exactTime(b, i, j, tanSlope = 0, upslope = 0) {
  const dx = i - C, dy = j - C, bearing = bearingOf(dx, dy), len = CS * Math.hypot(dx, dy);
  const tanChi = tanSlope * Math.cos((bearing - upslope) * Math.PI / 180);
  return len * Math.sqrt(1 + tanChi * tanChi) / rateAt(b, bearing);
}

for (const target of [1, 2, 4, 8]) {
  test(`flat uniform grid, length-to-breadth about ${target}: exact along the 16 steps, never faster than the ellipse`, () => {
    const wind = windFor(target), b = behave(wind), T = run(wind);
    // along the 16 step directions every cell is reached by repeating one step: the time is exact
    let checked = 0;
    for (const [sx, sy] of STEPS) {
      for (const k of [5, 15, 30]) {
        const i = C + k * sx, j = C + k * sy, ex = exactTime(b, i, j);
        if (ex > 0.8 * MINUTES) continue;
        assert.ok(Math.abs(T[j * N + i] - ex) / ex < 1e-9, `L/B ${b.lengthToBreadth} step (${sx},${sy}) k ${k}: ${T[j * N + i]} vs ${ex}`);
        checked++;
      }
    }
    assert.ok(checked >= 16, `only ${checked} cells checked`);
    // elsewhere the straight line is the fastest path in a convex ellipse: the engine is never faster, only slower
    let max = 0, sum = 0, n = 0;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const r = Math.hypot(i - C, j - C);
        if (r < 10 || r > 65) continue;
        const ex = exactTime(b, i, j);
        if (ex > 0.8 * MINUTES) continue;
        const err = (T[j * N + i] - ex) / ex;
        assert.ok(err > -1e-9, `faster than the ellipse at (${i},${j}): ${err}`);
        if (err > max) max = err;
        sum += err; n++;
      }
    }
    console.log(`shape error, 16 steps, L/B ${b.lengthToBreadth.toFixed(2)} (wind ${wind} km/h): max ${(100 * max).toFixed(2)} %, mean ${(100 * sum / n).toFixed(2)} % over ${n} cells`);
    assert.ok(n > 1000);
  });
}

test('tilted ground: along the 16 steps the time is the ground length over the ellipse rate in that direction', () => {
  const rise = 12; // metres per cell; the plane rises to the east, so upslope is bearing 90
  const Z = new Float64Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) Z[j * N + i] = rise * i;
  const wind = 10;
  const b = behave(wind, { slope: rise / CS, aspectDeg: 270 }), T = run(wind, Z);
  let checked = 0;
  for (const [sx, sy] of STEPS) {
    const i = C + 10 * sx, j = C + 10 * sy, ex = exactTime(b, i, j, rise / CS, 90);
    if (ex > 0.8 * MINUTES) continue;
    assert.ok(Math.abs(T[j * N + i] - ex) / ex < 1e-6, `step (${sx},${sy}): ${T[j * N + i]} vs ${ex}`); // slope is kept as 32-bit numbers
    checked++;
  }
  assert.ok(checked >= 12, `only ${checked} directions checked`);
});

test('mode guard: Reference uses the FARSITE wind rule; Argus uses the factor of the model', () => {
  const ptModel = [...pt.values()].find((m) => m.waf);
  assert.ok(ptModel, 'a Portuguese model with a published factor exists');
  const nx = 61, ny = 3, args = { models: [ptModel], nx, ny, cs: CS, Z: new Float64Array(nx * ny), fuel: new Float64Array(nx * ny).fill(1),
    src: [[10, 1]], weather: { wind10Kmh: [20], windFromDeg: [270] }, moisture: dry, month: 7, minutes: MINUTES };
  const ref = simulateRothermel({ ...args, mode: 'reference' }), arg = simulateRothermel({ ...args, mode: 'argus' });
  const b = (mode) => cellBehaviour({ mode, model: ptModel, moisture: dry, wind10Kmh: 20, windFromDeg: 270, month: 7 });
  assert.notEqual(b('reference').wafSource, b('argus').wafSource);
  assert.ok(Math.abs(ref[nx + 40] - 30 * CS / b('reference').rateHead) / ref[nx + 40] < 1e-9, 'Reference runs on its own rate');
  assert.ok(Math.abs(arg[nx + 40] - 30 * CS / b('argus').rateHead) / arg[nx + 40] < 1e-9, 'Argus runs on its own rate');
  assert.notEqual(ref[nx + 40], arg[nx + 40]);
});

test('bad fuel model index in the grid is refused', () => {
  assert.throws(() => simulateRothermel({
    mode: 'reference', models: [model], nx: 5, ny: 5, cs: CS, Z: new Float64Array(25), fuel: new Float64Array(25).fill(2),
    src: [[2, 2]], weather: { wind10Kmh: [5], windFromDeg: [270] }, moisture: dry, month: 7, minutes: 60,
  }), (e) => e.code === 'INVALID_INPUT');
});

test('rate cap: on a very steep slope Argus is capped and Reference is not; a wall stays finite', () => {
  const nx = 41, ny = 3, dryer = { h1: 0.03, h10: 0.04, h100: 0.05, herb: 0.3, woody: 0.6 };
  const ramp = new Float64Array(nx * ny), wall = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) { ramp[j * nx + i] = 3 * CS * i; wall[j * nx + i] = i < 15 ? 0 : 8000; } // rise of 3 over 1; a step of 8000 m
  }
  for (const [name, Z] of [['ramp', ramp], ['wall', wall]]) {
    const args = { models: [sb.get('GR7')], nx, ny, cs: CS, Z, fuel: new Float64Array(nx * ny).fill(1), src: [[5, 1]],
      weather: { wind10Kmh: [0], windFromDeg: [0] }, moisture: dryer, month: 7, minutes: MINUTES };
    const ref = simulateRothermel({ ...args, mode: 'reference' }), arg = simulateRothermel({ ...args, mode: 'argus' });
    for (const T of [ref, arg]) for (const v of T) assert.ok(Number.isFinite(v));
    assert.ok(arg[nx + 25] < 1e9, `${name}: the fire still crosses`);
    assert.ok(arg[nx + 25] > ref[nx + 25], `${name}: Argus (${arg[nx + 25]}) is slower than Reference (${ref[nx + 25]}), the cap`);
  }
});
