// Rothermel point calculation against published values (SPREAD_MODEL.md, section 12).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';
import { surfaceFire } from '../site/js/rothermel.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const sb = loadFuelModels(read('fuels/scott-burgan-2005.json'));
const pt = loadFuelModels(read('regions/portugal/fuels.json'));
const dry = { h1: 0.08, h10: 0.08, h100: 0.08, herb: 1.0, woody: 1.0 };
const MPH = 88; // ft/min

test('Scott and Burgan file: 40 models, all valid', () => {
  assert.equal(sb.size, 40);
  assert.equal(sb.get('GR6').heat.dead, 9000);
  assert.equal(sb.get('SB4').number, 204);
});

test('GR1 characteristic values match Andrews (2018, Table 8b)', () => {
  const r = surfaceFire({ model: sb.get('GR1'), moisture: { ...dry, herb: 0.3 } }); // fully cured: all herb load dead
  assert.equal(Math.round(r.sigma), 2054);
  assert.equal(Number(r.bulkDensity.toFixed(2)), 0.05);
});

test('GR1 at 9 mi/h with no wind limit (Andrews 2018, p. 83; BehavePlus 7.1.4)', () => {
  // 8% dead, 100% live moisture, no slope, 9 mi/h midflame wind. Neither mode limits the wind.
  const ref = surfaceFire({ model: sb.get('GR1'), moisture: dry, wind: 9 * MPH, mode: 'reference' });
  const arg = surfaceFire({ model: sb.get('GR1'), moisture: dry, wind: 9 * MPH, mode: 'argus' });
  // Andrews prints 8.2 ft/min; BehavePlus 7.1.4 gives 59.5 ch in 8 h, i.e. 8.18 ft/min.
  assert.ok(Math.abs(ref.rateHead - 8.18) <= 0.03, `reference: ${ref.rateHead}`);
  assert.ok(Math.abs(arg.rateHead - 8.18) <= 0.03, `argus: ${arg.rateHead}`);
  // The limit value 0.9 I_R, printed by Andrews as 1.6 mi/h, is not applied.
  assert.equal(Number((0.9 * ref.reactionIntensity / MPH).toFixed(1)), 1.6);
  assert.ok(ref.effectiveWind > 0.9 * ref.reactionIntensity);
  // Stronger wind gives a faster fire, with no ceiling at the old limit.
  const strong = surfaceFire({ model: sb.get('GR1'), moisture: dry, wind: 20 * MPH, mode: 'reference' });
  assert.ok(strong.rateHead > ref.rateHead);
});

test('herbaceous curing transfer: exact formula, limits, bad input', () => {
  const gr1 = sb.get('GR1');
  const T = (herb) => surfaceFire({ model: gr1, moisture: { ...dry, herb } }).herbTransferred;
  assert.ok(Math.abs(T(0.6) - 2 / 3) < 1e-12);
  assert.ok(Math.abs(T(0.3) - 1) < 1e-12);
  assert.equal(T(0.2), 1);
  assert.equal(T(1.2), 0);
  assert.equal(T(2), 0);
  assert.throws(() => surfaceFire({ model: gr1, moisture: { ...dry, herb: 'x' } }));
  assert.throws(() => surfaceFire({ model: gr1, moisture: { ...dry, herb: 5 } }));
});

test('no wind and no slope: a circle, no direction, no division by zero', () => {
  for (const model of [sb.get('TL3'), pt.get('V-MAa')]) {
    const r = surfaceFire({ model, moisture: dry });
    assert.equal(r.direction, 0);
    assert.equal(r.lengthToBreadth, 1);
    assert.ok(Math.abs(r.rateHead - r.rate0) < 1e-12 && Math.abs(r.rateBack - r.rate0) < 1e-12);
    assert.equal(r.effectiveWind, 0);
    for (const v of Object.values(r)) if (typeof v === 'number') assert.ok(Number.isFinite(v));
  }
});

test('wind across the slope: direction between upslope and the wind', () => {
  const r = surfaceFire({ model: sb.get('SH5'), moisture: dry, wind: 5 * MPH, slope: 0.4, windToUpslope: 90 });
  assert.ok(r.direction > 0 && r.direction < 90, `direction ${r.direction}`);
  const up = surfaceFire({ model: sb.get('SH5'), moisture: dry, wind: 5 * MPH, slope: 0.4, windToUpslope: 0 });
  assert.ok(up.rateHead > r.rateHead, 'wind upslope spreads faster than wind across');
});

