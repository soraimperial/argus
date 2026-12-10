// The worker must answer every message, including bad ones, and never throw.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const sent = [];
globalThis.self = { postMessage: (m) => sent.push(m) };
await import('../site/js/worker.js');
const send = (data) => { sent.length = 0; self.onmessage({ data }); return sent[0]; };

test('runs a good job', () => {
  const n = 15;
  const r = send({ id: 1, kind: 'simulate', args: { Z: new Float64Array(n * n), fuel: new Float64Array(n * n).fill(1),
    nx: n, ny: n, src: [[7, 7]], speed: [20], wdir: [0], rh: [40], cs: 50, minutes: 60 } });
  assert.equal(r.ok, true); assert.equal(r.id, 1); assert.ok(r.result instanceof Float64Array);
});

test('answers bad messages with an error code', () => {
  for (const data of [null, 42, 'x', {}, { id: 2, kind: 'nope', args: {} }, { id: 3, kind: 'simulate' },
    { id: 4, kind: 'simulate', args: { nx: 1 } }, { id: 5, kind: '__proto__', args: {} }]) {
    const r = send(data);
    assert.equal(r.ok, false, JSON.stringify(data));
    assert.equal(r.code, 'INVALID_INPUT');
  }
});
