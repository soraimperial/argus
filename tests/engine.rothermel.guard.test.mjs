// Bad input must give a clear EngineError, never a crash, a hang or silent nonsense (Rothermel engine).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';
import { simulateRothermel as simulate, EngineError, LIMITS } from '../site/js/engine.js';

const sb = loadFuelModels(JSON.parse(readFileSync(new URL('../fuels/scott-burgan-2005.json', import.meta.url))));
const n = 20;
const good = () => ({
  mode: 'reference', models: [sb.get('GR4')], Z: new Float64Array(n * n), fuel: new Float64Array(n * n).fill(1), nx: n, ny: n, src: [[10, 10]],
  weather: { wind10Kmh: [20, 20], windFromDeg: [270, 270] }, moisture: { h1: 0.06, h10: 0.07, h100: 0.08, herb: 0.9, woody: 1.0 },
  month: 7, cs: 50, minutes: 120,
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
  const k = good(); k.fuel[3] = 2; // only one model in the list
  fails('INVALID_INPUT', () => simulate(k), /fuel/);
  fails('INVALID_INPUT', () => simulate({ ...good(), cs: 0 }), /cell size/);
  fails('INVALID_INPUT', () => simulate({ ...good(), Z: 'hello' }));
  fails('INVALID_INPUT', () => simulate({ ...good(), Z: undefined }));
});

test('weather problems', () => {
  fails('INVALID_INPUT', () => simulate({ ...good(), weather: { wind10Kmh: [], windFromDeg: [] } }), /at least one hour/);
  fails('INVALID_INPUT', () => simulate({ ...good(), weather: { wind10Kmh: [20, -3], windFromDeg: [270, 270] } }), /wind speed/);
  fails('INVALID_INPUT', () => simulate({ ...good(), weather: { wind10Kmh: [20, 20], windFromDeg: [270] } }), /expected 2/);
  fails('INVALID_INPUT', () => simulate({ ...good(), weather: { wind10Kmh: [20, NaN], windFromDeg: [270, 270] } }));
  fails('INVALID_INPUT', () => simulate({ ...good(), weather: null }));
});

test('size limits', () => {
  const big = LIMITS.maxCells + 1;
  fails('TOO_LARGE', () => simulate({ ...good(), nx: big, ny: 1 }), /cells/);
  fails('TOO_LARGE', () => simulate({ ...good(), minutes: LIMITS.maxMinutes + 1 }));
  fails('TOO_LARGE', () => simulate({ ...good(), limits: { maxCells: 100 } }), /limit is 100/);
  // a page can only tighten limits, never loosen them
  assert.doesNotThrow(() => simulate({ ...good(), limits: { maxCells: 10 * LIMITS.maxCells } }));
  fails('INVALID_INPUT', () => simulate({ ...good(), limits: { maxSomething: 3 } }));
  fails('INVALID_INPUT', () => simulate({ ...good(), limits: null }));
});

test('time budget stops a long run', () => {
  const N = 600;
  fails('TIMEOUT', () => simulate({ ...good(), Z: new Float64Array(N * N), fuel: new Float64Array(N * N).fill(1), nx: N, ny: N, src: [[300, 300]],
    weather: { wind10Kmh: [20], windFromDeg: [0] }, cs: 30, minutes: 72 * 60, budgetMs: 1 }));
});

test('canopy height: refused where there is cover and no usable height; unburnable and open cells are not checked', () => {
  const canopy = (cover, h) => ({ coverPercent: new Float64Array(n * n).fill(cover), heightM: new Float64Array(n * n).fill(h) });
  assert.ok(simulate({ ...good(), canopy: canopy(50, 5) }).some((t) => t > 0 && t < 1e8));
  for (const h of [0, 0.2, 160, 200]) fails('INVALID_INPUT', () => simulate({ ...good(), canopy: canopy(50, h) }), /canopy height/);
  assert.ok(simulate({ ...good(), canopy: canopy(0, 0) }), 'no cover: height is not needed');
  const g = good(); g.fuel.fill(0); g.fuel[10 * n + 10] = 1;
  const c = canopy(50, 0); c.coverPercent[10 * n + 10] = 0;
  assert.ok(simulate({ ...g, canopy: c }), 'cells that cannot burn are not checked');
  fails('INVALID_INPUT', () => simulate({ ...good(), canopy: canopy(50, 201) }), /canopy height/);
});

test('fuel model numbers are checked at the engine entrance', () => {
  const gr4 = sb.get('GR4');
  const with_ = (patch) => ({ ...good(), models: [{ ...gr4, ...patch }] });
  fails('INVALID_INPUT', () => simulate(with_({ mx: 0 })), /moisture of extinction/);
  fails('INVALID_INPUT', () => simulate(with_({ mx: NaN })), /moisture of extinction/);
  fails('INVALID_INPUT', () => simulate(with_({ depth: 0 })), /depth/);
  fails('INVALID_INPUT', () => simulate(with_({ sav: { ...gr4.sav, h1: -5 } })), /surface-area/);
  fails('INVALID_INPUT', () => simulate(with_({ load: { ...gr4.load, h1: 0 } })), /1-h load/);
  fails('INVALID_INPUT', () => simulate(with_({ load: { ...gr4.load, herb: -1 } })), /herb load/);
  fails('INVALID_INPUT', () => simulate(with_({ heat: { dead: 0, live: gr4.heat.live } })), /heat/);
  fails('INVALID_INPUT', () => simulate(with_({ rhop: undefined })), /rhop/);
  fails('INVALID_INPUT', () => simulate(with_({ waf: { value: 5 } })), /waf/);
  fails('INVALID_INPUT', () => simulate({ ...good(), models: [null] }), /fuel model 1/);
  fails('INVALID_INPUT', () => simulate(with_({ load: null })), /objects/);
});
