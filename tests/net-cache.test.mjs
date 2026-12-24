import test from 'node:test';
import assert from 'node:assert/strict';
import { cacheFor, fetchJson } from '../site/js/net.js';

test('own files are checked with the server before a kept copy is used; other services are left alone', async () => {
  const page = 'https://argus.test/site/';
  assert.equal(cacheFor('https://argus.test/regions/world/region.json', page), 'no-cache');
  assert.equal(cacheFor('../regions/world/region.json', page), 'no-cache');
  for (const url of ['https://api.open-meteo.com/v1/forecast', 'http://argus.test/x.json', 'https://argus.test:8443/x.json', 'http://']) {
    assert.equal(cacheFor(url, page), 'default', url);
  }
  assert.equal(cacheFor('https://argus.test/x.json', undefined), 'default', 'outside a page');
  let asked;
  await fetchJson('https://x.test/a.json', { fetchImpl: async (_url, options) => { asked = options; return new Response('{}'); } });
  assert.equal(asked.cache, 'default');
});

test('an answer larger than the limit is given up while it comes, not after', async () => {
  let sent = 0, stopped = false;
  const body = new ReadableStream({ pull(c) { sent += 1; c.enqueue(new Uint8Array(1000).fill(32)); }, cancel() { stopped = true; } });
  await assert.rejects(fetchJson('https://x.test/a.json', { maxBytes: 5000, fetchImpl: async () => new Response(body) }), { code: 'TOO_LARGE' });
  assert.ok(stopped && sent < 20, `${sent} pieces`);
  const parts = new TextEncoder().encode('{"a":"ção"}'), cut = new ReadableStream({ start(c) { for (const b of parts) c.enqueue(Uint8Array.of(b)); c.close(); } });
  assert.deepEqual(await fetchJson('https://x.test/a.json', { fetchImpl: async () => new Response(cut) }), { a: 'ção' });
});
