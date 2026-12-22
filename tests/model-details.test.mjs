// The model details of a run: what each mode used, and that every text exists in both languages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { modelDetails } from '../site/js/model-details.js';

const locale = (l) => JSON.parse(readFileSync(new URL(`../site/locales/${l}.json`, import.meta.url), 'utf8'));

test('Reference mode lists its methods and no changes; Argus mode lists the changes', () => {
  const ref = modelDetails('reference'), arg = modelDetails('argus');
  assert.deepEqual(ref.changes, []);
  assert.deepEqual(arg.changes.map((c) => c.id), ['waf_argus', 'head_cap', 'weather_hourly']);
  assert.ok(ref.used.some((u) => u.id === 'waf_reference'));
  assert.ok(!arg.used.some((u) => u.id === 'waf_reference'));
});

test('an unknown mode is refused', () => {
  for (const m of ['Reference', '', undefined, null, 5]) assert.throws(() => modelDetails(m), RangeError, String(m));
});

test('every item has text in both languages, and a source unless it is a plain use of the forecast', () => {
  for (const l of ['en', 'pt']) {
    const texts = locale(l).details;
    for (const mode of ['reference', 'argus']) {
      const { used, changes } = modelDetails(mode);
      for (const item of [...used, ...changes]) {
        assert.ok(typeof texts['item_' + item.id] === 'string' && texts['item_' + item.id], `${l}: ${item.id}`);
        assert.ok(item.source === null || item.source.length > 0);
      }
    }
  }
  const noSource = [...modelDetails('reference').used, ...modelDetails('argus').changes].filter((i) => i.source === null).map((i) => i.id);
  assert.deepEqual(noSource, ['weather_constant', 'weather_hourly']);
});

test('the changes of Argus mode do not appear in Reference mode', () => {
  const ref = new Set(modelDetails('reference').used.map((u) => u.id));
  for (const c of modelDetails('argus').changes) assert.ok(!ref.has(c.id), c.id);
});
