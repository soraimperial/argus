// Crown fire (SPREAD_MODEL.md, section 8.1): published examples, and the tables of the document itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';
import { cellBehaviour } from '../site/js/behaviour.js';
import { CrownError, criticalIntensity, criticalRate, coniferCrownRate, crownWind, crownHeadRate, crownFire } from '../site/js/crown.js';

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const read = (p) => JSON.parse(text(p));
const model10 = loadFuelModels(read('fuels/anderson-1982.json')).get('FM10');
const pt = loadFuelModels(read('regions/portugal/fuels.json'));
const fuelOf = new Map(read('regions/portugal/crosswalk-cos2025.json').classes.map((c) => [c.code, c.fuel]));
const stands = read('regions/portugal/stands.json').stands;
const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);

test('published examples: start, critical rate, conifer rate (Table 8.1-2)', () => {
  close(criticalIntensity(3, 100), 875, 1);
  close(criticalRate(0.2), 15, 1e-9);
  for (const [U, m, d, printed] of [[50, 0.04, 0.2, 137], [75, 0.04, 0.2, 196], [74, 0.09, 0.05, 63.2], [74, 0.09, 0.1, 72.2]]) {
    close(coniferCrownRate({ wind10Kmh: U, dead1h: m, canopyDensity: d }), printed, 0.035 * printed, `wind ${U}`);
  }
});

test('worked examples of Scott and Reinhardt (2001): start and Rothermel crown rate, on a slope', () => {
  for (const { mo, cbh, cbd, I0, Rac, active } of [
    { mo: [0.05, 0.06, 0.08, 1.17], cbh: 1.5, cbd: 0.06, I0: 309, Rac: 50, active: 23.1 },
    { mo: [0.08, 0.09, 0.10, 1.17], cbh: 0.9, cbd: 0.21, I0: 144, Rac: 14, active: 20.4 },
  ]) {
    close(criticalIntensity(cbh), I0, 1);
    close(criticalRate(cbd), Rac, 0.5);
    const moisture = { h1: mo[0], h10: mo[1], h100: mo[2], herb: mo[3], woody: mo[3] };
    const joined = crownWind({ model10, moisture, wind10Kmh: 40 * 1.15, slope: 0.2 }); // 40 km/h at 6.1 m, blowing upslope
    close(crownHeadRate({ mode: 'reference', conifer: true, joined }), active, 0.02 * active);
  }
});

// The document's own example: level ground, dead fuel 7, 8 and 8 %, live 85 %, August.
const moisture = { h1: 0.07, h10: 0.08, h100: 0.08, herb: 0.85, woody: 0.85 };
function run(mode, s, U) {
  const canopy = { coverPercent: s.cover, heightFt: s.height / 0.3048 };
  const b = cellBehaviour({ mode, model: pt.get(fuelOf.get(s.code)), moisture, wind10Kmh: U, canopy, month: 8, noTrees: false });
  const joined = crownWind({ model10, moisture, wind10Kmh: U });
  const crownRate = crownHeadRate({ mode, conifer: s.conifer, joined, dead1h: moisture.h1, canopyDensity: s.canopyDensity });
  return { Rs: b.rateHead, ...crownFire({ mode, stand: s, surfaceRate: b.rateHead, heatPerArea: b.heatPerArea, crownRate }) };
}
const firstWind = (mode, s, ok) => { for (let U = 1; U <= 120; U++) if (ok(run(mode, s, U).type)) return U; return Infinity; };
const names = {
  'Maritime pine': 'Pinus pinaster', 'Stone pine': 'Pinus pinea', 'Other conifers': 'Other conifers', Eucalypt: 'Eucalypts', 'Cork oak': 'Quercus suber',
  'Holm oak': 'Quercus ilex s.l.', 'Other oaks': 'Other oaks', Chestnut: 'Castanea sativa', 'Other broadleaved': 'Other broadleaves', Acacia: 'Acacia', Carob: 'Carob',
};
const value = (cell) => (cell === 'over 120' ? Infinity : /^[\d. ]+$/.test(cell) ? Number(cell.replaceAll(' ', '')) : cell);
function table(number) {
  const lines = text('SPREAD_MODEL.md').split(/\r?\n/);
  const from = lines.findIndex((l) => l.startsWith(`**Table ${number}.**`));
  const start = lines.findIndex((l, i) => i > from && l.startsWith('|---'));
  const rows = [];
  for (let i = start + 1; lines[i].startsWith('|'); i++) rows.push(lines[i].split('|').slice(1, -1).map((c) => value(c.trim())));
  assert.equal(rows.length, stands.length, `Table ${number} has one row per stand`);
  return rows.map((r) => [stands.find((s) => s.group === names[r[0]]), r]);
}

