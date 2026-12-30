// The start of the Ignis panel: the functions of app.js that fill the lists, run in the page's own order on stand-in elements.
// app.js itself needs a browser, so its functions are taken from the file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadChoices, ownDead, OWN_DEAD, ownWind, OWN_WIND, nearestPoint } from '../site/js/simulation.js';
import { LIVE_BASE, OWN_LIVE, ownLive } from '../site/js/live-moisture.js';
import { compass, makeT } from '../site/js/i18n.js';

const text = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const read = (p) => JSON.parse(text(p));
const app = text('site/js/app.js');
const names = ['nameWindPoints', 'renderChoiceNotes', 'setOwnDead', 'setOwnLive', 'setOwnWind', 'fillWind', 'fillChoices'];
const source = [...names.map((n) => app.match(new RegExp(`^function ${n}\\(.*?^}`, 'ms'))[0]),
  ...['typedLive', 'typeLive', 'typedDead', 'typeDead', 'typedWind'].map((n) => app.match(new RegExp(`^const ${n} = .*$`, 'm'))[0])].join('\n');
// The two calls as the page makes them when it starts, in the same order.
const start = [...app.matchAll(/^ {4}(fillWind|fillChoices)\(\);$/gm)].map((m) => m[0].trim());

// A list keeps a value only if it has that option, as in a browser.
function element() {
  let value = '';
  const kids = [];
  return { options: kids, children: kids, hidden: false, title: '', setAttribute() {}, addEventListener() {}, append: (k) => { if (!kids.length) value = k.value; kids.push(k); },
    get value() { return value; }, set value(v) { if (!kids.length || kids.some((k) => k.value === v)) value = v; } };
}
function panel(saved = {}, weather = null, mode = 'argus') {
  const found = new Map(), $ = (id) => found.get(id) ?? found.set(id, element()).get(id);
  const state = { weather, t: makeT(read('site/locales/pt.json'), read('site/locales/en.json')),
    choices: loadChoices([{ group: 'portugal', file: read('regions/portugal/fuels.json'), variant: 'simulation-files' }], read('tables/scott-burgan-2005-moisture-scenarios.json')) };
  const tools = { $, state, compass, ownDead, OWN_DEAD, ownWind, OWN_WIND, nearestPoint, currentMode: () => mode, LIVE_BASE, OWN_LIVE, ownLive, currentHourIndex: () => 0,
    store: { load: (key, other) => saved[key] ?? other }, el: (_, words) => ({ ...element(), value: '', textContent: words ?? '' }) };
  const made = new Function(...Object.keys(tools), `${source}\n${start.join('\n')}\nreturn { ${names.join(', ')}, typedWind };`)(...Object.values(tools)); // eslint-disable-line no-new-func
  return { $, ...made };
}

test('the panel starts: both lists filled, compass points named, no saved values', () => {
  assert.deepEqual([...start].sort(), ['fillChoices();', 'fillWind();']);
  const { $, typedWind } = panel();
  assert.deepEqual([$('live-herb').value, $('live-woody').value], ['60', '90']);
  assert.equal($('wind-from').options.length, 16);
  assert.deepEqual([$('wind-from').options[0].textContent, $('wind-from').options[8].textContent], ['N', 'S']);
  assert.deepEqual(typedWind(), { speed: '', from: '0' });
});

test('own wind: empty boxes take the forecast of the hour, saved values come back, bad saved values do not', () => {
  const first = panel({}, { time: [0], speed: [22.6], wdir: [265] });
  first.setOwnWind(true);
  assert.deepEqual(first.typedWind(), { speed: '23', from: '270' });
  assert.deepEqual([first.$('wind-auto').hidden, first.$('wind-own').hidden], [true, false]);
  first.setOwnWind(false);
  assert.deepEqual([first.$('wind-auto').hidden, first.$('wind-own').hidden], [false, true]);
  assert.deepEqual(panel({ 'sim.own_wind': { speed: 40, from: 337.5 } }).typedWind(), { speed: '40', from: '337.5' });
  assert.deepEqual(panel({ 'sim.own_wind': { speed: 999, from: 0 } }).typedWind(), { speed: '', from: '0' });
});

test('own live moisture: the same row, boxes and standard values as the dead fuel; saved values come back, bad ones do not', () => {
  const p = panel({ 'sim.own_live': { herb: 80, woody: 70.5 } });
  assert.deepEqual([p.$('live-herb').value, p.$('live-woody').value], ['80', '70.5']);
  p.setOwnLive(true);
  assert.deepEqual([p.$('live-auto').hidden, p.$('live-own').hidden], [true, false]);
  p.setOwnLive(false);
  assert.deepEqual([p.$('live-auto').hidden, p.$('live-own').hidden], [false, true]);
  assert.deepEqual(p.$('live-presets').children.map((b) => b.value), ['L1', 'L2', 'L3', 'L4']);
  assert.match(p.$('live-presets').children[2].title, /90%.*120%/);
  assert.equal(panel({ 'sim.own_live': { herb: 80, woody: 5 } }).$('live-woody').value, '90');
});

test('the source of live moisture says that Reference mode takes standard values', () => {
  assert.equal(panel().$('live-source').textContent, 'da previsão');
  assert.match(panel({}, null, 'reference').$('live-source').textContent, /60\/90%/);
});
