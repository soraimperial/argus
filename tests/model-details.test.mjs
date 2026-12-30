// The model details of a run: what each mode used, and that every text exists in both languages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { modelDetails } from '../site/js/model-details.js';

const locale = (l) => JSON.parse(readFileSync(new URL(`../site/locales/${l}.json`, import.meta.url), 'utf8'));

test('Reference mode lists its methods and no changes; Argus mode lists the changes', () => {
  const ref = modelDetails('reference'), arg = modelDetails('argus');
  assert.deepEqual(ref.changes, []);
  assert.deepEqual(arg.changes.map((c) => c.id), ['waf_argus', 'crown_argus', 'build_up', 'head_cap', 'weather_hourly']);
  assert.ok(ref.used.some((u) => u.id === 'waf_reference'));
  assert.ok(!arg.used.some((u) => u.id === 'waf_reference'));
  assert.ok(ref.used.some((u) => u.id === 'crown_reference') && !arg.used.some((u) => u.id === 'crown_reference'));
});

test('the fuel comes from land cover alone or from the fuel map, in both modes', () => {
  for (const mode of ['reference', 'argus']) {
    const ids = (fromMap) => modelDetails(mode, true, false, true, fromMap).used.map((i) => i.id).filter((i) => i.startsWith('fuel_'));
    assert.deepEqual([ids(true), ids(false)], [['fuel_map'], ['fuel_cover']]);
  }
});

test('an unknown mode is refused', () => {
  for (const m of ['Reference', '', undefined, null, 5]) assert.throws(() => modelDetails(m), RangeError, String(m));
});

test('every item has text in both languages, and a source unless it is a plain use of the forecast', () => {
  for (const l of ['en', 'pt']) {
    const texts = locale(l).details;
    for (const [mode, fromWeather] of [['reference', false], ['reference', true], ['argus', false], ['argus', true]]) {
      const { used, changes } = modelDetails(mode, fromWeather);
      for (const item of [...used, ...changes]) {
        assert.ok(typeof texts['item_' + item.id] === 'string' && texts['item_' + item.id], `${l}: ${item.id}`);
        assert.ok(item.source === null || item.source.length > 0);
      }
    }
  }
  const noSource = [...modelDetails('reference').used, ...modelDetails('argus').changes].filter((i) => i.source === null).map((i) => i.id);
  assert.deepEqual(noSource, ['weather_constant', 'moisture_fixed', 'live_fixed', 'weather_hourly']);
});

test('the changes of Argus mode do not appear in Reference mode', () => {
  const ref = new Set(modelDetails('reference').used.map((u) => u.id));
  for (const c of modelDetails('argus').changes) assert.ok(!ref.has(c.id), c.id);
});

test('own wind takes the place of the forecast wind in both modes, and has its text', () => {
  for (const mode of ['reference', 'argus']) {
    const { used, changes } = modelDetails(mode, true, true), ids = [...used, ...changes].map((i) => i.id);
    assert.ok(used.some((i) => i.id === 'wind_own'), mode);
    assert.ok(!ids.includes('weather_constant') && !ids.includes('weather_hourly'), mode);
  }
  for (const l of ['en', 'pt']) assert.ok(locale(l).details.item_wind_own);
});

test('dead fuel moisture: entered, the published tables (Reference) or the two hourly methods (Argus)', () => {
  const ids = (mode, w) => { const d = modelDetails(mode, w); return { used: d.used.map((i) => i.id).filter((i) => i.startsWith('moisture')), changes: d.changes.map((i) => i.id).filter((i) => i.startsWith('moisture')) }; };
  assert.deepEqual(ids('reference', true), { used: ['moisture_tables'], changes: [] });
  assert.deepEqual(ids('argus', true), { used: [], changes: ['moisture_forest', 'moisture_open', 'moisture_heights'] });
  for (const mode of ['reference', 'argus']) assert.deepEqual(ids(mode, false), { used: ['moisture_fixed'], changes: [] });
});

test('live fuel moisture: chosen, or shrubs from the Drought Code as a change of Argus mode', () => {
  const chosen = modelDetails('argus', true), dc = modelDetails('argus', true, false, true);
  assert.ok(chosen.used.some((i) => i.id === 'live_fixed') && !chosen.changes.some((i) => i.id === 'live_dc'));
  assert.ok(!dc.used.some((i) => i.id === 'live_fixed') && dc.changes.some((i) => i.id === 'live_dc' && i.source));
  const reference = modelDetails('reference', true, false, true);
  assert.ok(reference.used.some((i) => i.id === 'live_fixed'));
  assert.deepEqual(reference.changes, []);
  for (const l of ['en', 'pt']) assert.ok(locale(l).details.item_live_dc);
});
