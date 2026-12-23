import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../site/js/radar.js';

const NOW = Date.UTC(2026, 11, 23, 1, 39), AT = (m) => Date.UTC(2026, 11, 23, 1, m);
const missing = () => { throw new R.RadarError('MISSING'); };

test('file names are in UTC, on whole 5 minutes', () => {
  assert.equal(R.pictureUrl(AT(35)), 'https://www.ipma.pt/resources.www/transf/radar/por/pcr-2026-12-23T0135.png');
  for (const bad of [AT(36), NaN, -300000, '1', undefined]) assert.throws(() => R.pictureUrl(bad), RangeError);
});

test('one colour for each band of the legend, and one for "no rain"', () => {
  assert.equal(R.KEY.colours.length, R.KEY.limits.length + 1);
  assert.ok(R.KEY.limits.every((v, i, a) => i === 0 || v > a[i - 1]));
});

test('the picture lands where the map has its corners; capes drawn in it are where they should be', () => {
  const y = (lat) => -Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * (180 / Math.PI);
  const project = ([lng, lat]) => ({ x: 40 * lng + 700, y: 40 * y(lat) + 2000 });
  const [a, b, c, d, e, f] = R.placement(project).match(/-?[\d.]+/g).map(Number);
  assert.ok(Math.abs(b) < 1e-6 && Math.abs(c) < 1e-6);
  assert.ok(Math.abs(a / d - 1) < 0.001); // same scale both ways: the pictures are in Web Mercator
  // Read off the coastline of a picture: Cape St Vincent (641, 1645) and Cabo Raso (551, 1252).
  for (const [px, py, lng, lat] of [[641, 1645, -8.996, 37.023], [551, 1252, -9.485, 38.709]]) {
    const p = project([lng, lat]);
    assert.ok(Math.abs((a * px + e - p.x) / a) < 4 && Math.abs((d * py + f - p.y) / d) < 4);
  }
});

test('the newest picture is searched backwards, and only newer ones are asked for later', async () => {
  let now = NOW;
  const asked = [], r = R.createRadar({ now: () => now, load: async (url) => { asked.push(url.slice(-8, -4)); return Number(url.slice(-8, -4)) > 130 ? missing() : {}; } });
  assert.equal(await r.newest(), AT(30));
  assert.deepEqual(asked, ['0135', '0130']);
  now += 60000;
  assert.equal(await r.newest(), AT(30));
  assert.deepEqual(asked.slice(2), ['0140', '0135']);
  await r.picture(AT(30));
  assert.equal(asked.length, 4); // kept
});

test('no picture for an hour, no answer in time, and pictures too old to keep', async () => {
  let n = 0, now = NOW;
  await assert.rejects(R.createRadar({ now: () => NOW, load: async () => { n++; missing(); } }).newest(), (e) => e.code === 'MISSING');
  assert.equal(n, 12);
  n = 0;
  await assert.rejects(R.createRadar({ now: () => NOW, load: async () => { n++; throw new R.RadarError('TIMEOUT'); } }).newest(), (e) => e.code === 'TIMEOUT');
  assert.equal(n, 1);
  const r = R.createRadar({ now: () => now, load: async () => ({}) });
  await r.newest();
  now += 6 * 3600000;
  await r.newest();
  assert.equal(r.kept(), 1);
  assert.deepEqual([R.isOld(NOW, NOW + 6 * 60000), R.isOld(NOW, NOW + 25 * 60000)], [false, true]);
});

test('a picture is refused when it is missing, late, given up or of another size', async () => {
  let img;
  globalThis.document = { createElement: () => { img = { removeAttribute() { img.src = null; } }; return img; } };
  const u = 'https://example.org/a.png', code = (c) => (e) => e.code === c;
  let p = R.loadPicture(u); Object.assign(img, { naturalWidth: 1500, naturalHeight: 2331 }); img.onload();
  assert.equal((await p).src, u);
  p = R.loadPicture(u); Object.assign(img, { naturalWidth: 10, naturalHeight: 10 }); img.onload(); await assert.rejects(p, code('SIZE'));
  p = R.loadPicture(u); img.onerror(); await assert.rejects(p, code('MISSING'));
  await assert.rejects(R.loadPicture(u, { timeoutMs: 5 }), code('TIMEOUT'));
  const c = new AbortController(); p = R.loadPicture(u, { signal: c.signal }); c.abort(); await assert.rejects(p, code('ABORTED'));
  await assert.rejects(R.loadPicture(u, { signal: c.signal }), code('ABORTED'));
});
