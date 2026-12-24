import test from 'node:test';
import assert from 'node:assert/strict';
import { createMenus } from '../site/js/menus.js';

const node = () => {
  const on = {};
  return { hidden: true, attrs: {}, focused: 0, setAttribute(k, v) { this.attrs[k] = v; }, focus() { this.focused += 1; },
    addEventListener(type, f) { on[type] = f; }, fire(type, e) { on[type](e); } };
};

test('menus: one open at a time; its own button, Escape and close() shut it', () => {
  const doc = node(), pairs = [0, 1, 2].map(() => ({ button: node(), menu: node() }));
  const { close } = createMenus(pairs, doc);
  const open = () => pairs.map((p) => !p.menu.hidden);
  const told = () => pairs.map((p) => p.button.attrs['aria-expanded'] === 'true');
  assert.equal(close(), false);
  pairs[0].button.fire('click');
  assert.deepEqual(open(), [true, false, false]);
  pairs[1].button.fire('click');
  assert.deepEqual(open(), [false, true, false]);
  assert.deepEqual(told(), open());
  pairs[1].button.fire('click');
  assert.deepEqual(open(), [false, false, false]);
  pairs[2].button.fire('click');
  doc.fire('keydown', { key: 'a' });
  assert.deepEqual(open(), [false, false, true]);
  doc.fire('keydown', { key: 'Escape' });
  assert.deepEqual(open(), [false, false, false]);
  assert.equal(pairs[2].button.focused, 1);
  doc.fire('keydown', { key: 'Escape' });
  assert.equal(pairs.reduce((n, p) => n + p.button.focused, 0), 1, 'nothing open: Escape does nothing');
  pairs[0].button.fire('click');
  pairs[0].menu.hidden = true; // closed by a choice made in it
  pairs[0].button.fire('click');
  assert.deepEqual(open(), [true, false, false]);
  assert.equal(close(), true);
  assert.deepEqual(told(), [false, false, false]);
});
