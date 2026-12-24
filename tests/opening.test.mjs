// The opening screen on a stand-in for the page: real steps, skipping, failures, language, less motion.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { ROWS, STEPS, createOpening } from '../site/js/opening.js';
import { makeT } from '../site/js/i18n.js';

const read = (path) => readFileSync(new URL(`../site/${path}`, import.meta.url), 'utf8');
const dict = (l) => JSON.parse(read(`locales/${l}.json`));
const texts = { en: makeT(dict('en')), pt: makeT(dict('pt')) };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

class Node {
  constructor() { this.children = []; this.on = {}; this.hidden = false; this.textContent = ''; }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.children = c; }
  addEventListener(k, f) { this.on[k] = f; }
  focus() { this.focused = true; }
  showModal() { this.open = true; }
  close() { if (!this.open) return; this.open = false; this.on.close(); }
  get words() { return [this.textContent, ...this.children.map((c) => c.words)].filter(Boolean).join(' '); }
}
function screen(more = {}) {
  const dom = Object.fromEntries(['dialog', 'boot', 'list', 'bar', 'percent', 'skip', 'welcome', 'rows', 'warning', 'note', 'go', 'lang'].map((k) => [k, new Node()]));
  const s = { dom, lang: 'en', closed: 0 };
  s.view = createOpening({
    dom, t: () => texts[s.lang], place: () => 'Portugal (mainland)', beat: 1, limit: 2000, doc: { createElement: () => new Node() },
    onLang: () => { s.lang = s.lang === 'en' ? 'pt' : 'en'; s.view.render(); }, onClose: () => { s.closed += 1; }, ...more,
  });
  s.all = () => { for (const id of STEPS.slice(0, -1)) s.view.done(id, { n: 18 }); };
  return s;
}

test('the bar follows what has really loaded, then the account, then the page', async () => {
  const { dom, view, ...s } = screen();
  view.open();
  assert.ok(dom.dialog.open && !dom.boot.hidden && dom.welcome.hidden);
  view.done('languages');
  view.done('region');
  await wait(40);
  assert.equal(dom.list.words, 'Languages EN, PT Region Portugal (mainland)');
  assert.equal(dom.percent.textContent, '33 %', 'waits for what has not come');
  view.done('fuels', { n: 18 });
  view.done('land', {}, false);
  await wait(40);
  assert.match(dom.list.words, /Fuel models 18 read Land, terrain Not read$/);
  view.done('map');
  await wait(60);
  assert.ok(dom.boot.hidden && !dom.welcome.hidden && dom.go.focused);
  assert.match(dom.rows.words, /Visitor Unidentified\. No login required\. Status Watching$/);
  assert.match(dom.note.textContent, /112/);
  dom.go.on.click();
  assert.equal(dom.dialog.open, false);
  assert.equal(s.closed, 0);
});

test('a line that comes early waits for its turn', async () => {
  const { dom, view } = screen();
  view.open();
  view.done('map');
  await wait(20);
  assert.equal(dom.list.words, '');
  view.abandon();
});

test('a click or Escape skips, but not before there is something to show; closing counts as seen', () => {
  const s = screen(), { dom, view } = s, escape = { preventDefault() { this.stopped = true; } };
  view.open();
  dom.dialog.on.click();
  assert.ok(dom.welcome.hidden);
  view.done('languages');
  view.done('region');
  dom.dialog.on.cancel(escape);
  assert.ok(escape.stopped && !dom.welcome.hidden);
  dom.dialog.on.click();
  assert.ok(dom.dialog.open, 'a click on the account does not close it');
  dom.go.on.click();
  assert.equal(s.closed, 1);
});

test('what never loads is not waited for; a page that cannot start is left in view and not counted as seen', async () => {
  const slow = screen({ limit: 20 });
  slow.view.open();
  await wait(60);
  assert.ok(!slow.dom.welcome.hidden);
  const broken = screen();
  broken.view.open();
  broken.view.abandon();
  assert.deepEqual([broken.dom.dialog.open, broken.closed], [false, 0]);
  await wait(10);
  broken.view.done('map');
  assert.ok(broken.dom.welcome.hidden);
});

test('less motion: straight to the account; opened again it runs again; the language changes in place', async () => {
  const s = screen({ still: () => true });
  s.view.open();
  s.all();
  assert.ok(!s.dom.welcome.hidden);
  s.dom.lang.on.click();
  assert.match(s.dom.rows.words, /Observação de incêndios rurais/);
  assert.equal(s.dom.go.textContent, 'Continuar');
  const again = screen();
  again.all();
  assert.equal(again.dom.dialog.open, undefined, 'a later visit: nothing opens');
  again.view.open();
  await wait(150);
  assert.ok(!again.dom.welcome.hidden);
  again.dom.go.on.click();
  again.view.open();
  assert.ok(!again.dom.boot.hidden && again.dom.welcome.hidden);
  again.view.abandon();
});

test('every line has its text in both languages', () => {
  for (const t of Object.values(texts)) {
    const keys = [...STEPS.flatMap((id) => [`step.${id}`, `done.${id}`]), ...ROWS.filter(Boolean).flatMap((id) => [`row.${id}`, `is.${id}`]), 'failed', 'skip', 'go', 'lang', 'again'];
    for (const k of keys) assert.notEqual(t(`opening.${k}`), `opening.${k}`);
  }
});

test('the mark of a first visit: only where nothing is kept, and never an error', () => {
  const run = (localStorage) => { const document = { documentElement: { dataset: {} } }; vm.runInNewContext(read('js/first-visit.js'), { localStorage, document }); return document.documentElement.dataset.opening; };
  assert.equal(run({ getItem: () => null }), 'first');
  assert.equal(run({ getItem: () => 'true' }), undefined);
  assert.equal(run({ getItem() { throw new Error('blocked'); } }), undefined);
  const html = read('index.html');
  assert.ok(html.indexOf('js/first-visit.js') < html.indexOf('</head>'), 'before the page is drawn');
  for (const id of ['boot', 'list', 'bar', 'percent', 'skip', 'welcome', 'rows', 'warning', 'note', 'go', 'lang']) assert.ok(html.includes(`id="opening-${id}"`), id);
});
