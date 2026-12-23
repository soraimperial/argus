import { test } from 'node:test';
import assert from 'node:assert/strict';
import { background, barb, cleanKind, drawSounding, KINDS, projection } from '../site/js/sounding-chart.js';
import { ascend, fromTheta } from '../site/js/sounding.js';

const angle = ([x1, y1], [x2, y2]) => (Math.atan2(y1 - y2, x2 - x1) * 180) / Math.PI;

test('tephigram: isotherms and dry adiabats are straight and at right angles, isobars level at 0 °C', () => {
  const xy = projection('tephigram');
  for (const t of [-40, 0, 30]) for (const p of [900, 500, 200]) assert.ok(Math.abs(angle(xy(t, 1000), xy(t, p)) - 45) < 1e-6);
  for (const p of [900, 500, 200]) assert.ok(Math.abs(angle(xy(fromTheta(300, 1000), 1000), xy(fromTheta(300, p), p)) - 135) < 1e-6);
  assert.ok(Math.abs(angle(xy(-0.1, 700), xy(0.1, 700))) < 0.1);
});

test('skew-T: isobars level and spaced by ln p, isotherms at 45 degrees', () => {
  const xy = projection('skewt');
  assert.equal(xy(-40, 500)[1], xy(30, 500)[1]);
  assert.ok(Math.abs((xy(0, 1000)[1] - xy(0, 500)[1]) - (xy(0, 400)[1] - xy(0, 200)[1])) < 1e-9);
  assert.ok(Math.abs(angle(xy(10, 1000), xy(10, 300)) - 45) < 1e-6);
});

test('an ordinary sounding stays inside both diagrams', () => {
  for (const k of KINDS) for (const [t, p] of [[45, 1000], [-15, 1000], [10, 850], [-15, 500], [-45, 300], [-60, 200], [-65, 100]]) {
    const [x, y] = projection(k)(t, p);
    assert.ok(x > 32 && x < 334 && y > 0 && y < 417, `${k} ${t} ${p}: ${x} ${y}`);
  }
});

test('wind barbs: rounded to 5 knots, feathers on the other side in the south', () => {
  const kt = (v) => v * 1.852;
  assert.equal(barb(kt(2)), '');
  assert.equal(barb(kt(65)).match(/M/g).length, 4); // staff, triangle, long, short
  assert.equal(barb(kt(50)).match(/Z/g).length, 1);
  assert.match(barb(kt(10)), /L8 /);
  assert.match(barb(kt(10), true), /L-8 /);
});

test('a diagram is drawn without a single bad number, and the pointer finds the nearest level', () => {
  const doc = { createElementNS: (_, name) => ({ name, attrs: {}, kids: [], setAttribute(k, v) { assert.ok(!/NaN|undefined|Infinity/.test(v), `${name} ${k}=${v}`); this.attrs[k] = v; }, append(...x) { this.kids.push(...x); } }) };
  const p = [[1000, 25, 10], [850, 14, 5], [700, 4, -10], [500, -14, -30], [300, -44, -60], [200, -58, -75], [100, -65, -85]].map(([q, t, td], i) => ({ p: q, t, td, z: i * 2000, speed: i ? 30 * i : null, dir: 270 }));
  for (const kind of KINDS) {
    const c = drawSounding(doc, p, ascend(p), { kind, title: 'x' });
    for (let i = 0; i < p.length; i++) { c.mark(i); assert.equal(c.nearest(projection(kind)(p[i].t, p[i].p)[1]), i); }
    assert.equal(background(kind).labels.filter((l) => l.anchor === 'end').length, 9);
  }
  // A barb from any side fits between the frame (334) and the edge (380).
  for (const dir of [0, 45, 80, 90, 180, 270]) {
    const { svg } = drawSounding(doc, p.map((n) => ({ ...n, speed: 200, dir })), ascend(p), { kind: 'skewt', title: 'x' });
    for (const b of svg.kids.filter((k) => k.attrs.class === 'barb')) {
      const [x, , turn, scale] = b.attrs.transform.match(/-?[\d.]+/g).map(Number), a = (turn * Math.PI) / 180;
      for (const [, u, v] of b.attrs.d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) { const at = x + scale * (u * Math.cos(a) - v * Math.sin(a)); assert.ok(at > 334 && at < 380, `${dir}: ${at}`); }
    }
  }
  assert.equal(cleanKind('x'), 'tephigram');
});
