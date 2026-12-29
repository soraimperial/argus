// Every region, layer list and translation file in the repository must be valid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { checkRegion, checkLayer, checkLocales, checkFire, checkCrosswalk, checkStands, isHttpsUrl } from '../site/js/validate.js';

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
    assert.equal(reg.calibration, null, 'no calibration file format is defined yet'); // docs/FORMATS.md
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
});

test('land cover crosswalk files', () => {
  for (const r of regions) {
    const { fuel } = read(`regions/${r}/region.json`);
    if (!fuel) continue;
    const codes = new Set(read(`regions/${r}/fuels.json`).models.map((m) => m.code));
    const crosswalk = read(`regions/${r}/${fuel.crosswalk}`);
    assert.deepEqual(checkCrosswalk(crosswalk, codes), [], r);
    const map = read(`regions/${r}/layers.json`).find((l) => l.variable === 'fuel');
    assert.equal(map.params.layers, crosswalk.layer, `${r}: the crosswalk was made for another map layer`);
  }
});

test('COS2025 crosswalk: all classes, trees as the class definitions allow', () => {
  const { classes } = read('regions/portugal/crosswalk-cos2025.json');
  assert.equal(classes.length, 102);
  const of = (code) => classes.find((c) => c.code === code);
  for (const c of classes.filter((k) => k.fuel !== null)) {
    assert.equal(c.trees === 'forest', c.code.startsWith('5.'), c.code);
    if (/^(4\.|2\.2\.2\.|2\.2\.3\.)/.test(c.code)) assert.equal(c.trees, 'sparse', c.code);
  }
  assert.equal(of('2.2.1.1').trees, 'none');
  assert.equal(of('5.1.1.1').fuel, 'M-ESC');
  assert.equal(of('5.1.1.3').fuel, 'M-CAD');
  assert.equal(of('9.3.4.1').fuel, null);
});

test('crosswalk check rejects bad files', () => {
  const codes = new Set(['V-Hb']);
  const cls = { code: '1.1', name: 'x', colour: '#010203', fuel: 'V-Hb', trees: 'none' };
  const file = { format: 'argus-landcover', version: 1, name: 'x', source: 'x', layer: 'x', classes: [cls] };
  assert.deepEqual(checkCrosswalk(file, codes), []);
  const bad = (change, what) => assert.ok(checkCrosswalk({ ...file, classes: [{ ...cls, ...change }] }, codes).some((p) => what.test(p)), String(what));
  bad({ fuel: 'M-XXX' }, /known fuel model/);
  bad({ fuel: undefined }, /known fuel model/);
  bad({ fuel: null }, /no trees field/);
  bad({ trees: undefined }, /forest, sparse or none/);
  bad({ colour: 'red' }, /colour must look/);
  bad({ code: '<b>' }, /numbers joined/);
  bad({ name: '' }, /name must be text/);
  bad({ extra: 1 }, /unknown field/);
  const two = (change) => checkCrosswalk({ ...file, classes: [cls, { ...cls, code: '1.2', colour: '#040506', ...change }] }, codes);
  assert.deepEqual(two({}), []);
  assert.ok(two({ code: '1.1' }).some((p) => /code used twice/.test(p)));
  assert.ok(two({ colour: '#010203' }).some((p) => /colour used twice/.test(p)));
  for (const x of [null, [], { ...file, classes: [] }, { ...file, classes: [null] }, { ...file, version: 2 }]) {
    assert.ok(checkCrosswalk(x, codes).length);
  }
});

test('a region irrigation layer exists and only draws what its filter keeps', () => {
  const region = read('regions/portugal/region.json');
  const layer = read('regions/portugal/layers.json').find((l) => l.id === region.fuel.irrigated);
  assert.ok(layer && layer.variable === 'fuel' && layer.params.filter);
  const { classes } = read('regions/portugal/crosswalk-cos2025.json');
  assert.deepEqual(classes.filter((c) => c.irrigable).map((c) => c.code), ['2.1.1.1']);
});

test('typical stands cover the forest classes and follow their equations', () => {
  const file = read('regions/portugal/stands.json');
  assert.equal(file.format, 'argus-stands');
  assert.equal(file.version, 1);
  assert.deepEqual(file.units, { height: 'm', diameter: 'cm', trees: '1/ha', crownBase: 'm', cover: '%', crownDensity: 'kg/m3', canopyDensity: 'kg/m3' });
  const { classes } = read('regions/portugal/crosswalk-cos2025.json');
  assert.deepEqual(checkStands(file, classes), []);
  assert.deepEqual(file.stands.filter((s) => s.basis).map((s) => s.code), ['5.1.1.5', '5.1.1.7'], 'only these have no mean stand in the source');
  for (const s of file.stands.filter((k) => !k.basis)) {
    const { length: [a0, a1], width: [b0, b1, b2], leaves: [c0, c1] } = s.coefficients;
    const apart = 100 / Math.sqrt(s.trees);
    const crown = s.height / (1 + a0 * Math.exp(-a1 * apart));
    assert.ok(Math.abs(s.height - crown - s.crownBase) <= 0.0501, `${s.group}: crown base`);
    const width = b0 * s.diameter ** b1 * apart ** b2;
    const density = (c0 * s.diameter ** c1) / ((Math.PI / 4) * width ** 2 * crown);
    const off = Math.abs(density / s.crownDensity - 1);
    assert.ok(off < (s.group === 'Quercus ilex s.l.' ? 0.3 : 0.08), `${s.group}: density ${density.toFixed(3)}`);
    assert.ok(s.canopyDensity > 0 && s.canopyDensity < s.crownDensity, `${s.group}: gaps only lower the density`);
    assert.equal(s.cover, Math.round(100 * s.canopyDensity / s.crownDensity), s.group);
    assert.equal(s.conifer, s.code.startsWith('5.1.2'), s.group);
  }
});

test('stands check rejects bad files', () => {
  const { classes } = read('regions/portugal/crosswalk-cos2025.json');
  const bad = (change) => { const x = read('regions/portugal/stands.json'); change(x); return checkStands(x, classes).join('; '); };
  assert.match(checkStands(null, classes)[0], /not an object/);
  assert.match(bad((x) => { x.version = 2; }), /version 1/);
  assert.match(bad((x) => { x.stands = 'none'; }), /must be a list/);
  assert.match(bad((x) => { x.units.cover = 'fraction'; }), /units/);
  assert.match(bad((x) => { x.stands.pop(); }), /5\.1\.1\.7 has no stand/);
  assert.match(bad((x) => { x.stands[1].code = x.stands[0].code; }), /used once/);
  assert.match(bad((x) => { x.stands[0].code = '6.1.1.1'; }), /forest class/);
  assert.match(bad((x) => { x.stands[0].cover = 0; }), /cover must be a number from 1 to 100/);
  assert.match(bad((x) => { x.stands[0].height = '6.5'; }), /height must be a number/);
  assert.match(bad((x) => { x.stands[0].crownBase = 9; }), /below height/);
  assert.match(bad((x) => { x.stands[0].extra = 1; }), /unknown field/);
  for (const wrong of [[0.2], [0.2, 9], ['0.2', 1.2], 0.2, null]) assert.match(bad((x) => { x.stands[0].crownBaseFromHeight = wrong; }), /crownBaseFromHeight must be/);
});
