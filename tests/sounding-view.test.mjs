import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSounding, nearestHour, reading } from '../site/js/sounding-view.js';
import { analyse } from '../site/js/sounding.js';

class Node {
  constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.on = {}; this.textContent = ''; }
  append(...x) { this.kids.push(...x); }
  replaceChildren(...x) { this.kids = x; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { this.on[k] = f; }
  getBoundingClientRect() { return { top: 0, height: 440 }; }
  all() { return [this, ...this.kids.flatMap((k) => k.all())]; }
  text() { return this.all().map((n) => n.textContent).join(' | '); }
}
const HOUR = 3600000, NOW = Math.round(Date.now() / HOUR) * HOUR;
const rows = [[1000, 30, 22], [850, 18, 12], [700, 7, -2], [500, -10, -22], [300, -38, -52], [200, -57, -70], [100, -75, -90]];
const profile = rows.map(([p, t, td], i) => ({ p, t, td, z: 100 + i * 1500, speed: i === 2 ? null : 20 + i * 10, dir: 200 }));
const data = { time: [NOW - HOUR, NOW, NOW + HOUR], model: 'dwd_icon_seamless', profiles: [null, profile, profile] };
const dict = (l) => JSON.parse(readFileSync(new URL(`../site/locales/${l}.json`, import.meta.url), 'utf8'));

for (const lang of ['en', 'pt']) {
  test(`the tab is drawn with every text and number (${lang})`, () => {
    globalThis.document = { createElement: (x) => new Node(x), createElementNS: (_, x) => new Node(x) };
    const d = dict(lang), dom = { charts: new Node('div'), readout: new Node('div'), caption: new Node('p') };
    const t = (key, v = {}) => { const s = key.split('.').reduce((o, k) => o?.[k], d); assert.equal(typeof s, 'string', key); return s.replace(/\{(\w+)\}/g, (_, k) => { assert.ok(k in v, `${key} ${k}`); return v[k]; }); };
    let kind = 'tephigram';
    const view = createSounding({ dom, t, lang: () => lang, kind: () => kind, setKind: (k) => { kind = k; } });
    view.render(data);
    const slider = () => dom.charts.all().find((n) => n.tag === 'input'), press = (text) => dom.charts.all().find((n) => n.tag === 'button' && n.textContent === text).on.click();
    assert.equal(slider().value, '1');
    assert.doesNotMatch(dom.readout.text() + dom.charts.text(), /NaN|undefined|null|\{/);
    press('›');
    assert.equal(slider().value, '2');
    press('Skew-T'); // the hour stays
    assert.deepEqual([kind, slider().value], ['skewt', '2']);
    press('‹'); press('‹'); press('‹');
    assert.equal(slider().value, '0');
    assert.match(dom.readout.text(), new RegExp(d.snd.no_hour));
    press('›');
    const svg = dom.charts.all().find((n) => n.tag === 'svg'), before = dom.readout.text();
    svg.on.pointermove({ clientY: 100 });
    assert.notEqual(dom.readout.text(), before);
  });
}

test('the reading follows the numbers', () => {
  const keys = (p) => reading(analyse(p), p[0].z).map(([k]) => k);
  assert.ok(keys(profile).includes('say_free'));
  const night = profile.map((n, i) => (i ? n : { ...n, t: 8, td: 6 }));
  const said = keys(night);
  assert.ok(said.includes('say_no_mixing') && said.includes('say_inversion_ground') && !said.includes('say_no_inversion'));
});

test('the hour nearest to now that has a sounding', () => {
  assert.equal(nearestHour(data, NOW - 2 * HOUR), 1);
  assert.equal(nearestHour(data, NOW + 9 * HOUR), 2);
});
