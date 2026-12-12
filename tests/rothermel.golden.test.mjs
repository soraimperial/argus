// Rothermel point calculation against BehavePlus 7 runs (tests/fixtures/behaveplus-golden.json).
// BehavePlus 7 applies no wind limit; Reference mode applies none either, so the comparison uses mode 'reference'.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';
import { surfaceFire } from '../site/js/rothermel.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const files = {
  sb: loadFuelModels(read('fuels/scott-burgan-2005.json')),
  an: loadFuelModels(read('fuels/anderson-1982.json')),
};
const golden = read('tests/fixtures/behaveplus-golden.json');
const MPH = 88; // ft/min
const frac = (m) => ({ h1: m.h1 / 100, h10: m.h10 / 100, h100: m.h100 / 100, herb: m.herb / 100, woody: m.woody / 100 });

// Tolerances: rate 1% (0.01 ft/min floor), intensity 2% (1 Btu/ft/s floor), flame length 0.55 ft
// (BehavePlus prints whole feet).
for (const c of golden.cases) {
  test(`BehavePlus 7: ${c.id}`, () => {
    const r = surfaceFire({
      model: files[c.file].get(c.fuel),
      moisture: frac(c.moisture),
      wind: c.windMph * MPH,
      slope: c.slopePct / 100,
      windToUpslope: 0,
      mode: 'reference',
    });
    const rate = c.spreadDistanceCh * 66 / (8 * 60);
    assert.ok(Math.abs(r.rateHead - rate) <= Math.max(0.01, 0.01 * rate), `rate ${r.rateHead} vs ${rate}`);
    assert.ok(Math.abs(r.firelineIntensity - c.firelineIntensity) <= Math.max(1, 0.02 * c.firelineIntensity),
      `intensity ${r.firelineIntensity} vs ${c.firelineIntensity}`);
    if (c.flameBelow1) assert.ok(r.flameLength < 1, `flame ${r.flameLength} vs < 1`);
    else assert.ok(Math.abs(r.flameLength - c.flameLength) <= 0.55, `flame ${r.flameLength} vs ${c.flameLength}`);
  });
}

test('golden file: 13 cases, every fuel exists', () => {
  assert.equal(golden.cases.length, 13);
  for (const c of golden.cases) assert.ok(files[c.file].get(c.fuel), c.fuel);
});
