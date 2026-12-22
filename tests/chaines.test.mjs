import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cHaines, cHainesClass } from '../site/js/chaines.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} vs ${b}`);

test('C-Haines follows the formula, worked by hand', () => {
  near(cHaines(14, 6, 4), 4.3333); // CA 2, CB 2.333
});

test('a moisture term above 5 is halved above 5, and a dew point depression above 30 counts as 30', () => {
  // T850 20, T700 8, dp 0: CA = 0.5*12-2 = 4; CB = 0.3333*20-1 = 5.666 -> 5 + 0.666/2 = 5.333; total 9.333
  near(cHaines(20, 8, 0), 9.333);
  // depression 50 counts as 30: CB = 8.999 -> 5 + 3.999/2 = 6.9995; CA = 0.5*10-2 = 3; total 9.9995
  near(cHaines(20, 10, -30), 9.9995);
  near(cHaines(20, 10, -10), cHaines(20, 10, -30)); // depression 30 and 50: both capped at 30
});

test('C-Haines is never below 0, and a very stable moist layer gives 0', () => {
  assert.equal(cHaines(5, 5, 5), 0); // CA -2, CB -1
  assert.equal(cHaines(0, 10, 0), 0);
  assert.ok(cHaines(30, 0, -10) > 12, 'hot, dry, unstable is high');
});

test('C-Haines refuses missing or non-numeric inputs', () => {
  for (const bad of [null, undefined, NaN, Infinity, '5']) {
    assert.equal(cHaines(bad, 5, 5), null);
    assert.equal(cHaines(5, bad, 5), null);
    assert.equal(cHaines(5, 5, bad), null);
  }
});

test('classes: below 4, 4 to 8, 8 to 10, above 10; 8 is in 4-8 and 10 in 8-10', () => {
  assert.equal(cHainesClass(0), 'low');
  assert.equal(cHainesClass(3.99), 'low');
  assert.equal(cHainesClass(4), 'moderate');
  assert.equal(cHainesClass(8), 'moderate');
  assert.equal(cHainesClass(8.01), 'high');
  assert.equal(cHainesClass(10), 'high');
  assert.equal(cHainesClass(10.01), 'extreme');
  assert.equal(cHainesClass(14), 'extreme');
});

test('class words refuse bad input', () => {
  for (const bad of [NaN, null, undefined, -0.5, Infinity, '5']) assert.equal(cHainesClass(bad), null, String(bad));
});
