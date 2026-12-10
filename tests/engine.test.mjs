// Checks the browser engine against numbers produced by the Python engine (tools/calibration/engine.py).
// Run: node tests/engine.test.mjs
import { readFileSync } from 'node:fs';
import { makeTable, arrivalTimes, areaMatched, ensemble } from '../site/js/engine.js';
const cases = JSON.parse(readFileSync(new URL('./fixtures/engine_golden.json', import.meta.url)));
let failed = 0;
for (const c of cases) {
  const tab = makeTable(c.speed, c.wdir, c.rh, c.p);
  let dTab = 0; c.tab.forEach((row, i) => row.forEach((v, j) => { dTab = Math.max(dTab, Math.abs(v - tab[3 * i + j])); }));
  const T = arrivalTimes({ Z: Float64Array.from(c.Z), fuel: Float64Array.from(c.fuel), nx: c.nx, ny: c.ny,
    src: c.src, tab: Float64Array.from(c.tab.flat()), cs: c.cs, tmax: c.tmax, slope_c: c.p.slope_c });
  let dT = 0, mismatch = 0, reach = 0;
  for (let i = 0; i < T.length; i++) {
    const want = c.T[i], got = T[i] >= 1e8 ? -1 : T[i];
    if (got >= 0) reach++;
    if ((want < 0) !== (got < 0)) mismatch++; else if (want >= 0) dT = Math.max(dT, Math.abs(want - got));
  }
  const { minutes } = areaMatched(T, Math.floor(c.reach / 2));
  const ok = dTab < 1e-9 && mismatch <= 1 && dT < 1e-3 && Math.abs(minutes - c.thr) < 1e-3 && Math.abs(reach - c.reach) <= 1;
  console.log(ok ? 'PASS' : 'FAIL', c.name, `table diff ${dTab.toExponential(1)}, reach ${reach}/${c.reach}, cells differing ${mismatch}, max time diff ${dT.toExponential(1)} min`);
  if (!ok) failed++;
}
// Wind must not shrink the fire (flat, uniform land, 6 h).
const n = 110, Z = new Float64Array(n * n), fuel = new Float64Array(n * n).fill(1); const areas = [];
for (const u of [5, 10, 15, 20, 30, 40, 50]) {
  const tab = makeTable(Array(8).fill(u), Array(8).fill(270), Array(8).fill(40), { pw: 1.6, kr: 1.44 * (1 + 0.275 * 20) / (1 + 0.275 * Math.pow(20, 1.6)) });
  const T = arrivalTimes({ Z, fuel, nx: n, ny: n, src: [[n >> 1, n >> 1]], tab, cs: 100, tmax: 360 });
  let c = 0; for (const t of T) if (t <= 360) c++; areas.push(Math.round(c));
}
const mono = areas.every((a, i) => i === 0 || a >= areas[i - 1] * 0.98);
console.log(mono ? 'PASS' : 'FAIL', 'wind monotone (cells at 5..50 km/h):', areas.join(' '));
if (!mono) failed++;
// Speed: a 200 x 170 grid at 40 m, ensemble of 60.
const nx = 200, ny = 170, Zb = new Float64Array(nx * ny), Fb = new Float64Array(nx * ny).fill(1);
for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) Zb[y * nx + x] = 300 + 120 * Math.sin(x / 23) + 90 * Math.cos(y / 17);
let t0 = performance.now();
const ens = ensemble({ Z: Zb, fuel: Fb, nx, ny, src: [[100, 85]], speed: [28, 30, 31, 28, 26, 22], wdir: [45, 45, 50, 40, 30, 15],
  rh: [40, 38, 35, 36, 40, 45], cs: 40, params: { pw: 1.0 }, hours: 6, runs: 60 });
const ms = performance.now() - t0, last = ens.map(a => a[5]).sort((a, b) => a - b);
console.log(`INFO ensemble of 60 on 200x170 cells: ${(ms / 1000).toFixed(1)} s, area at 6 h p10/p50/p90 = ${last[6].toFixed(0)}/${last[30].toFixed(0)}/${last[54].toFixed(0)} ha`);
process.exit(failed ? 1 : 0);
