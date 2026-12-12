// Rothermel engine: the step table (16 or 32 steps) and the cells each step crosses (SPREAD_MODEL.md, 9.2, 9.3, C1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';
import { cellBehaviour } from '../site/js/behaviour.js';
import { simulateRothermel, stepCells } from '../site/js/engine.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const sb = loadFuelModels(read('fuels/scott-burgan-2005.json'));
const m1 = sb.get('GR4'), m2 = sb.get('SH5');
const dry = { h1: 0.06, h10: 0.07, h100: 0.08, herb: 0.9, woody: 1.0 };
const CS = 30;
const near = (a, b) => Math.abs(a - b) < 1e-12;
const shares = (dx, dy) => stepCells(dx, dy).map(([x, y, s]) => `${x},${y}:${s.toFixed(6)}`).join(' ');
const f = (v) => v.toFixed(6);

test('cells crossed by a step: halves, quarters, and the unequal shares of the 3x1 and 3x2 steps', () => {
  assert.equal(shares(1, 0), `0,0:${f(0.5)} 1,0:${f(0.5)}`);
  assert.equal(shares(1, 1), `0,0:${f(0.5)} 1,1:${f(0.5)}`);
  assert.equal(shares(2, 1), `0,0:${f(0.25)} 1,0:${f(0.25)} 1,1:${f(0.25)} 2,1:${f(0.25)}`);
  assert.equal(shares(3, 1), `0,0:${f(1 / 6)} 1,0:${f(1 / 3)} 2,1:${f(1 / 3)} 3,1:${f(1 / 6)}`);
  const c32 = stepCells(3, 2);
  const want = { '0,0': 1 / 6, '1,0': 1 / 12, '1,1': 1 / 4, '2,1': 1 / 4, '2,2': 1 / 12, '3,2': 1 / 6 };
  assert.equal(c32.length, 6);
  for (const [x, y, s] of c32) assert.ok(near(s, want[`${x},${y}`]), `3x2 cell ${x},${y}: ${s}`);
  // every step: the shares add to 1, the start and end cells are included, and the table is symmetric
  for (const [dx, dy] of [[1, 0], [1, 1], [2, 1], [1, 2], [3, 1], [1, 3], [3, 2], [2, 3], [-3, 2], [2, -3], [-1, -3]]) {
    const c = stepCells(dx, dy);
    assert.ok(near(c.reduce((a, q) => a + q[2], 0), 1), `shares of (${dx},${dy}) add to 1`);
    assert.ok(c.some(([x, y]) => x === 0 && y === 0) && c.some(([x, y]) => x === dx && y === dy));
    const back = stepCells(-dx, -dy).map(([x, y, s]) => `${x + dx},${y + dy}:${s.toFixed(9)}`).sort();
    assert.deepEqual(c.map(([x, y, s]) => `${x},${y}:${s.toFixed(9)}`).sort(), back.reverse().sort());
  }
});

test('32 steps: a 3x1 step with two fuels follows its unequal shares; 16 steps cannot reach the cell at all', () => {
  const nx = 4, ny = 2, fuel = new Float64Array(nx * ny); // only the four cells on the line (0,0)-(3,1) can burn
  fuel[0] = 1; fuel[1] = 1; fuel[1 * nx + 2] = 2; fuel[1 * nx + 3] = 2;
  const args = { mode: 'reference', models: [m1, m2], nx, ny, cs: CS, Z: new Float64Array(nx * ny), fuel, src: [[0, 0]],
    weather: { wind10Kmh: [0], windFromDeg: [0] }, moisture: dry, month: 7, minutes: 4000 };
  const T16 = simulateRothermel({ ...args, neighbours: 16 }), T32 = simulateRothermel({ ...args, neighbours: 32 });
  const R = (m) => cellBehaviour({ mode: 'reference', model: m, moisture: dry, wind10Kmh: 0 }).rateHead;
  assert.equal(T16[1 * nx + 3], 1e9);
  const len = CS * Math.hypot(3, 1), want = len * ((1 / 6 + 1 / 3) / R(m1) + (1 / 3 + 1 / 6) / R(m2));
  assert.ok(Math.abs(T32[1 * nx + 3] - want) / want < 1e-9, `${T32[nx + 3]} vs ${want}`);
});

