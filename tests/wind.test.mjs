// Wind adjustment (Andrews 2012): published values, both canopy rules, bad input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windAt20ft, wafUnsheltered, wafSheltered, crownFill, wafByRule, WindError } from '../site/js/wind.js';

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
