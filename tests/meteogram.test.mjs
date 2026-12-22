import { test } from 'node:test';
import assert from 'node:assert/strict';
import { niceTicks, chartShape, drawChart, drawLegend, hourAt, xOfHour, readAt, setCursor } from '../site/js/meteogram.js';

const H = 3600000;
const T0 = Date.UTC(2026, 11, 22, 0);
const time = Array.from({ length: 49 }, (_, i) => T0 + i * H);
const members = Array.from({ length: 5 }, (_, m) => time.map((_, i) => 10 + m + i * 0.1));
const dew = members.map((m) => m.map((v) => v - 6));
const rain = Array.from({ length: 5 }, (_, m) => time.map((_, i) => (i % 6 === 0 ? m * 0.5 : 0)));

test('niceTicks gives round steps covering the range', () => {
  assert.deepEqual(niceTicks(0, 10, 5), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(niceTicks(-3, 3, 6), [-3, -2, -1, 0, 1, 2, 3]);
  assert.deepEqual(niceTicks(0.1, 0.5, 4), [0.1, 0.2, 0.3, 0.4, 0.5]);
  assert.ok(niceTicks(5, 5).length >= 2);
  assert.throws(() => niceTicks(2, 1), RangeError);
  assert.throws(() => niceTicks(NaN, 1), RangeError);
});

test('a line group has one line per member, two bands, a median; day ticks and now', () => {
  const s = chartShape(time, [{ members }], { now: T0 + 5 * H });
  const g = s.groups[0];
  assert.equal(g.members.length, 5);
  assert.equal(g.bands.length, 2);
  assert.match(g.median, /^M[\d.]+,[\d.]+L/);
  assert.deepEqual(s.xTicks.map((t) => t.label), ['22/12', '23/12', '24/12']);
  assert.ok(s.nowX > s.plot.x0 && s.nowX < s.plot.x1);
  assert.ok(s.yTicks.length >= 3);
});

test('two groups share one axis; the colder one sits lower', () => {
  const s = chartShape(time, [{ members }, { members: dew }]);
  assert.equal(s.groups.length, 2);
  const first = (d) => Number(d.match(/^M[\d.]+,([\d.]+)/)[1]);
  assert.ok(first(s.groups[1].median) > first(s.groups[0].median));
});

test('points stay inside the plot area and higher values sit higher', () => {
  const s = chartShape(time, [{ members }]);
  const ys = [...s.groups[0].members.join('').matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]));
  assert.ok(ys.every((y) => y >= s.plot.y0 && y <= s.plot.y1));
  const first = (d) => Number(d.match(/^M[\d.]+,([\d.]+)/)[1]);
  assert.ok(first(s.groups[0].members[4]) < first(s.groups[0].members[0]));
});

test('a bar group draws bars from the bottom, starts the axis at zero, skips empty hours', () => {
  const s = chartShape(time, [{ members: rain, bars: true }]);
  assert.equal(s.range[0], 0);
  const bars = s.groups[0].bars;
  assert.ok(bars.length > 0 && bars.length < 2 * time.length);
  for (const b of bars) {
    assert.ok(b.y >= s.plot.y0 && Math.abs(b.y + b.h - s.plot.y1) < 0.2);
    assert.ok(b.h > 0);
  }
  assert.ok(bars.some((b) => b.cls === 'p90') && bars.some((b) => b.cls === 'p50'));
});

test('all-dry rain still draws an axis and no bars', () => {
  const dry = [time.map(() => 0), time.map(() => 0)];
  const s = chartShape(time, [{ members: dry, bars: true }]);
  assert.equal(s.groups[0].bars.length, 0);
  assert.ok(s.yTicks.length >= 2);
});

test('zero axis starts at zero; "now" outside the forecast is dropped', () => {
  const s = chartShape(time, [{ members: rain }], { zero: true, now: T0 - H });
  assert.equal(s.range[0], 0);
  assert.equal(s.nowX, null);
});

test('flat data does not divide by zero', () => {
  const flat = [time.map(() => 5), time.map(() => 5)];
  const s = chartShape(time, [{ members: flat }]);
  assert.ok(!s.groups[0].median.includes('NaN') && !s.groups[0].median.includes('Infinity'));
});

test('bad input is refused', () => {
  assert.throws(() => chartShape([T0], [{ members }]), RangeError);
  assert.throws(() => chartShape(time, []), RangeError);
  assert.throws(() => chartShape(time, null), RangeError);
  assert.throws(() => chartShape(time, [{ members: [members[0]] }]), RangeError);
  assert.throws(() => chartShape(time, [{ members: [members[0], [1, 2]] }]), RangeError);
  assert.throws(() => chartShape(null, [{ members }]), RangeError);
});