test('32 steps are exact along all 32 directions on a uniform grid with wind, and never slower than 16 steps', () => {
  const N = 141, C = 70;
  const args = { mode: 'reference', models: [m1], nx: N, ny: N, cs: CS, Z: new Float64Array(N * N), fuel: new Float64Array(N * N).fill(1),
    src: [[C, C]], weather: { wind10Kmh: [20], windFromDeg: [270] }, moisture: dry, month: 7, minutes: 72 * 60 };
  const b = cellBehaviour({ mode: 'reference', model: m1, moisture: dry, wind10Kmh: 20, windFromDeg: 270 });
  const T16 = simulateRothermel({ ...args, neighbours: 16 }), T32 = simulateRothermel({ ...args, neighbours: 32 });
  const steps = [];
  for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) {
    const lo = Math.min(Math.abs(dx), Math.abs(dy)), hi = Math.max(Math.abs(dx), Math.abs(dy));
    if ([[1, 0], [1, 1], [2, 1], [3, 1], [3, 2]].some(([h, l]) => h === hi && l === lo)) steps.push([dx, dy]);
  }
  assert.equal(steps.length, 32);
  for (const [dx, dy] of steps) {
    const bearing = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360, g = (bearing - b.bearing) * Math.PI / 180;
    const rate = b.rateHead * (1 - b.eccentricity) / (1 - b.eccentricity * Math.cos(g));
    const i = C + 10 * dx, j = C + 10 * dy, ex = CS * Math.hypot(10 * dx, 10 * dy) / rate;
    assert.ok(Math.abs(T32[j * N + i] - ex) / ex < 1e-9, `step (${dx},${dy}): ${T32[j * N + i]} vs ${ex}`);
    assert.ok(T32[j * N + i] <= T16[j * N + i] * (1 + 1e-9), `(${dx},${dy}): 32 steps are never slower than 16`);
  }
  for (let k = 0; k < N * N; k++) assert.ok(T32[k] <= T16[k] * (1 + 1e-9) + 1e-9, `cell ${k}`);
});

test('the number of steps must be 16 or 32', () => {
  const base = { mode: 'reference', models: [m1], nx: 5, ny: 5, cs: CS, Z: new Float64Array(25), fuel: new Float64Array(25).fill(1),
    src: [[2, 2]], weather: { wind10Kmh: [5], windFromDeg: [270] }, moisture: dry, month: 7, minutes: 60 };
  for (const bad of [8, 20, 33, 0, -16, '32', NaN, null, 16.5]) {
    assert.throws(() => simulateRothermel({ ...base, neighbours: bad }), (e) => e.code === 'INVALID_INPUT', String(bad));
  }
  assert.doesNotThrow(() => simulateRothermel({ ...base, neighbours: 32 }));
  assert.deepEqual(simulateRothermel(base), simulateRothermel({ ...base, neighbours: 32 }), '32 steps are the default');
});

test('shape error against the exact ellipse: 32 steps roughly halve the error of 16 steps at every length-to-breadth ratio', () => {
  const N = 141, C = 70, MIN = 72 * 60;
  const behave = (w) => cellBehaviour({ mode: 'reference', model: m1, moisture: dry, wind10Kmh: w, windFromDeg: 270 });
  for (const target of [1, 2, 4, 8]) {
    let wind = 0, err = Infinity;
    for (let w = 0; w <= 120; w += 0.25) { const d = Math.abs(behave(w).lengthToBreadth - target); if (d < err) { err = d; wind = w; } }
    const b = behave(wind), stat = {};
    for (const n of [16, 32]) {
      const T = simulateRothermel({ mode: 'reference', models: [m1], nx: N, ny: N, cs: CS, Z: new Float64Array(N * N), fuel: new Float64Array(N * N).fill(1),
        src: [[C, C]], weather: { wind10Kmh: [wind], windFromDeg: [270] }, moisture: dry, month: 7, minutes: MIN, neighbours: n });
      let max = 0, sum = 0, cnt = 0;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const r = Math.hypot(i - C, j - C);
        if (r < 10 || r > 65) continue;
        const dx = i - C, dy = j - C, g = ((Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360 - b.bearing) * Math.PI / 180;
        const ex = CS * r / (b.rateHead * (1 - b.eccentricity) / (1 - b.eccentricity * Math.cos(g)));
        if (ex > 0.8 * MIN) continue;
        const e = (T[j * N + i] - ex) / ex;
        max = Math.max(max, e); sum += e; cnt++;
      }
      stat[n] = { max, mean: sum / cnt };
    }
    console.log(`shape error, L/B ${b.lengthToBreadth.toFixed(2)}: 16 steps max ${(100 * stat[16].max).toFixed(1)} % mean ${(100 * stat[16].mean).toFixed(1)} %; 32 steps max ${(100 * stat[32].max).toFixed(1)} % mean ${(100 * stat[32].mean).toFixed(1)} %`);
    assert.ok(stat[32].max < 0.7 * stat[16].max && stat[32].mean < 0.6 * stat[16].mean, `L/B ${target}`);
  }
});
