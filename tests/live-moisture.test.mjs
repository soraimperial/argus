// Live fuel moisture of a run: scenarios, own values, shrubs from the Drought Code, and what the page is told.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liveMoisture, shrubMoisture, droughtCodeAt, ownLive, SHRUB_LINE, LIVE_FROM_WEATHER } from '../site/js/live-moisture.js';
import { loadChoices, buildJob, runNotes } from '../site/js/simulation.js';
import { simulateRothermel } from '../site/js/engine.js';
import { makeT } from '../site/js/i18n.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const scenarios = read('tables/scott-burgan-2005-moisture-scenarios.json');
const live = (over) => liveMoisture({ scenarios, mode: 'argus', live: LIVE_FROM_WEATHER, dc: 500, ...over });

test('shrubs dry as the Drought Code rises, and stay between the two ends of the line', () => {
  const at = [0, 200, 400, 600, 800, 1000, 3000].map(shrubMoisture);
  at.forEach((v, i) => assert.ok(!i || v < at[i - 1]));
  assert.ok(Math.abs(at[0] - SHRUB_LINE.dry - SHRUB_LINE.range) < 1e-9);
  assert.ok(at.at(-1) > SHRUB_LINE.dry);
  for (const bad of [-1, NaN, Infinity, null, undefined, '400']) assert.throws(() => shrubMoisture(bad), RangeError, String(bad));
});

test('from the weather: Argus mode takes shrubs from the Drought Code and grass from the scenario', () => {
  const r = live();
  assert.equal(r.herb, 0.6);
  assert.ok(Math.abs(r.woody - shrubMoisture(500) / 100) < 1e-12);
  assert.ok(r.notes.low < r.notes.woody && r.notes.woody < r.notes.high && r.notes.tested);
  assert.equal(live({ dc: SHRUB_LINE.tested[1] + 1 }).notes.tested, false);
  assert.equal(live({ dc: 0 }).notes.tested, false);
});

test('without a Drought Code the scenario stands in and the page is told; Reference mode never uses it', () => {
  const none = live({ dc: null });
  assert.deepEqual([none.herb, none.woody, none.notes.dc], [0.6, 0.9, null]);
  assert.deepEqual(live({ mode: 'reference' }), { herb: 0.6, woody: 0.9, notes: null });
});

test('a scenario or own values are used as they are, in both modes', () => {
  for (const mode of ['argus', 'reference']) {
    assert.deepEqual(live({ mode, live: 'L4' }), { herb: 1.2, woody: 1.5, notes: null });
    assert.deepEqual(live({ mode, live: { herb: 45, woody: 75 } }), { herb: 0.45, woody: 0.75, notes: null });
  }
  for (const bad of ['L9', '', undefined, null, 5, {}, { herb: 60 }, { herb: 60, woody: 5 }]) assert.throws(() => live({ live: bad }), Error, JSON.stringify(bad));
});

test('typed values: comma or point, 30 to 300; anything else is refused, never corrected', () => {
  assert.deepEqual(ownLive({ herb: '60,5', woody: ' 90 ' }), { herb: 60.5, woody: 90 });
  for (const v of ['', ' ', 'x', '29', '301', '-60', null, undefined, NaN, Infinity]) assert.equal(ownLive({ herb: 60, woody: v }), null, String(v));
  assert.equal(ownLive(null), null);
});

test('the Drought Code of the first hour of the run, or null', () => {
  const rows = [{ time: 0, dc: 400 }, { time: 3600e3, dc: 401 }, { time: 7200e3, dc: NaN }];
  assert.equal(droughtCodeAt(rows, 3600e3), 401);
  for (const [r, t] of [[rows, 7200e3], [rows, 5], [null, 0], [undefined, 0], [[], 0], [[null], 0]]) assert.equal(droughtCodeAt(r, t), null);
});

// Shrubs on flat ground, both modes, through the job and the engine.
const choices = loadChoices([{ group: 'portugal', file: read('regions/portugal/fuels.json'), variant: 'simulation-files' }], scenarios);
const time = Array.from({ length: 6 }, (_, i) => Date.UTC(2026, 7, 1, 12 + i));
const run = (mode, droughtCode, over = {}) => {
  const job = buildJob({ choice: { mode, fuelId: 'portugal:V-MAa', dead: { h1: 6, h10: 7, h100: 8 }, live: LIVE_FROM_WEATHER, hours: 3, noTrees: true, ...over }, choices, grid: { nx: 101, ny: 101, cs: 50, centreCell: [50, 50] },
    terrain: { Z: new Float64Array(10201), noData: new Uint8Array(10201) }, weather: { time, speed: Array(6).fill(15), wdir: Array(6).fill(270) }, startIndex: 0, droughtCode });
  return { job, cells: simulateRothermel(job).filter((t) => t < 1e8).length };
};

test('in a run: a drier season gives a larger fire in Argus mode and changes nothing in Reference mode', () => {
  assert.ok(run('argus', 900).cells > run('argus', 300).cells);
  assert.deepEqual(run('reference', 900).job.moisture, run('reference', 300).job.moisture);
  assert.equal(run('argus', 900, { live: 'L2' }).job.moisture.woody, 0.9);
  assert.equal(run('argus', 900, { live: 'L2' }).job.liveNotes, null);
});

test('the notes of a run, in both languages: no Drought Code, or one outside the tested range', () => {
  for (const l of ['en', 'pt']) {
    const t = makeT(read(`site/locales/${l}.json`), read('site/locales/en.json'));
    const said = (liveNotes) => runNotes({ T: [0, 5], moistureNotes: null, liveNotes }, t).join(' ');
    assert.match(said(live({ dc: null }).notes), /90%/);
    assert.match(said(live({ dc: 2500 }).notes), /2500/);
    assert.equal(said(live().notes), '');
    assert.equal(said(undefined), '');
  }
});

test('every note of a run has a short form in both languages, much shorter than the sentence and with the same values', () => {
  const source = readFileSync(new URL('../site/js/simulation.js', import.meta.url), 'utf8').match(/export function runNotes[\s\S]*?\r?\n}/)[0];
  const keys = [...source.matchAll(/t\('sim\.(\w+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 8);
  for (const l of ['en', 'pt']) {
    const { sim } = read(`site/locales/${l}.json`);
    for (const k of keys) {
      assert.ok(sim[k + '_short']?.length <= 60 && sim[k + '_short'].length < sim[k].length, `${l}: ${k}`);
      assert.deepEqual(sim[k + '_short'].match(/{\w+}/g), sim[k].match(/{\w+}/g), `${l}: ${k}`);
    }
  }
});