test('wind blowing downslope: the fire runs downhill when the wind wins, uphill when the slope wins', () => {
  const m = sb.get('SH5');
  const strong = surfaceFire({ model: m, moisture: dry, wind: 8 * MPH, slope: 0.1, windToUpslope: 180 });
  assert.ok(Math.abs(Math.abs(strong.direction) - 180) < 1e-6, `direction ${strong.direction}`);
  assert.ok(strong.rateHead > strong.rate0);
  const weak = surfaceFire({ model: m, moisture: dry, wind: 0.5 * MPH, slope: 0.6, windToUpslope: 180 });
  assert.ok(Math.abs(weak.direction) < 1e-6, `direction ${weak.direction}`);
  // across and downhill with a strong wind: between 90 and 180 degrees from upslope, on the side of the wind
  for (const side of [1, -1]) {
    const c = surfaceFire({ model: m, moisture: dry, wind: 8 * MPH, slope: 0.1, windToUpslope: side * 135 });
    assert.ok(Math.abs(c.direction) > 90 && Math.abs(c.direction) < 180 && Math.sign(c.direction) === side, `direction ${c.direction}`);
  }
  // opposing wind and slope: the rate is the difference of the two vectors (Rothermel 1983, chapter IV)
  const flat = surfaceFire({ model: m, moisture: dry, wind: 8 * MPH });
  const up = surfaceFire({ model: m, moisture: dry, slope: 0.1 });
  const opp = (flat.rateHead - flat.rate0) - (up.rateHead - up.rate0);
  assert.ok(Math.abs(strong.rateHead - strong.rate0 - opp) < 1e-9 * flat.rateHead);
});

test('cliffs: very steep slopes are accepted and give finite, uphill-pointing results', () => {
  for (const model of [sb.get('SH5'), pt.get('V-MAa'), sb.get('GR2')]) {
    for (const mode of ['reference', 'argus']) {
      let before = 0;
      for (const slope of [1, 5, 20, 100, 1000]) {
        const r = surfaceFire({ model, moisture: dry, slope, mode });
        for (const [k, v] of Object.entries(r)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${model.code} ${mode} slope ${slope} ${k}`);
        assert.ok(Math.abs(r.direction) < 1e-6, 'no wind: uphill');
        assert.ok(r.rateHead >= before, `${model.code} ${mode}: rate does not fall as the slope rises`);
        before = r.rateHead;
      }
    }
  }
});

test('wetter fuel spreads slower; dead fuel above extinction does not spread', () => {
  const m = sb.get('TL3');
  const a = surfaceFire({ model: m, moisture: dry, wind: 3 * MPH });
  const b = surfaceFire({ model: m, moisture: { ...dry, h1: 0.15, h10: 0.15, h100: 0.15 }, wind: 3 * MPH });
  assert.ok(b.rateHead < a.rateHead);
  const c = surfaceFire({ model: m, moisture: { ...dry, h1: 0.25, h10: 0.25, h100: 0.25 }, wind: 3 * MPH });
  assert.equal(c.rateHead, 0);
});

test('every Portuguese and Scott and Burgan model gives finite results', () => {
  for (const models of [sb, pt]) {
    for (const model of models.values()) {
      for (const mode of ['reference', 'argus']) {
        const r = surfaceFire({ model, moisture: { ...dry, herb: 0.6 }, wind: 4 * MPH, slope: 0.3, windToUpslope: 45, mode });
        for (const [k, v] of Object.entries(r)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${model.code} ${k}`);
        assert.ok(r.rateHead >= r.rateBack && r.rateBack >= 0, model.code);
      }
    }
  }
});

test('bad input is refused', () => {
  const model = sb.get('GR1');
  const bad = [
    {}, { model }, { model, moisture: { ...dry, h1: 8 } }, { model, moisture: { ...dry, h1: -0.1 } },
    { model, moisture: { ...dry, herb: NaN } }, { model, moisture: dry, wind: -1 },
    { model, moisture: dry, wind: '5' }, { model, moisture: dry, slope: Infinity }, { model, moisture: dry, slope: -0.1 }, { model, moisture: dry, mode: 'fast' },
    { model, moisture: dry, windToUpslope: Infinity },
  ];
  for (const args of bad) assert.throws(() => surfaceFire(args), /INVALID_INPUT/, JSON.stringify(args).slice(0, 60));
});
