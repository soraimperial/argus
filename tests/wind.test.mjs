// Wind adjustment (Andrews 2012): published values, both canopy rules, bad input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { windAt20ft, wafUnsheltered, wafSheltered, crownFill, wafByRule, midflameFactor, midflameWind, WindError } from '../site/js/wind.js';
import { loadFuelModels } from '../site/js/fuels.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);

test('10 m wind to 20 ft: divided by 1.15', () => {
  near(windAt20ft(11.5), 10, 1e-12);
  assert.equal(windAt20ft(0), 0);
});

test('unsheltered WAF equals the BehavePlus values printed by Andrews (2012, Table 9, models 1-12)', () => {
  // [fuel bed depth in ft, WAF of BehavePlus equation 6 with HF = H]
  const rows = [[1.0, 0.362], [2.5, 0.44], [6.0, 0.547], [2.0, 0.418], [0.2, 0.275], [2.3, 0.431]];
  for (const [h, w] of rows) near(wafUnsheltered(h), w, 0.002, `depth ${h}`);
  // model 13 (3.0 ft): the equation gives 0.459, the table prints 0.46 (Table 8) and 0.469 (Table 9, a likely typo)
  near(wafUnsheltered(3.0), 0.46, 0.005);
});

test('plain-language examples of SPREAD_MODEL section 5', () => {
  near(wafUnsheltered(2), 0.42, 0.005);
  near(wafUnsheltered(6), 0.55, 0.005);
  // 60 ft canopy, 60% cover, crown ratio 1, BehavePlus rule
  near(wafByRule('behaveplus', 1, { coverPercent: 60, heightFt: 60 }).waf, 0.10, 0.005);
});

test('crown fill portion: Andrews (2012) Tables 2 and 3 (BehavePlus rule)', () => {
  for (const [cc, f] of [[20, 0.07], [60, 0.2], [100, 0.33]]) near(crownFill('behaveplus', cc), f, 0.005, `F at ${cc}%`);
  for (const [cr, cc, f] of [[0.2, 20, 0.01], [0.4, 40, 0.05], [0.6, 60, 0.12], [0.8, 80, 0.21], [1.0, 100, 0.33]]) {
    near(crownFill('behaveplus', cc, cr), f, 0.006, `f at CR ${cr}, CC ${cc}%`);
  }
});

test('FARSITE and FlamMap crown fill: cover * pi/12, crown ratio ignored', () => {
  near(crownFill('farsite', 100), Math.PI / 12, 1e-12);
  assert.equal(crownFill('farsite', 50, 0.2), crownFill('farsite', 50, 1));
  assert.equal(crownFill('farsite', 0), 0);
});

test('canopy rules: BehavePlus uses the open-fuel factor when f is 0.05 or less; FARSITE shelters at any cover above 0', () => {
  const canopy = (coverPercent) => ({ coverPercent, heightFt: 100 });
  // f = cover/300 for BehavePlus: 15% cover gives exactly 0.05, not above it
  assert.equal(wafByRule('behaveplus', 1, canopy(15)).sheltered, false);
  assert.equal(wafByRule('behaveplus', 1, canopy(16)).sheltered, true);
  assert.equal(wafByRule('behaveplus', 1, canopy(0)).sheltered, false);
  assert.equal(wafByRule('behaveplus', 1, null).sheltered, false);
  assert.equal(wafByRule('farsite', 1, canopy(1)).sheltered, true);
  assert.equal(wafByRule('farsite', 1, canopy(0)).sheltered, false);
});

test('FARSITE low-cover behaviour is kept in the "farsite" rule: 1% cover gives a factor above open fuel (Andrews 2012, p. 32)', () => {
  // Andrews reports 0.74 at 1% cover; a 100 ft canopy reproduces it (canopy height assumed, not taken from the report).
  const r = wafByRule('farsite', 1, { coverPercent: 1, heightFt: 100 });
  near(r.waf, 0.74, 0.01);
  assert.ok(r.waf > wafUnsheltered(1));
});

test('dense canopy lowers the factor, and a deeper open fuel bed raises it', () => {
  const dense = wafByRule('behaveplus', 1, { coverPercent: 80, heightFt: 80, crownRatio: 0.6 }).waf;
  assert.ok(dense < wafUnsheltered(1));
  assert.ok(wafUnsheltered(3) > wafUnsheltered(1));
});

test('bad input is refused', () => {
  for (const bad of [-1, NaN, '10', null, undefined, Infinity]) assert.throws(() => windAt20ft(bad), WindError);
  for (const bad of [0, -1, NaN, '1', 11, null]) assert.throws(() => wafUnsheltered(bad), WindError);
  for (const [h, f] of [[0, 0.2], [60, 0], [60, 1.1], [60, NaN], ['60', 0.2], [600, 0.2]]) assert.throws(() => wafSheltered(h, f), WindError);
  assert.throws(() => crownFill('other', 50), WindError);
  assert.throws(() => crownFill('behaveplus', 101), WindError);
  assert.throws(() => crownFill('behaveplus', -1), WindError);
  assert.throws(() => crownFill('behaveplus', 50, 1.5), WindError);
  assert.throws(() => crownFill('behaveplus', 50, NaN), WindError);
  assert.throws(() => wafByRule('x', 1), WindError);
  assert.throws(() => wafByRule('behaveplus', 0), WindError);
  assert.throws(() => wafByRule('behaveplus', 1, 'forest'), WindError);
  assert.throws(() => wafByRule('behaveplus', 1, { coverPercent: 50 }), WindError);
  assert.throws(() => wafByRule('behaveplus', 1, { coverPercent: 50, heightFt: 'tall' }), WindError);
});

