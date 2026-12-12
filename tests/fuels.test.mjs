// Fuel model files: the Portuguese set must reproduce the published table, and bad files are refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels, checkFuelFile, CONSTANTS } from '../site/js/fuels.js';

const pt = JSON.parse(readFileSync(new URL('../regions/portugal/fuels.json', import.meta.url)));

// Fernandes and Loureiro (2025, p. 4): depth m; 1h 10h 100h woody herb t/ha; SAV 1h herb woody 1/m; heat kJ/kg; Mx %.
const GUIDE = `F-RAC 0.05 3.75 2.00 1.00 1.18 0.00 6500 - 4500 20500 28
F-FOL 0.15 2.67 1.27 0.69 1.16 0.00 4500 - 5000 20500 25
F-PIN 0.10 6.50 1.50 0.00 0.00 0.00 5500 - - 20500 45
F-EUC 0.32 4.63 2.96 1.27 1.12 0.00 4200 - 5000 21000 26
M-CAD 0.63 4.54 1.87 0.61 9.08 0.00 6000 - 5000 20000 30
M-ESC 0.50 5.65 1.50 0.48 7.89 0.00 5000 - 5500 20500 25
M-PIN 0.50 7.21 3.00 0.00 6.89 0.00 5500 - 6000 21000 40
M-EUC 0.64 8.37 3.81 0.00 4.51 0.00 4700 - 5000 21000 32
M-EUCd 0.40 1.37 2.89 1.59 1.84 0.00 4500 - 5000 21000 26
M-H 0.10 2.71 1.00 0.00 0.10 0.66 5500 8000 4500 20500 30
M-F 0.30 4.50 1.50 0.50 0.48 2.35 6000 8000 4500 19500 35
V-MAb 0.50 6.00 0.50 0.00 7.50 0.00 4500 - 4500 21000 35
V-MAa 1.05 9.50 2.50 0.00 14.50 0.00 3500 - 4000 21000 35
V-MMb 0.90 4.00 0.50 0.00 7.00 0.00 3000 - 3000 20500 20
V-MMa 1.70 6.00 4.00 0.00 13.00 0.00 2500 - 3000 20500 25
V-MH 0.55 1.00 1.00 0.00 5.50 1.50 4500 8500 4000 19500 25
V-Hb 0.35 0.30 0.00 0.00 0.00 1.20 6000 6000 - 19000 24
V-Ha 0.60 0.65 0.15 0.00 0.40 2.35 4000 5500 4000 19000 24`;

const close = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);

// back to the guide's units
const metric = (m) => ({
  depth: m.depth * 0.3048, h1: m.load.h1 / 0.0204816, h10: m.load.h10 / 0.0204816, h100: m.load.h100 / 0.0204816,
  woody: m.load.woody / 0.0204816, herb: m.load.herb / 0.0204816,
  s1: m.sav.h1 / 0.3048, sh: m.sav.herb === null ? null : m.sav.herb / 0.3048, sw: m.sav.woody === null ? null : m.sav.woody / 0.3048,
  hd: m.heat.dead * 2.326, hl: m.heat.live * 2.326, mx: m.mx * 100,
});

test('Portuguese models reproduce Fernandes and Loureiro (2025, p. 4)', () => {
  const models = loadFuelModels(pt);
  const lines = GUIDE.split('\n');
  assert.equal(models.size, lines.length);
  for (const line of lines) {
    const [code, ...v] = line.split(/\s+/);
    const n = v.map((x) => (x === '-' ? null : Number(x)));
    const m = models.get(code);
    assert.ok(m, `${code} missing`);
    const got = metric(m);
    ['depth', 'h1', 'h10', 'h100', 'woody', 'herb', 's1', 'sh', 'sw'].forEach((k, i) => {
      if (n[i] === null) assert.equal(got[k], null, `${code} ${k} should be empty`); else close(got[k], n[i], `${code} ${k}`);
    });
    close(got.hd, n[9], `${code} dead heat`); close(got.hl, n[9], `${code} live heat`); close(got.mx, n[10], `${code} Mx`);
    assert.equal(m.sav10, CONSTANTS.sav10); assert.equal(m.rhop, 32); assert.equal(m.st, 0.0555); assert.equal(m.se, 0.010);
  }
});

test('dynamic models are those of the BehavePlus files', () => {
  const models = loadFuelModels(pt);
  const dyn = [...models.values()].filter((m) => m.type === 'dynamic').map((m) => m.code).sort();
  assert.deepEqual(dyn, ['M-F', 'M-H', 'V-Ha', 'V-Hb', 'V-MH']);
});

