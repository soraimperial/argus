import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQueue, mayPass, patiently } from '../site/js/queue.js';
import { fetchJson, NetError } from '../site/js/net.js';

const later = (ms, value) => new Promise((r) => { setTimeout(() => r(value), ms); });
const http = (status) => Object.assign(new NetError('HTTP', `server answered ${status}`), { status });

test('the network helper tells which HTTP error it was', async () => {
  const fetchImpl = async () => new Response('busy', { status: 429 });
  await assert.rejects(fetchJson('https://x.test/', { fetchImpl }), (e) => e.code === 'HTTP' && e.status === 429 && mayPass(e));
});

test('only errors that may pass by themselves are tried again', async () => {
  for (const e of [http(429), http(503), new NetError('NETWORK', '')]) assert.equal(mayPass(e), true);
  for (const e of [http(400), http(404), new NetError('TIMEOUT', ''), new NetError('NOT_JSON', ''), new Error('gaps'), null]) assert.equal(mayPass(e), false);
  let n = 0;
  assert.equal(await patiently(async () => { n += 1; if (n < 3) throw http(429); return 'ok'; }, { waits: [1, 1] }), 'ok');
  assert.equal(n, 3);
  n = 0;
  await assert.rejects(patiently(async () => { n += 1; throw http(429); }, { waits: [1, 1] }), /429/);
  assert.equal(n, 3, 'gives up after the last wait');
  n = 0;
  await assert.rejects(patiently(async () => { n += 1; throw http(400); }, { waits: [1, 1] }), /400/);
  assert.equal(n, 1);
});

test('a change of place ends the wait at once, without another try', async () => {
  const ctrl = new AbortController();
  let n = 0;
  const t0 = Date.now();
  setTimeout(() => ctrl.abort(), 10);
  await assert.rejects(patiently(async () => { n += 1; throw http(429); }, { signal: ctrl.signal, waits: [20000] }));
  assert.equal(n, 1);
  assert.ok(Date.now() - t0 < 5000);
});

test('jobs run one after another, in order; a failed one does not stop the next', async () => {
  const q = createQueue(), log = [];
  const job = (name, fail) => async () => { log.push(`${name} starts`); await later(5); log.push(`${name} ends`); if (fail) throw new Error(name); return name; };
  const all = await Promise.allSettled([q.add('a', job('a')), q.add('b', job('b', true)), q.add('c', job('c'))]);
  assert.deepEqual(log, ['a starts', 'a ends', 'b starts', 'b ends', 'c starts', 'c ends']);
  assert.deepEqual(all.map((r) => r.value ?? r.reason.message), ['a', 'b', 'c']);
});

test('the same key asked twice is one job; asked again after its end it is a new one', async () => {
  const q = createQueue();
  let n = 0;
  const job = async () => { n += 1; await later(5); return n; };
  assert.deepEqual(await Promise.all([q.add('a', job), q.add('a', job)]), [1, 1]);
  assert.equal(await q.add('a', job), 2);
});

test('a job that waits is dropped only when everyone who asked for it has left; one that runs is finished', async () => {
  const q = createQueue(), log = [], one = new AbortController(), two = new AbortController(), three = new AbortController();
  const running = q.add('run', async (left) => { await later(20); log.push(`run ends, left ${left.aborted}`); }, one.signal);
  const dropped = q.add('dropped', async () => { log.push('never'); }, two.signal);
  const kept = [q.add('kept', async () => { log.push('kept'); }, two.signal), q.add('kept', async () => { log.push('never'); }, three.signal)];
  await later(1);
  one.abort(); two.abort();
  await assert.rejects(dropped);
  await running; await Promise.all(kept);
  assert.deepEqual(log, ['run ends, left true', 'kept']);
});