// A tiny stand-in for the browser document: records elements, attributes and text.
function fakeDoc() {
  const make = (name) => ({ name, attrs: {}, kids: [], className: '', textContent: '',
    setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.kids.push(...c); } });
  return { createElementNS: (ns, name) => { assert.equal(ns, 'http://www.w3.org/2000/svg'); return make(name); }, createElement: make };
}

test('drawChart builds svg nodes with the title as text, never markup', () => {
  const svg = drawChart(fakeDoc(), chartShape(time, [{ members }, { members: dew }], { now: T0 + H }), 'Temperature <b>x</b>');
  assert.equal(svg.name, 'svg');
  assert.equal(svg.attrs['aria-label'], 'Temperature <b>x</b>');
  assert.ok(!svg.kids.some((k) => k.name === 'title'));
  const paths = svg.kids.filter((k) => k.name === 'path');
  assert.equal(paths.filter((p) => p.attrs.class === 'member g0').length, 5);
  assert.equal(paths.filter((p) => p.attrs.class === 'median g1').length, 1);
  assert.ok(svg.kids.some((k) => k.attrs.class === 'now'));
});

test('drawChart draws bars as rect nodes', () => {
  const svg = drawChart(fakeDoc(), chartShape(time, [{ members: rain, bars: true }]), 'Rain');
  assert.ok(svg.kids.some((k) => k.name === 'rect' && k.attrs.class.startsWith('bar p50')));
});

test('hourAt finds the nearest hour and clamps outside the plot', () => {
  const s = chartShape(time, [{ members }]);
  assert.equal(hourAt(s, s.plot.x0 - 50), 0);
  assert.equal(hourAt(s, s.plot.x1 + 50), time.length - 1);
  const mid = (s.plot.x0 + s.plot.x1) / 2;
  assert.equal(hourAt(s, mid), 24);
  for (const i of [0, 7, 30, 48]) assert.equal(hourAt(s, xOfHour(s, i)), i);
});

test('xOfHour refuses hours outside the forecast', () => {
  const s = chartShape(time, [{ members }]);
  assert.throws(() => xOfHour(s, -1), RangeError);
  assert.throws(() => xOfHour(s, 49), RangeError);
  assert.throws(() => xOfHour(s, 1.5), RangeError);
});

test('readAt gives the spread of every group at that hour', () => {
  const s = chartShape(time, [{ members }, { members: dew }]);
  const r = readAt(s, 10);
  assert.equal(r.length, 2);
  assert.ok(r[0].min <= r[0].p10 && r[0].p10 <= r[0].p50 && r[0].p50 <= r[0].p90 && r[0].p90 <= r[0].max);
  assert.ok(Math.abs(r[0].p50 - r[1].p50 - 6) < 1e-9);
  assert.throws(() => readAt(s, 99), RangeError);
});

test('the cursor line moves and hides', () => {
  const s = chartShape(time, [{ members }]);
  const svg = drawChart(fakeDoc(), s, 'T');
  svg.querySelector = (sel) => svg.kids.find((k) => k.attrs.class === sel.slice(1));
  setCursor(svg, s, 12);
  const line = svg.querySelector('.cursor');
  assert.equal(line.attrs.visibility, 'visible');
  assert.equal(Number(line.attrs.x1), xOfHour(s, 12));
  setCursor(svg, s, null);
  assert.equal(line.attrs.visibility, 'hidden');
});

test('a single-line group draws one plain line and can be read at an hour', () => {
  const v = time.map((_, i) => i / 2);
  const s = chartShape(time, [{ values: v }, { values: v.map((x) => x + 5), colour: 1 }]);
  assert.match(s.groups[0].line, /^M[\d.]+,[\d.]+L/);
  assert.equal(s.groups[0].members, undefined);
  assert.equal(readAt(s, 10)[0].p50, 5);
  assert.equal(readAt(s, 10)[1].p50, 10);
  const svg = drawChart(fakeDoc(), s, 'FWI');
  assert.equal(svg.kids.filter((k) => k.attrs.class === 'median g0').length, 1);
  assert.equal(svg.kids.filter((k) => k.attrs.class === 'median g1').length, 1);
  assert.equal(svg.kids.filter((k) => String(k.attrs.class).startsWith('member')).length, 0);
});

test('a dashed single-line group is drawn with the dashed class', () => {
  const v = time.map((_, i) => i / 2);
  const s = chartShape(time, [{ values: v }, { values: v, dashed: true, colour: 0 }]);
  const svg = drawChart(fakeDoc(), s, 'FWI');
  assert.equal(svg.kids.filter((k) => k.attrs.class === 'median g0 dashed').length, 1);
  assert.equal(svg.kids.filter((k) => k.attrs.class === 'median g0').length, 1);
});