test('wind adjustment factors of the 2025 guide', () => {
  const m = loadFuelModels(pt);
  assert.deepEqual(m.get('F-FOL').waf, { value: 0.2, novToApr: 0.3 });
  assert.deepEqual(m.get('V-MAa').waf, { value: 0.4, noTrees: 0.45 });
  assert.deepEqual(m.get('F-EUC').waf, { value: 0.3 });
});

test('simulation-files variant matches the BehavePlus files and nothing else changes', () => {
  const base = loadFuelModels(pt), sim = loadFuelModels(pt, 'simulation-files');
  const v = metric(sim.get('V-Ha'));
  close(v.h1, 0.5, 'h1'); close(v.h10, 0.1, 'h10'); close(v.herb, 2.5, 'herb'); close(v.woody, 0.3, 'woody'); close(v.sh, 6000, 'herb sav');
  close(metric(sim.get('M-ESC')).mx, 27, 'M-ESC'); close(metric(sim.get('V-MMa')).mx, 24, 'V-MMa');
  close(metric(sim.get('M-PIN')).hd, 20500, 'M-PIN dead'); close(metric(sim.get('M-PIN')).hl, 21500, 'M-PIN live');
  close(metric(sim.get('F-EUC')).hl, 20500, 'F-EUC live'); close(metric(sim.get('F-EUC')).hd, 21000, 'F-EUC dead');
  const changed = ['V-Ha', 'M-ESC', 'V-MMa', 'F-EUC', 'M-PIN', 'M-EUCd', 'F-PIN'];
  for (const [code, m] of base) if (!changed.includes(code)) assert.deepEqual(sim.get(code), m, `${code} should not change`);
});

const bad = (mutate) => { const f = structuredClone(pt); mutate(f); return checkFuelFile(f); };

test('bad fuel files are refused as a whole', () => {
  const cases = {
    'not an object': () => checkFuelFile(null),
    'wrong format': () => bad((f) => { f.format = 'x'; }),
    'no source': () => bad((f) => { delete f.source; }),
    'unknown units': () => bad((f) => { f.units.load = 'kg/m2'; }),
    'unknown field': () => bad((f) => { f.models[0].colour = 'red'; }),
    'negative load': () => bad((f) => { f.models[0].load.h10 = -1; }),
    'load as text': () => bad((f) => { f.models[0].load.h10 = '2'; }),
    'missing depth': () => bad((f) => { delete f.models[0].depth; }),
    'NaN heat': () => bad((f) => { f.models[0].heat.dead = NaN; }),
    'no 1-h load': () => bad((f) => { f.models[0].load.h1 = 0; }),
    'load without SAV': () => bad((f) => { f.models[0].sav.woody = null; }),
    'absurd SAV': () => bad((f) => { f.models[0].sav.h1 = 1e6; }),
    'Mx as fraction': () => bad((f) => { f.models[0].mx = 0.28; }),
    'bad type': () => bad((f) => { f.models[0].type = 'dyn'; }),
    'duplicate code': () => bad((f) => { f.models[1].code = f.models[0].code; }),
    'duplicate number': () => bad((f) => { f.models[1].number = f.models[0].number; }),
    'bad wind factor': () => bad((f) => { f.models[0].waf.value = 2; }),
    'two wind alternatives': () => bad((f) => { f.models[1].waf.noTrees = 0.3; }),
    'no models': () => bad((f) => { f.models = []; }),
  };
  for (const [name, run] of Object.entries(cases)) assert.ok(run().length > 0, `${name} was accepted`);
  assert.throws(() => loadFuelModels({ ...pt, format: 'x' }), /refused/);
  assert.deepEqual(checkFuelFile(pt), []);
});

test('variants: unknown variant or unknown model is refused', () => {
  assert.throws(() => loadFuelModels(pt, 'nope'), /not found/);
  const f = structuredClone(pt);
  f.variants[0].changes['X-1'] = { mx: 20 };
  assert.throws(() => loadFuelModels(f, 'simulation-files'), /unknown model X-1/);
  const g = structuredClone(pt);
  g.variants[0].changes['V-Ha'].load.h1 = -3;
  assert.throws(() => loadFuelModels(g, 'simulation-files'), /h1 load/);
});

test('variants: names that reach the object prototype are refused and nothing is polluted', () => {
  for (const bad of ['{"V-Ha":{"__proto__":{"polluted":"yes"}}}', '{"V-Ha":{"load":{"__proto__":{"polluted":"yes"}}}}',
    '{"__proto__":{"polluted":"yes"}}', '{"V-Ha":{"constructor":{"prototype":{"polluted":"yes"}}}}']) {
    const f = structuredClone(pt);
    f.variants[0].changes = JSON.parse(bad); // JSON.parse makes "__proto__" a real own key, as a file would
    assert.throws(() => loadFuelModels(f, 'simulation-files'), /not allowed/, bad);
    assert.equal({}.polluted, undefined, bad);
  }
});

