// The tabs of the page: what exists, what is built, bad names, texts in both languages, and that index.html and app.js agree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TABS, DEFAULT_TAB, isBuilt, placeOf, toolFor } from '../site/js/tabs.js';

const read = (path) => readFileSync(new URL(`../site/${path}`, import.meta.url), 'utf8');
const html = read('index.html');

test('tabs: six, with Vigil and Ignis / Ignition built', () => {
  assert.deepEqual(Object.keys(TABS), ['vigil', 'ignis', 'panorama', 'indicia', 'probatio', 'eyes']);
  assert.deepEqual(Object.keys(TABS).filter((t) => isBuilt(t)), ['vigil', 'ignis']);
  assert.deepEqual(TABS.ignis.filter((s) => isBuilt('ignis', s)), ['ignition']);
});

test('map clicks: things and weather in Vigil, ignition and things in Ignis, nothing elsewhere', () => {
  assert.equal(toolFor('vigil'), 'thing');
  assert.equal(toolFor('vigil', { right: true }), 'weather');
  assert.equal(toolFor('vigil', { touch: true }), 'thing-or-weather');
  assert.equal(toolFor('ignis'), 'ignition');
  assert.equal(toolFor('ignis', { touch: true }), 'ignition');
  assert.equal(toolFor('ignis', { right: true }), 'thing');
  assert.equal(toolFor('vigil', { right: true, touch: true }), 'weather'); // a long press
  for (const tab of ['panorama', 'indicia', 'probatio', 'eyes', 'nope', undefined]) {
    for (const how of [undefined, { right: true }, { touch: true }]) assert.equal(toolFor(tab, how), null, String(tab));
  }
});

test('tabs: a tab opens on its first subtab; a wish is kept when it exists', () => {
  assert.deepEqual(placeOf('vigil'), { tab: 'vigil', sub: null, built: true });
  assert.deepEqual(placeOf('ignis'), { tab: 'ignis', sub: 'ignition', built: true });
  assert.deepEqual(placeOf('ignis', 'burn'), { tab: 'ignis', sub: 'burn', built: false });
  assert.deepEqual(placeOf('panorama'), { tab: 'panorama', sub: 'hazard', built: false });
  assert.deepEqual(placeOf('probatio'), { tab: 'probatio', sub: null, built: false });
});

test('tabs: unknown names from storage fall back, never break', () => {
  for (const bad of [null, undefined, 5, {}, '', 'nope', 'constructor', '__proto__']) assert.equal(placeOf(bad, bad).tab, DEFAULT_TAB, String(bad));
  assert.equal(placeOf('ignis', 'origin').sub, 'ignition');
  assert.equal(isBuilt('nope'), false);
  assert.equal(isBuilt('nope', 'x'), false);
});

test('tabs: every tab and subtab has its texts in both languages', () => {
  for (const lang of ['en', 'pt']) {
    const { tabs } = JSON.parse(read(`locales/${lang}.json`));
    for (const [tab, subs] of Object.entries(TABS)) {
      for (const key of [tab, `${tab}_about`, ...subs.map((s) => `${tab}_${s}`)]) assert.ok(tabs[key], `${lang} ${key}`);
    }
    assert.match(tabs.unbuilt, /\{name\}/);
  }
});

test('page: parts that belong to a tab name a real one, and the styles hide them in the others', () => {
  const used = new Set([...html.matchAll(/data-in="([^"]*)"/g)].map((m) => m[1]));
  const css = read('css/app.css');
  assert.ok(used.size > 0);
  for (const tab of used) {
    assert.ok(tab in TABS, tab);
    assert.ok(css.includes(`body:not([data-tab="${tab}"]) [data-in="${tab}"]`), tab);
  }
});

test('page: every element app.js looks for by its id is in index.html, once', () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'an id is used twice');
  const wanted = new Set([...read('js/app.js').matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]));
  assert.deepEqual([...wanted].filter((id) => !ids.includes(id)), []);
});

test('page: every text the page names is in both languages', () => {
  for (const lang of ['en', 'pt']) {
    const dict = JSON.parse(read(`locales/${lang}.json`));
    const has = (key) => typeof key.split('.').reduce((o, k) => o?.[k], dict) === 'string';
    const keys = [...html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(keys.filter((k) => !has(k)), [], lang);
  }
});
