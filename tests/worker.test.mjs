// The worker must answer every message, including bad ones, and never throw.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const sent = [];
globalThis.self = { postMessage: (m) => sent.push(m) };
await import('../site/js/worker.js');
const send = (data) => { sent.length = 0; self.onmessage({ data }); return sent[0]; };

test('answers bad messages with an error code', () => {
  for (const data of [null, 42, 'x', {}, { id: 2, kind: 'nope', args: {} }, { id: 3, kind: 'rothermel' },
    { id: 4, kind: 'rothermel', args: { nx: 1 } }, { id: 5, kind: '__proto__', args: {} }]) {
    const r = send(data);
    assert.equal(r.ok, false, JSON.stringify(data));
    assert.equal(r.code, 'INVALID_INPUT');
  }
});
