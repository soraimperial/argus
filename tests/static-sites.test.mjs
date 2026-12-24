import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseStaticSites, siteAt } from '../site/js/static-sites.js';
import { findSites } from '../tools/static-sites/find-sites.mjs';

const site = { id: 'a', lon: -8, lat: 40, radiusM: 500, place: 'X', kind: null };
const file = (sites) => ({ format: 'argus-static-sites', version: 1, sites });

test('a site holds the hotspots within its radius', () => {
  const sites = parseStaticSites(file([site]));
  assert.equal(siteAt(sites, { lon: -8, lat: 40.004 }).id, 'a'); // 445 m north
  assert.equal(siteAt(sites, { lon: -8, lat: 40.005 }), null); // 557 m
  assert.equal(siteAt(sites, { lon: -8.0058, lat: 40 }).id, 'a'); // 495 m west
  assert.equal(siteAt(sites, { lon: -8.0065, lat: 40 }), null);
  assert.equal(siteAt([], { lon: -8, lat: 40 }), null);
});

test('a bad file is refused as a whole', () => {
  for (const bad of [null, {}, { ...file([]), version: 2 }, file(null), file([null]), file([site, site]), file([{ ...site, lat: 95 }]),
    file([{ ...site, lon: '1' }]), file([{ ...site, radiusM: 0 }]), file([{ ...site, radiusM: 9000 }]), file([{ ...site, place: 1 }]), file([{ ...site, kind: 3 }]), file([{ ...site, kind: undefined }])]) {
    assert.throws(() => parseStaticSites(bad), RangeError);
  }
});

test('a place becomes a site only when seen as static on 10 days in 6 months', () => {
  const day = (i, months) => `2026-${String((i % months) + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
  const spots = (n, months, lat, extra = {}) => Array.from({ length: n }, (_, i) => ({ lon: -8 + (i % 2) * 0.003, lat, date: day(i, months), confidence: 'n', type: '2', ...extra }));
  const found = findSites([...spots(12, 6, 40), ...spots(9, 6, 41), ...spots(12, 5, 39), ...spots(12, 6, 38, { type: '0' }), ...spots(12, 6, 37, { confidence: 'l' })]);
  assert.equal(found.length, 1);
  assert.equal(found[0].lat, 40);
  assert.equal(found[0].days, 12);
  assert.ok(found[0].radiusM > 300 && found[0].radiusM < 330, `half of 256 m plus half a pixel, got ${found[0].radiusM}`);
});

test('a few stray hotspots do not stretch the circle of a site', () => {
  const spots = Array.from({ length: 60 }, (_, i) => ({ lon: -8, lat: 40 + (i >= 58 ? 0.006 : 0), date: `2026-0${(i % 6) + 1}-${String((i % 28) + 1).padStart(2, '0')}`, confidence: 'n', type: '2' }));
  const [s] = findSites(spots);
  assert.equal(s.lat, 40);
  assert.equal(s.radiusM, 188, 'half a pixel; the two hotspots 668 m away are left out');
});

test('a confirmed place names a site found by the rule, or becomes one even where the archive says vegetation', () => {
  const at = (lat, type, months) => Array.from({ length: 12 }, (_, i) => ({ lon: -8, lat, date: `2026-${String((i % months) + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`, confidence: 'n', type }));
  const spots = [...at(40, '2', 6), ...at(41, '0', 4)];
  const found = findSites(spots, [{ lon: -8, lat: 40, kind: 'refinery' }, { lon: -8.001, lat: 41, kind: 'steelworks' }]);
  assert.deepEqual(found.map((s) => [s.lat, s.kind]).sort(), [[40, 'refinery'], [41, 'steelworks']]);
  assert.equal(findSites(spots)[0].kind, null);
  assert.throws(() => findSites(spots, [{ lon: -7, lat: 39, kind: 'x' }]), RangeError);
});

test('the list of Portugal is valid', () => {
  const data = JSON.parse(readFileSync(new URL('../regions/portugal/static-sites.json', import.meta.url), 'utf8'));
  const sites = parseStaticSites(data);
  assert.ok(sites.length >= 5);
  assert.ok(data.sites.every((s) => s.kind !== null || (s.days >= 10 && s.months >= 6)));
});
