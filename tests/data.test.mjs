// Every region, layer list, translation and calibration file in the repository must be valid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { checkRegion, checkLayer, checkLocales, checkCalibration, checkFire, isHttpsUrl } from '../site/js/validate.js';

const root = new URL('../', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const regions = readdirSync(new URL('regions/', root), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

const layerIds = new Set();
test('layer files', () => {
  for (const r of regions) {
    const file = `regions/${r}/layers.json`;
    if (!existsSync(new URL(file, root))) continue;
    const layers = read(file);
    assert.ok(Array.isArray(layers), `${file} must be a list`);
    for (const l of layers) {
      assert.deepEqual(checkLayer(l), [], file);
      assert.ok(!layerIds.has(l.id), `layer id ${l.id} is used twice`);
      layerIds.add(l.id);
    }
  }
});

test('region files', () => {
  const ids = new Set(regions);
  for (const r of regions) {
    const reg = read(`regions/${r}/region.json`);
    assert.equal(reg.id, r, `regions/${r}/region.json must have id "${r}"`);
    assert.deepEqual(checkRegion(reg, layerIds), [], r);
    if (reg.parent) assert.ok(ids.has(reg.parent), `${r}: parent ${reg.parent} does not exist`);
    if (reg.calibration) assert.deepEqual(checkCalibration(read(`regions/${r}/${reg.calibration}`)), []);
    assert.equal(reg.defaultLanguage, 'en', `${r}: the page opens in English; Portuguese is the switch`);
  }
});

test('translations match', () => {
  assert.deepEqual(checkLocales(read('site/locales/en.json'), read('site/locales/pt.json')), []);
});

test('validators reject bad things', () => {
  const ok = read('regions/world/layers.json')[0];
  assert.ok(checkLayer({ ...ok, url: 'http://insecure.example' }).length);
  assert.ok(checkLayer({ ...ok, access: { key: 'secret', via: 'direct' } }).some((p) => /never in the page/.test(p)));
  assert.ok(checkLayer({ ...ok, title: { en: 'x' } }).length);
  assert.ok(checkLayer({ ...ok, role: 'simulator' }).some((p) => /variable/.test(p)));
  assert.ok(checkLayer(null).length);
  assert.ok(!isHttpsUrl('javascript:alert(1)'));
  assert.deepEqual(checkFire({ id: 'a', lon: -8, lat: 40, time: '2026-08-01T14:30:00Z', source: 'viirs', confidence: 0.8 }), []);
  assert.ok(checkFire({ id: 'a', lon: -8, lat: 40, time: '2026-08-01 14:30', source: 'viirs' }).length, 'time without zone');
  assert.ok(checkFire({ id: 'a', lon: 200, lat: 40, time: '2026-08-01T14:30:00Z', source: 'x' }).length);
  assert.ok(checkLocales({ a: 'x' }, { b: 'y' }).length === 2);
  assert.ok(checkCalibration({ params: { kr: 99 }, fuel_factors: [1], n_fires: 3, years: [2010, 2020] }).length);
});