// Anderson (1982) models: Albini (1976, Table 7, p. 92) in lb/ft2 and 1/ft, and Anderson (1982, Table 1) in ton/ac.
const an = JSON.parse(readFileSync(new URL('../fuels/anderson-1982.json', import.meta.url)));

// model: SAV 1h, loads 1h 10h 100h live (lb/ft2), live SAV, depth ft, Mx %
const ALBINI = `1 3500 .034 0 0 0 - 1.0 12
2 3000 .092 .046 .023 .023 1500 1.0 15
3 1500 .138 0 0 0 - 2.5 25
4 2000 .230 .184 .092 .230 1500 6.0 20
5 2000 .046 .023 0 .092 1500 2.0 20
6 1750 .069 .115 .092 0 - 2.5 25
7 1750 .052 .086 .069 .017 1500 2.5 40
8 2000 .069 .046 .115 0 - 0.2 30
9 2500 .134 .019 .007 0 - 0.2 25
10 2000 .138 .092 .230 .092 1500 1.0 25
11 1500 .069 .207 .253 0 - 1.0 15
12 1500 .184 .644 .759 0 - 2.3 20
13 1500 .322 1.058 1.288 0 - 3.0 25`;

// ton/ac, 1h 10h 100h live (Anderson 1982, Table 1; model 9 10-h printed "41")
const ANDERSON = `1 .74 0 0 0
2 2.00 1.00 .50 .50
3 3.01 0 0 0
4 5.01 4.01 2.00 5.01
5 1.00 .50 0 2.00
6 1.50 2.50 2.00 0
7 1.13 1.87 1.50 .37
8 1.50 1.00 2.50 0
9 2.92 .41 .15 0
10 3.01 2.00 5.01 2.00
11 1.50 4.51 5.51 0
12 4.01 14.03 16.53 0
13 7.01 23.04 28.05 0`;

test('Anderson models reproduce Albini (1976, Table 7) and Anderson (1982, Table 1)', () => {
  assert.deepEqual(checkFuelFile(an), []);
  const models = loadFuelModels(an);
  const rows = ALBINI.split('\n'), tons = ANDERSON.split('\n');
  assert.equal(models.size, 13);
  rows.forEach((line, i) => {
    const [n, s1, h1, h10, h100, live, sl, depth, mx] = line.split(/\s+/).map((x) => (x === '-' ? null : Number(x)));
    const m = models.get(`FM${n}`);
    assert.ok(m, `FM${n} missing`);
    assert.equal(m.number, n); assert.equal(m.type, 'static');
    for (const [k, v] of [['h1', h1], ['h10', h10], ['h100', h100]]) assert.ok(Math.abs(m.load[k] - v) < 1e-5, `FM${n} ${k}`);
    // live class: herbaceous for model 2, woody for the others (Andrews 2018, Table 8a, p. 31)
    const cls = n === 2 ? 'herb' : 'woody', other = n === 2 ? 'woody' : 'herb';
    assert.ok(Math.abs(m.load[cls] - live) < 1e-5, `FM${n} live`);
    assert.equal(m.load[other], 0);
    assert.equal(m.sav.h1, s1); assert.equal(m.sav[cls], sl); assert.equal(m.sav[other], null);
    assert.equal(m.depth, depth); close(m.mx * 100, mx, `FM${n} Mx`);
    assert.equal(m.heat.dead, 8000); assert.equal(m.heat.live, 8000);
    // Anderson's table gives the same loads in ton/ac to two decimals
    const t = tons[i].split(/\s+/).slice(1).map(Number);
    [m.load.h1, m.load.h10, m.load.h100, m.load.herb + m.load.woody].forEach((v, j) => {
      assert.ok(Math.abs(v / 0.0459137 - t[j]) <= 0.006, `FM${n} load ${j}: ${v / 0.0459137} vs ${t[j]}`);
    });
  });
});

test('Anderson file: bad changes are refused, and the load limit still holds', () => {
  const bad = (edit) => { const f = structuredClone(an); edit(f); return checkFuelFile(f); };
  assert.ok(bad((f) => { f.models[12].load.h100 = 40; }).length > 0, 'load of 40 ton/ac accepted');
  assert.ok(bad((f) => { f.models[3].sav.woody = null; }).length > 0, 'live load without SAV accepted');
  assert.ok(bad((f) => { f.models[0].number = 2; }).length > 0, 'duplicate number accepted');
  assert.ok(bad((f) => { f.models[6].mx = 0.4; }).length > 0, 'Mx as fraction accepted');
});
