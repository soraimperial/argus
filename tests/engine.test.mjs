// The browser engine must give the same numbers as the Python engine (tools/calibration/engine.py).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeTable, arrivalTimes, areaMatched, ensemble, simulate } from '../site/js/engine.js';

const cases = JSON.parse(readFileSync(new URL('./fixtures/engine_golden.json', import.meta.url)));

for (const c of cases) {
  test(`matches Python: ${c.name}`, () => {
    const tab = makeTable(c.speed, c.wdir, c.rh, c.p);
    c.tab.forEach((row, i) => row.forEach((v, j) => assert.ok(Math.abs(v - tab[3 * i + j]) < 1e-9, 'weather table differs')));
    const T = arrivalTimes({ Z: c.Z, fuel: c.fuel, nx: c.nx, ny: c.ny, src: c.src, tab: c.tab.flat(),
      cs: c.cs, tmax: c.tmax, slope_c: c.p.slope_c });
    let reach = 0, maxDiff = 0, mismatch = 0;
    for (let i = 0; i < T.length; i++) {
      const want = c.T[i], got = T[i] >= 1e8 ? -1 : T[i];
      if (got >= 0) reach++;
      if ((want < 0) !== (got < 0)) mismatch++; else if (want >= 0) maxDiff = Math.max(maxDiff, Math.abs(want - got));
    }
    assert.ok(mismatch <= 1, `${mismatch} cells burn in one engine but not the other`);
    assert.ok(maxDiff < 1e-3, `arrival times differ by up to ${maxDiff} min`);
    assert.ok(Math.abs(reach - c.reach) <= 1);
    assert.ok(Math.abs(areaMatched(T, Math.floor(c.reach / 2)).minutes - c.thr) < 1e-3);
  });
}

test('flat uniform ground, steady wind: more wind never gives a smaller fire', () => {
  const n = 110, Z = new Float64Array(n * n), fuel = new Float64Array(n * n).fill(1), areas = [];
  const params = { pw: 1.6, kr: 1.44 * (1 + 0.275 * 20) / (1 + 0.275 * Math.pow(20, 1.6)) };
  for (const u of [5, 10, 15, 20, 30, 40, 50]) {
    // ignition upwind, short run: a fire that leaves the grid would look smaller than it is
    const T = simulate({ Z, fuel, nx: n, ny: n, src: [[20, 55]], speed: Array(8).fill(u), wdir: Array(8).fill(270),
      rh: Array(8).fill(40), cs: 100, params, minutes: 180 });
    for (let i = 0; i < n; i++) {
      for (const j of [i, i * n, (n - 1) * n + i, i * n + n - 1]) assert.ok(T[j] > 180, `at ${u} km/h the fire reached the grid edge`);
    }
    areas.push(T.reduce((c, t) => c + (t <= 180 ? 1 : 0), 0));
  }
  areas.forEach((a, i) => { if (i) assert.ok(a >= areas[i - 1] * 0.98, `area fell from ${areas[i - 1]} to ${a} cells`); });
});

test('ensemble is repeatable, cumulative and fast enough', () => {
  const nx = 200, ny = 170, Z = new Float64Array(nx * ny), fuel = new Float64Array(nx * ny).fill(1);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) Z[y * nx + x] = 300 + 120 * Math.sin(x / 23) + 90 * Math.cos(y / 17);
  const args = { Z, fuel, nx, ny, src: [[100, 85]], speed: [28, 30, 31, 28, 26, 22], wdir: [45, 45, 50, 40, 30, 15],
    rh: [40, 38, 35, 36, 40, 45], cs: 40, hours: 6, runs: 60, seed: 7 };
  const t0 = performance.now();
  const a = ensemble(args);
  const ms = performance.now() - t0;
  assert.deepEqual(ensemble(args).map((r) => Array.from(r)), a.map((r) => Array.from(r)), 'same seed, same result');
  for (const r of a) for (let h = 1; h < r.length; h++) assert.ok(r[h] >= r[h - 1], 'area must not shrink with time');
  assert.ok(ms < 10_000, `ensemble took ${ms} ms`);
  const last = a.map((r) => r[5]).sort((x, y) => x - y);
  console.log(`  ensemble of 60 on 200x170: ${(ms / 1000).toFixed(2)} s, 6 h area p10/p50/p90 = ${last[6].toFixed(0)}/${last[30].toFixed(0)}/${last[54].toFixed(0)} ha`);
});

test('ensembleDetail: probability, central run and percentiles', async () => {
  const { ensembleDetail, percentiles } = await import('../site/js/engine.js');
  const n = 60, Z = new Float64Array(n * n), fuel = new Float64Array(n * n).fill(1);
  const d = ensembleDetail({ Z, fuel, nx: n, ny: n, src: [[30, 30]], speed: [20, 20, 20], wdir: [270, 270, 270],
    rh: [40, 40, 40], cs: 50, hours: 3, runs: 20 });
  assert.equal(d.areas.length, 20);
  assert.equal(d.prob[30 * n + 30], 1, 'the ignition cell always burns');
  assert.ok(d.prob.every((p) => p >= 0 && p <= 1));
  assert.ok(d.central[30 * n + 30] === 0);
  // wind from the west pushes the fire east: more burnt cells east of the ignition than west
  let east = 0, west = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (x > 30) east += d.prob[y * n + x]; if (x < 30) west += d.prob[y * n + x]; }
  assert.ok(east > west * 2, `east ${east} west ${west}`);
  const q = percentiles([5, 1, 4, 2, 3]);
  assert.deepEqual([q.p10, q.p50, q.p90], [1, 3, 5]);
});