test('a single-line group needs one finite number per hour', () => {
  assert.throws(() => chartShape(time, [{ values: [1, 2] }]), RangeError);
  assert.throws(() => chartShape(time, [{ values: time.map(() => NaN) }]), RangeError);
  assert.throws(() => chartShape(time, [{ values: 'x' }]), RangeError);
});

test('a null hour is a gap: the line stops and starts again, the axis ignores it, the readout is null', () => {
  const v = time.map((_, i) => (i === 0 || (i >= 10 && i < 12) || i > 30 ? null : 10 + i));
  const s = chartShape(time, [{ values: v }, { values: time.map((_, i) => i / 2) }]);
  assert.equal((s.groups[0].line.match(/M/g) || []).length, 2, 'two pieces');
  assert.doesNotMatch(s.groups[0].line, /NaN|null/);
  assert.equal(readAt(s, 0)[0].p50, null);
  assert.equal(readAt(s, 5)[0].p50, 15);
  assert.ok(s.range[1] < 45, 'the scale follows the numbers, not the gaps');
  const onlyEnd = chartShape(time, [{ values: time.map((_, i) => (i === 48 ? 3 : null)) }]);
  assert.equal(onlyEnd.groups[0].line.startsWith('M'), true);
  assert.throws(() => chartShape(time, [{ values: time.map(() => null) }]), RangeError, 'all gaps');
  assert.throws(() => chartShape(time, [{ values: time.map((_, i) => (i === 3 ? undefined : 1)) }]), RangeError);
  assert.throws(() => chartShape(time, [{ values: time.map((_, i) => (i === 3 ? 'x' : 1)) }]), RangeError);
});

test('a right-axis group has its own scale and ticks, and the plot keeps the same width so the hours line up', () => {
  const small = time.map((_, i) => 10 + i / 10);
  const big = time.map((_, i) => 200 + i * 2);
  const now = time[10];
  const one = chartShape(time, [{ values: small }], { now });
  const two = chartShape(time, [{ values: small }, { values: big, axis: 'right' }], { now });
  assert.equal(one.yTicksRight.length, 0);
  assert.ok(two.yTicksRight.length >= 3);
  assert.equal(two.plot.x1, one.plot.x1);
  assert.equal(two.plot.x0, one.plot.x0);
  assert.ok(Number.isFinite(one.nowX));
  assert.equal(two.nowX, one.nowX); // the same hour is at the same place in both charts
  const y = (d) => [...d.matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]));
  assert.ok(y(two.groups[1].line).every((v) => v >= two.plot.y0 && v <= two.plot.y1));
  // both lines start low and rise, so each uses most of the height
  assert.ok(Math.max(...y(two.groups[1].line)) - Math.min(...y(two.groups[1].line)) > 50);
  const svg = drawChart(fakeDoc(), two, 'Air');
  // the right-axis numbers are inside the plot, against its right edge, and right-aligned
  const right = svg.kids.filter((k) => k.name === 'text' && /\bright\b/.test(k.attrs.class));
  assert.equal(right.length, two.yTicksRight.length);
  assert.ok(right.every((k) => Number(k.attrs.x) < two.plot.x1 && Number(k.attrs.x) > two.plot.x0 && k.attrs['text-anchor'] === 'end'));
});

test('a chart with only right-axis groups is refused', () => {
  assert.throws(() => chartShape(time, [{ values: time.map(() => 1), axis: 'right' }]), RangeError);
});

test('legend is made of text nodes with a colour class per group', () => {
  const row = drawLegend(fakeDoc(), [{ group: 0, label: 'Temp <i>' }, { group: 1, label: 'Dew' }]);
  assert.equal(row.kids.length, 2);
  assert.equal(row.kids[0].kids[0].className, 'swatch g0');
  assert.equal(row.kids[0].kids[1].textContent, 'Temp <i>');
  assert.equal(row.kids[0].attrs.role, undefined);
});

test('a legend item with onToggle is a button that shows if it is off and calls back on click and Enter', () => {
  const doc = fakeDoc();
  const base = doc.createElement;
  doc.createElement = (n) => { const e = base(n); e.on = {}; e.addEventListener = (t, f) => { e.on[t] = f; }; return e; };
  let n = 0;
  const row = drawLegend(doc, [{ group: 0, label: 'A', onToggle: () => n++ }, { group: 1, label: 'B', off: true, onToggle: () => n++ }, { group: 2, label: 'C' }]);
  const [a, b, c] = row.kids;
  assert.equal(a.attrs.role, 'button');
  assert.equal(a.attrs['aria-pressed'], 'true');
  assert.equal(b.attrs['aria-pressed'], 'false');
  assert.match(b.className, /\boff\b/);
  assert.equal(c.attrs.role, undefined);
  a.on.click();
  a.on.keydown({ key: 'Enter', preventDefault() {} });
  a.on.keydown({ key: 'x', preventDefault() { throw new Error('other keys do nothing'); } });
  assert.equal(n, 2);
});
