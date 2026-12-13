import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wmsGetMap } from '../tools/probe/wms.js';

const layer = (role) => ({ role, url: 'https://example.test/wms?map=a', params: { layers: 'cover' } });
const width = (url) => {
  const [w, , e] = new URL(url).searchParams.get('BBOX').split(',').map(Number);
  return e - w;
};

test('the access check asks simulator map layers for a small area, others for the whole country', () => {
  const small = wmsGetMap(layer('simulator')), whole = wmsGetMap(layer('display'));
  assert.ok(width(small) < 10_000);
  assert.ok(width(whole) > 300_000);
  assert.equal(new URL(small).searchParams.get('LAYERS'), 'cover');
  assert.equal(new URL(small).searchParams.get('map'), 'a');
  assert.throws(() => wmsGetMap({ role: 'simulator', url: 'not an address', params: { layers: 'x' } }));
});
