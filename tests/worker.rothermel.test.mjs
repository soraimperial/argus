// The worker's Rothermel job: a good run, and bad input answered with an error code, never a throw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadFuelModels } from '../site/js/fuels.js';

const sent = [];
globalThis.self = { postMessage: (m) => sent.push(m) };
await import('../site/js/worker.js');
const send = (data) => { sent.length = 0; self.onmessage({ data }); return sent[0]; };

const sb = loadFuelModels(JSON.parse(readFileSync(new URL('../fuels/scott-burgan-2005.json', import.meta.url))));
const dry = { h1: 0.06, h10: 0.07, h100: 0.08, herb: 0.9, woody: 1.0 };
const n = 21;
const args = (extra = {}) => ({
  mode: 'reference', models: [sb.get('GR4')], nx: n, ny: n, cs: 30, Z: new Float64Array(n * n), fuel: new Float64Array(n * n).fill(1),
  src: [[10, 10]], weather: { wind10Kmh: [15], windFromDeg: [270] }, moisture: dry, month: 7, minutes: 600, ...extra,
});

test('runs a good Rothermel job in both modes and hands the arrival times over', () => {
  for (const mode of ['reference', 'argus']) {
    const r = send({ id: 7, kind: 'rothermel', args: args({ mode }) });
    assert.equal(r.ok, true, mode);
    assert.equal(r.id, 7);
    assert.ok(r.result instanceof Float64Array && r.result.length === n * n);
    assert.equal(r.result[10 * n + 10], 0);
    assert.ok(r.result[10 * n + 14] > 0 && r.result[10 * n + 14] < 1e9);
  }
});

test('bad Rothermel input is answered with an error code', () => {
  const cases = [
    args({ mode: 'fast' }), args({ models: [] }), args({ neighbours: 20 }), args({ moisture: { h1: 0.06 } }),
    args({ fuel: new Float64Array(5) }), args({ src: [[99, 99]] }), args({ weather: { wind10Kmh: [], windFromDeg: [] } }),
    args({ minutes: 0 }), args({ month: 13 }),
  ];
  for (const a of cases) {
    const r = send({ id: 8, kind: 'rothermel', args: a });
    assert.equal(r.ok, false);
    assert.equal(r.id, 8);
    assert.ok(['INVALID_INPUT', 'TOO_LARGE'].includes(r.code), `${r.code}: ${r.detail}`);
    assert.ok(typeof r.detail === 'string' && r.detail.length > 0);
  }
  assert.equal(send({ id: 9, kind: 'rothermel' }).code, 'INVALID_INPUT');
  assert.equal(send({ id: 10, kind: 'rothermel', args: null }).code, 'INVALID_INPUT');
});

test('a run over its time budget is answered with TIMEOUT', () => {
  const big = 400;
  const r = send({ id: 11, kind: 'rothermel', args: args({ nx: big, ny: big, Z: new Float64Array(big * big), fuel: new Float64Array(big * big).fill(1),
    src: [[200, 200]], minutes: 4000, budgetMs: 1 }) });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'TIMEOUT');
});