test('Argus mode gives Table 8.1-3, every forest type', () => {
  for (const [s, [name, I0, Rac, type, Rs, R, Is, I, start, active]] of table('8.1-3')) {
    const o = run('argus', s, 40);
    assert.equal(o.type, type, name);
    close(o.criticalIntensity, I0, 0.51, name); close(o.criticalRate, Rac, 0.51, name);
    close(o.Rs, Rs, 0.051, name); close(o.rate, R, 0.051, name);
    close(o.surfaceIntensity, Is, 0.51, name); close(o.intensity, I, 0.51, name);
    assert.equal(firstWind('argus', s, (t) => t !== 'surface'), start, name);
    assert.equal(firstWind('argus', s, (t) => t === 'active'), active, name);
  }
});

test('Reference mode gives the Finney columns of Table 8.1-4, every forest type', () => {
  for (const [s, [name, cover, Rs, R, , active]] of table('8.1-4')) {
    const o = run('reference', s, 40);
    assert.equal(s.cover, cover, name);
    assert.equal(o.type, name === 'Acacia' ? 'active' : name === 'Carob' ? 'surface' : 'passive', name);
    close(o.Rs, Rs, 0.051, name); close(o.rate, R, 0.051, name);
    assert.equal(firstWind('reference', s, (t) => t === 'active'), active, name);
  }
});

const stand = { height: 11.1, crownBase: 3.6, canopyDensity: 0.073 };
const fire = { mode: 'argus', stand, surfaceRate: 10, heatPerArea: 25000, crownRate: 60 };

test('below the critical intensity nothing changes, in both modes', () => {
  for (const mode of ['argus', 'reference']) {
    const o = crownFire({ ...fire, mode, surfaceRate: 1 });
    assert.deepEqual([o.type, o.rate, o.share], ['surface', 1, 0]);
    close(o.intensity, 25000 / 60, 1e-9);
  }
  const none = crownFire({ ...fire, stand: { ...stand, crownBase: 0 }, surfaceRate: 0, heatPerArea: 0 });
  assert.deepEqual([none.type, none.rate, none.intensity], ['surface', 0, 0]);
});

test('share burnt: 0.9 at nine tenths of the way to the critical rate (Finney 1998, eq. 26)', () => {
  const R0 = 60 * criticalIntensity(3.6) / 25000, Rac = criticalRate(0.073);
  close(crownFire({ ...fire, crownRate: null, surfaceRate: R0 + 0.9 * (Rac - R0) }).share, 0.9, 1e-9);
  assert.equal(crownFire({ ...fire, stand: { ...stand, crownBase: 11, canopyDensity: 1 }, surfaceRate: 30, crownRate: null }).share, 1);
});

test('an active crown fire is never slower than the surface fire below it', () => {
  assert.equal(crownFire({ ...fire, surfaceRate: 80, crownRate: 50 }).rate, 80);
});

test('slope and wind joined: level ground gives the wind back, uphill adds, across turns the fire', () => {
  const at = (o) => crownWind({ model10, moisture, wind10Kmh: 20, ...o });
  close(at({}).wind10Kmh, 20, 1e-6);
  assert.ok(at({ slope: 0.5 }).wind10Kmh > 20);
  assert.ok(at({ slope: 0.3, windToUpslope: 180 }).wind10Kmh < 20);
  assert.ok(at({ wind10Kmh: 0, slope: 0.5 }).wind10Kmh > 0);
  const across = at({ slope: 0.5, windToUpslope: 90 }).direction;
  assert.ok(across > 0 && across < 90);
});

test('bad input is refused', () => {
  const bad = [
    () => crownFire({ ...fire, mode: 'other' }), () => crownFire({ ...fire, stand: null }), () => crownFire({ ...fire, stand: { ...stand, crownBase: 12 } }),
    () => crownFire({ ...fire, stand: { ...stand, canopyDensity: 0 } }), () => crownFire({ ...fire, surfaceRate: NaN }), () => crownFire({ ...fire, heatPerArea: -1 }),
    () => crownFire({ ...fire, crownRate: undefined }), () => crownFire({ ...fire, mode: 'reference', crownRate: null }), () => crownFire({ ...fire, foliar: '100' }),
    () => crownWind({ model10: pt.get('M-PIN'), moisture, wind10Kmh: 20 }), () => crownWind({ model10, moisture, wind10Kmh: -1 }),
    () => crownHeadRate({ mode: 'argus', conifer: undefined, joined: { wind10Kmh: 20 }, dead1h: 0.07, canopyDensity: 0.1 }),
    () => coniferCrownRate({ wind10Kmh: 20, dead1h: NaN, canopyDensity: 0.1 }), () => crownHeadRate({ mode: 'reference', conifer: true }),
  ];
  bad.forEach((f, i) => assert.throws(f, CrownError, `case ${i}`));
});
