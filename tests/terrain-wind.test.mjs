import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_POINTS, airBalance, brushProfile, logProfile, pattern, prepare, solve, windAt, windOf } from '../tools/terrain-wind/solver.js';

const profile = logProfile(0.43), N = 25;
/** Two uneven hills on a 25 x 25 grid of 100 m. */
const hills = () => Float64Array.from({ length: N * N }, (_, c) => { const x = c % N, y = Math.floor(c / N); return 200 + 250 * Math.exp(-((x - 10) ** 2 / 18 + (y - 13) ** 2 / 40)) + 120 * Math.exp(-((x - 17) ** 2 + (y - 8) ** 2) / 14); });
const hilly = () => prepare({ Z: hills(), nx: N, ny: N, cs: 100, layers: 14, profile });

test('flat ground does not change the wind', () => {
  const g = prepare({ Z: new Float64Array(N * N).fill(300), nx: N, ny: N, cs: 100, profile }), w = windAt(g, solve(g, g.bx, { tol: 1e-8 }).f, 10, 1, 0);
  for (let i = 0; i < N * N; i++) assert.ok(Math.hypot(w.u[i] - 1, w.v[i], w.w[i]) < 1e-6);
});

test('a hill with a known exact answer: within 2 % of the wind', () => {
  // Flow over the line that air follows above a cylinder of radius a lying at height 0 in a steady stream.
  const a = 300, base = 300, L = 6000, cs = 100, nx = 2 * L / cs + 1, ny = 4, Z = new Float64Array(nx * ny);
  const line = (x) => { let z = base + a; for (let q = 0; q < 60; q++) { const r = x * x + z * z; z -= (z - a * a * z / r - base) / (1 - a * a * (x * x - z * z) / (r * r)); } return z; };
  for (let c = 0; c < Z.length; c++) Z[c] = line(c % nx * cs - L);
  const g = prepare({ Z, nx, ny, cs, above: 9000, layers: 26, profile: () => 1, closedY: true }), w = windAt(g, solve(g, g.bx, { tol: 1e-8 }).f, 10, 1, 0);
  let worst = 0, fastest = 0;
  for (let i = 1; i < nx - 1; i++) {
    const x = i * cs - L; if (Math.abs(x) > 2000) continue;
    const c = nx + i, z = Z[c] + 10, r = x * x + z * z; fastest = Math.max(fastest, w.u[c]);
    worst = Math.max(worst, Math.hypot(w.u[c] - (1 - a * a * (x * x - z * z) / (r * r)), w.w[c] + 2 * a * a * x * z / (r * r)));
  }
  assert.ok(worst < 0.02, `largest error ${worst}`);
  assert.ok(fastest > 1.3, 'the crest is faster');
});

test('no air is gained or lost, and a tighter tolerance leaves less', () => {
  const g = hilly(), [loose, tight] = [1e-1, 1e-8].map((tol) => airBalance(g, g.bx, solve(g, g.bx, { tol }).f).worst);
  assert.ok(tight < 1e-5, `tight ${tight}`);
  assert.ok(tight < loose / 1000);
});

test('two calculations give every wind, as a direct one does', () => {
  const g = hilly(), P = pattern(g, { tol: 1e-8 });
  for (const [speed, from] of [[3, 237], [12, 20]]) {
    const a = from * Math.PI / 180, U = -speed * Math.sin(a), V = -speed * Math.cos(a), w = windAt(g, solve(g, g.bx.map((v, i) => v * U + g.by[i] * V), { tol: 1e-8 }).f, 10, U, V);
    for (let i = 0; i < N * N; i++) {
      const s = windOf(P, i, speed, from), b = s.from * Math.PI / 180;
      assert.ok(Math.hypot(-s.speed * Math.sin(b) - w.u[i], -s.speed * Math.cos(b) - w.v[i]) < 1e-4 * speed);
    }
  }
});

test('ground turned a quarter gives the same wind turned a quarter', () => {
  const Z = hills(), T = new Float64Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) T[(N - 1 - i) * N + j] = Z[j * N + i];
  const P = pattern(hilly(), { tol: 1e-8 }), Q = pattern(prepare({ Z: T, nx: N, ny: N, cs: 100, layers: 14, profile }), { tol: 1e-8 });
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = windOf(P, j * N + i, 10, 270), b = windOf(Q, (N - 1 - i) * N + j, 10, 0);
    assert.ok(Math.abs(a.speed - b.speed) < 1e-3);
    assert.ok(Math.abs((b.from - a.from - 90 + 900) % 360 - 180) < 0.05);
  }
});

test('the brush profile is 1 at 10 m above the bushes, 0 at the ground, and never falls with height', () => {
  const p = brushProfile({ lat: 40 }); let last = 0;
  assert.equal(p(0), 0);
  assert.ok(Math.abs(p(12.3) - 1) < 1e-12);
  for (let z = 0; z < 3000; z += 0.5) { assert.ok(p(z) >= last - 1e-12, `at ${z} m`); last = p(z); }
});

test('bad input is refused', () => {
  const ok = { Z: new Float64Array(25), nx: 5, ny: 5, cs: 100, profile }, holes = new Float64Array(25); holes[7] = NaN;
  assert.doesNotThrow(() => prepare(ok));
  for (const bad of [{ Z: holes }, { Z: new Float64Array(24) }, { Z: undefined }, { nx: 2.5 }, { nx: 1, ny: 25 }, { cs: 0 }, { cs: NaN }, { above: -1 }, { growth: 1 }, { layers: 1 }, { nx: MAX_POINTS, ny: 5 }]) assert.throws(() => prepare({ ...ok, ...bad }), RangeError);
  assert.throws(() => prepare({ ...ok, profile: undefined }), TypeError);
  for (const bad of [{ lat: 0 }, { lat: NaN }, {}, { lat: 40, speed: 0 }]) assert.throws(() => brushProfile(bad), RangeError);
});