// ---- 5b/5c: rule per mode, model factors first, conversion to ft/min ----
const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const pt = loadFuelModels(read('regions/portugal/fuels.json'));
const sb = loadFuelModels(read('fuels/scott-burgan-2005.json'));

test('Argus: the published Portuguese factor is used first, and multiplies the 10 m wind', () => {
  const r = midflameFactor({ mode: 'argus', model: pt.get('F-PIN'), canopy: { coverPercent: 80, heightFt: 80 } });
  assert.deepEqual(r, { waf: 0.25, source: 'model', from10m: true, sheltered: false });
});

test('Argus: November to April values for F-FOL and M-CAD, chosen from the month', () => {
  for (const code of ['F-FOL', 'M-CAD']) {
    for (const m of [11, 12, 1, 2, 3, 4]) assert.equal(midflameFactor({ mode: 'argus', model: pt.get(code), month: m }).waf, 0.30, `${code} month ${m}`);
    for (const m of [5, 6, 7, 8, 9, 10]) assert.equal(midflameFactor({ mode: 'argus', model: pt.get(code), month: m }).waf, 0.20, `${code} month ${m}`);
  }
});

test('Argus: V- models use the sparse forest / no trees value only when told so', () => {
  assert.equal(midflameFactor({ mode: 'argus', model: pt.get('V-MAa'), noTrees: false }).waf, 0.40);
  assert.equal(midflameFactor({ mode: 'argus', model: pt.get('V-MAa'), noTrees: true }).waf, 0.45);
  assert.equal(midflameFactor({ mode: 'argus', model: pt.get('V-Hb'), noTrees: true }).waf, 0.35);
  assert.equal(midflameFactor({ mode: 'argus', model: pt.get('V-Hb'), noTrees: false }).waf, 0.30);
});

test('Argus: a model without a published factor takes the BehavePlus rule', () => {
  const gr1 = sb.get('GR1');
  assert.equal(gr1.waf, undefined);
  const r = midflameFactor({ mode: 'argus', model: gr1 });
  assert.equal(r.source, 'behaveplus');
  assert.equal(r.from10m, false);
  near(r.waf, wafUnsheltered(gr1.depth), 1e-12);
  // 1% cover: BehavePlus keeps the open factor
  assert.equal(midflameFactor({ mode: 'argus', model: gr1, canopy: { coverPercent: 1, heightFt: 100 } }).sheltered, false);
});

test('Reference: always the FARSITE rule, never the model factor, and the quirk is kept', () => {
  const r = midflameFactor({ mode: 'reference', model: pt.get('F-PIN') });
  assert.equal(r.source, 'farsite');
  near(r.waf, wafUnsheltered(pt.get('F-PIN').depth), 1e-12);
  const q = midflameFactor({ mode: 'reference', model: sb.get('GR1'), canopy: { coverPercent: 1, heightFt: 100 } });
  assert.equal(q.sheltered, true);
  near(q.waf, 0.74, 0.01);
});

test('conversion to ft/min: model factor on the 10 m wind; other rules divide by 1.15 first', () => {
  const kmh = 20; // 20 km/h = 1093.6 ft/min
  const ftmin = kmh * 1000 / 0.3048 / 60;
  near(midflameWind({ mode: 'argus', wind10Kmh: kmh, model: pt.get('F-PIN') }).midflame, ftmin * 0.25, 1e-9);
  const g = midflameWind({ mode: 'argus', wind10Kmh: kmh, model: sb.get('GR1') });
  near(g.midflame, ftmin / 1.15 * g.waf, 1e-9);
  assert.equal(midflameWind({ mode: 'reference', wind10Kmh: 0, model: sb.get('GR1') }).midflame, 0);
});

test('missing or bad inputs are refused, never guessed', () => {
  const E = WindError;
  assert.throws(() => midflameFactor({ mode: 'x', model: pt.get('F-PIN') }), E);
  assert.throws(() => midflameFactor({ mode: 'argus', model: null }), E);
  assert.throws(() => midflameFactor({ mode: 'argus', model: pt.get('F-FOL') }), E); // month missing
  assert.throws(() => midflameFactor({ mode: 'argus', model: pt.get('F-FOL'), month: 13 }), E);
  assert.throws(() => midflameFactor({ mode: 'argus', model: pt.get('F-FOL'), month: 4.5 }), E);
  assert.throws(() => midflameFactor({ mode: 'argus', model: pt.get('V-Hb') }), E); // noTrees missing
  assert.throws(() => midflameFactor({ mode: 'argus', model: pt.get('V-Hb'), noTrees: 'yes' }), E);
  assert.throws(() => midflameWind({ mode: 'argus', wind10Kmh: -1, model: pt.get('F-PIN') }), E);
  assert.throws(() => midflameWind({ mode: 'argus', wind10Kmh: NaN, model: pt.get('F-PIN') }), E);
  assert.throws(() => midflameWind({ mode: 'argus', wind10Kmh: '20', model: pt.get('F-PIN') }), E);
});
