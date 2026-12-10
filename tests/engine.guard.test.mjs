// Bad input must give a clear EngineError, never a crash, a hang or silent nonsense.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate, ensemble, arrivalTimes, makeTable, areaMatched, EngineError, LIMITS } from '../site/js/engine.js';

const n = 20;
const good = () => ({
  Z: new Float64Array(n * n), fuel: new Float64Array(n * n).fill(1), nx: n, ny: n, src: [[10, 10]],
  speed: [20, 20], wdir: [270, 270], rh: [40, 40], cs: 50, minutes: 120,
});
const fails = (code, fn, re) => assert.throws(fn, (e) => e instanceof EngineError && e.code === code && (!re || re.test(e.detail)));

test('good input works, also with plain arrays', () => {
  const g = good();
  const T = simulate({ ...g, Z: Array.from(g.Z), fuel: Array.from(g.fuel) });
  assert.ok(T.some((t) => t > 0 && t < 1e8));
});

test('ignition problems', () => {
  fails('INVALID_INPUT', () => simulate({ ...good(), src: [] }), /ignition/);
  fails('INVALID_INPUT', () => simulate({ ...good(), src: [[n, 0]] }), /outside/);
  fails('INVALID_INPUT', () => simulate({ ...good(), src: [[-1, 3]] }), /outside/);
  fails('INVALID_INPUT', () => simulate({ ...good(), src: [[1.5, 3]] }), /whole/);
  fails('INVALID_INPUT', () => simulate({ ...good(), src: [5, 5] }), /\[x, y\]/);
  const g = good(); g.fuel[10 * n + 10] = 0;
  fails('INVALID_INPUT', () => simulate(g), /cannot burn/);
});

test('grid problems', () => {
  fails('INVALID_INPUT', () => simulate({ ...good(), nx: 0 }));
  fails('INVALID_INPUT', () => simulate({ ...good(), nx: 2.5 }));
  fails('INVALID_INPUT', () => simulate({ ...good(), Z: new Float64Array(5) }), /expected/);
  const g = good(); g.Z[7] = NaN;
  fails('INVALID_INPUT', () => simulate(g), /terrain height has 1 missing/);
  const h = good(); h.fuel[3] = -1;
  fails('INVALID_INPUT', () => simulate(h), /fuel/);
  fails('INVALID_INPUT', () => simulate({ ...good(), cs: 0 }), /cell size/);
  fails('INVALID_INPUT', () => simulate({ ...good(), Z: 'hello' }));
  fails('INVALID_INPUT', () => simulate({ ...good(), Z: undefined }));
});

test('weather problems', () => {
  fails('INVALID_INPUT', () => simulate({ ...good(), speed: [], wdir: [], rh: [] }), /at least one hour/);
  fails('INVALID_INPUT', () => simulate({ ...good(), rh: [40, 150] }), /humidity/);
  fails('INVALID_INPUT', () => simulate({ ...good(), speed: [20, -3] }), /wind speed/);
  fails('INVALID_INPUT', () => simulate({ ...good(), wdir: [270] }), /expected 2/);
  fails('INVALID_INPUT', () => simulate({ ...good(), speed: [20, NaN] }));
  fails('INVALID_INPUT', () => arrivalTimes({ ...good(), tab: [1, 2] }), /3 numbers/);
  fails('INVALID_INPUT', () => arrivalTimes({ ...good(), tab: [0, 5, 1.2] }), /eccentricity/);
});

test('parameter problems', () => {
  fails('INVALID_INPUT', () => simulate({ ...good(), params: { kr: -1 } }), /kr/);
  fails('INVALID_INPUT', () => simulate({ ...good(), params: { wind: 3 } }), /unknown parameter/);
  fails('INVALID_INPUT', () => makeTable([1], [1], [1], { pw: Infinity }));
});

test('size limits', () => {
  const big = LIMITS.maxCells + 1;
  fails('TOO_LARGE', () => simulate({ ...good(), nx: big, ny: 1 }), /cells/);
  fails('TOO_LARGE', () => simulate({ ...good(), minutes: LIMITS.maxMinutes + 1 }));
  fails('TOO_LARGE', () => ensemble({ ...good(), runs: LIMITS.maxRuns + 1 }));
  fails('TOO_LARGE', () => simulate({ ...good(), limits: { maxCells: 100 } }), /limit is 100/);
  // a page can only tighten limits, never loosen them
  assert.doesNotThrow(() => simulate({ ...good(), limits: { maxCells: 10 * LIMITS.maxCells } }));
  fails('INVALID_INPUT', () => simulate({ ...good(), limits: { maxSomething: 3 } }));
});

test('time budget stops a long run', () => {
  const N = 600, Z = new Float64Array(N * N), fuel = new Float64Array(N * N).fill(1);
  fails('TIMEOUT', () => simulate({ Z, fuel, nx: N, ny: N, src: [[300, 300]], speed: [20], wdir: [0], rh: [40],
    cs: 30, minutes: 72 * 60, budgetMs: 1 }));
});

test('ensemble argument problems', () => {
  fails('INVALID_INPUT', () => ensemble({ ...good(), hours: 0 }));
  fails('INVALID_INPUT', () => ensemble({ ...good(), runs: 2.5 }));
  fails('INVALID_INPUT', () => ensemble({ ...good(), spread: { speed: -1, dir: 1, kr: 1 } }));
  fails('INVALID_INPUT', () => ensemble({ ...good(), seed: 'x' }));
});

test('area helpers', () => {
  fails('INVALID_INPUT', () => areaMatched(null, 3));
  fails('INVALID_INPUT', () => areaMatched(new Float64Array(3), -1));
  assert.equal(areaMatched(new Float64Array(3).fill(1e9), 2).minutes, 0);
});
