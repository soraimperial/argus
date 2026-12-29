import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crownBaseAt, measuredStand } from '../site/js/canopy.js';

const { stands } = JSON.parse(readFileSync(new URL('../regions/portugal/stands.json', import.meta.url)));
const pine = stands.find((s) => s.code === '5.1.2.1');

test('at the height and cover of the typical stand, every class gives its typical density, and all but maritime pine the typical crown base', () => {
  for (const s of stands) {
    const m = measuredStand(s, { heightM: s.height, coverPercent: s.cover });
    if (s !== pine) assert.ok(Math.abs(m.crownBase - s.crownBase) <= 0.051, `${s.code}: ${m.crownBase}`);
    assert.ok(Math.abs(m.canopyDensity - s.canopyDensity) < 1e-12, s.code);
    assert.equal(m.conifer, s.conifer);
  }
});

test('taller trees have higher crowns, and the crown base stays below the top', () => {
  for (const s of stands) {
    let last = 0;
    for (let h = 1; h <= 60; h++) {
      const b = crownBaseAt(s, h);
      assert.ok(b > last && b < h, `${s.code} at ${h} m: ${b}`);
      last = b;
    }
  }
});

test('density follows the cover: maritime pine by hand', () => {
  // 0.073 kg/m3 at 38 % cover
  assert.ok(Math.abs(measuredStand(pine, { heightM: 10, coverPercent: 19 }).canopyDensity - 0.0365) < 1e-9);
});

test('crown base by hand: maritime pine has its own equation, stone pine the common one', () => {
  // 0.2037 x 10^1.243 = 3.5645 m; at 10.6 m, the mean height of the study, near its mean crown base of 3.86 m
  assert.ok(Math.abs(crownBaseAt(pine, 10) - 3.5645) < 0.001);
  assert.ok(Math.abs(crownBaseAt(pine, 10.6) - 3.86) < 0.05);
  // D = 100/sqrt(406) = 4.9629 m; 0.626 exp(-0.024 D) = 0.55570; 10 (1 - 1/1.55570) = 3.5720 m
  assert.ok(Math.abs(crownBaseAt(stands.find((s) => s.code === '5.1.2.2'), 10) - 3.572) < 0.001);
});

test('no trees gives no stand; a bad height or cover is refused', () => {
  assert.equal(measuredStand(pine, { heightM: 0, coverPercent: 40 }), null);
  assert.equal(measuredStand(pine, { heightM: 9, coverPercent: 0 }), null);
  for (const heightM of [-1, 101, NaN, undefined, '9']) assert.throws(() => measuredStand(pine, { heightM, coverPercent: 40 }), /tree height/);
  for (const coverPercent of [-1, 101, NaN, undefined, null]) assert.throws(() => measuredStand(pine, { heightM: 9, coverPercent }), /crown cover/);
});
