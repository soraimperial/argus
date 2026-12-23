import test from 'node:test';
import assert from 'node:assert/strict';
import { createView3d } from '../site/js/view3d.js';

// Just enough of a map: it writes down what it is asked, and events are sent by hand.
function fakeMap() {
  const on = {}, m = {
    log: [], loaded: false,
    on: (type, f) => { (on[type] ??= new Set()).add(f); },
    off: (type, f) => { on[type]?.delete(f); },
    once: (type, f) => { const g = (e) => { on[type].delete(g); f(e); }; m.on(type, g); },
    send: (type, e) => { for (const f of [...(on[type] ?? [])]) f(e); },
    listeners: () => Object.values(on).reduce((n, s) => n + s.size, 0),
    isSourceLoaded: () => m.loaded,
    triggerRepaint: () => m.log.push('repaint'),
    setTerrain: (t) => m.log.push(t ? `ground ${t.source}` : 'no ground'),
    easeTo: (o) => m.log.push(`tilt ${o.pitch}${o.freezeElevation ? ' held' : ''}`),
  };
  return m;
}
const tile = { sourceId: 'heights', tile: {} };

test('3D view: the map tilts only after the ground has come and been drawn once', () => {
  const m = fakeMap(), view = createView3d(m, { source: 'heights', pitch: 60 });
  assert.equal(view.toggle(), true);
  assert.deepEqual(m.log, ['ground heights']);
  m.send('sourcedata', tile); // some tiles still missing
  m.loaded = true;
  m.send('sourcedata', { sourceId: 'photos', tile: {} });
  m.send('sourcedata', { sourceId: 'heights' }); // news about the source, no tile
  assert.deepEqual(m.log, ['ground heights']);
  m.send('sourcedata', tile);
  assert.deepEqual(m.log, ['ground heights', 'repaint']);
  m.send('render');
  assert.deepEqual(m.log, ['ground heights', 'repaint', 'tilt 60 held']);
  assert.equal(m.listeners(), 0);
  assert.equal(view.toggle(), false);
  assert.deepEqual(m.log.slice(3), ['no ground', 'tilt 0']);
});

test('3D view: switched off while the ground is loading, it never tilts', () => {
  const m = fakeMap(), view = createView3d(m, { source: 'heights', pitch: 60 });
  view.toggle();
  m.loaded = true;
  m.send('sourcedata', tile);
  view.toggle(); // between the last tile and the drawing
  m.send('render');
  view.toggle();
  view.toggle();
  m.send('sourcedata', tile);
  m.send('render');
  assert.equal(view.isOn(), false);
  assert.ok(!m.log.includes('tilt 60 held'));
  assert.equal(m.listeners(), 0);
});

test('3D view: without height tiles the map tilts after a while', async () => {
  const m = fakeMap(), view = createView3d(m, { source: 'heights', pitch: 60, wait: 5 });
  view.toggle();
  await new Promise((resolve) => setTimeout(resolve, 40));
  m.send('render');
  assert.equal(m.log.at(-1), 'tilt 60 held');
  assert.equal(m.listeners(), 0);
});
