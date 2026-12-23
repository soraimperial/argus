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
