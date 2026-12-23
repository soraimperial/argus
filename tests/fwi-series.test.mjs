import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fireHours, fireSources, fwiWindow, FWI_NAMES, withValues } from '../site/js/fwi-series.js';

const H = 3600000, D = 24 * H;
const T0 = Date.UTC(2026, 11, 1); // 1 December
const rows = Array.from({ length: 24 * 24 }, (_, i) => ({ time: T0 + i * H, ffmc: 80 + (i % 10), dmc: 10 + i / 24, dc: 100 + i / 12, isi: 2, bui: 15, fwi: i % 7 }));
const now = Date.UTC(2026, 11, 22, 10); // 22 December, 10 UTC

test('the window starts at midnight 14 days before today and runs to the last row', () => {
  const w = fwiWindow(rows, now);
  assert.equal(w.time[0], Date.UTC(2026, 11, 8));
  assert.equal(w.time[w.time.length - 1], rows[rows.length - 1].time);
  for (const n of FWI_NAMES) assert.equal(w[n].length, w.time.length);
  assert.equal(w.fwi[0], rows.find((r) => r.time === w.time[0]).fwi);
});

test('daysBack 0 starts at midnight of today', () => {
  assert.equal(fwiWindow(rows, now, 0).time[0], Date.UTC(2026, 11, 22));
});

test('a window under 2 hours is refused', () => {
  assert.throws(() => fwiWindow(rows, now + 30 * D), RangeError);
  assert.throws(() => fwiWindow([], now), RangeError);
});

test('bad rows and settings are refused', () => {
  assert.throws(() => fwiWindow(null, now), TypeError);
  assert.throws(() => fwiWindow(rows, NaN), RangeError);
  assert.throws(() => fwiWindow(rows, now, -1), RangeError);
  assert.throws(() => fwiWindow(rows, now, 1.5), RangeError);
  assert.throws(() => fwiWindow([...rows.slice(0, 5), null], now), TypeError);
  assert.throws(() => fwiWindow([{ ...rows[0], fwi: NaN }, rows[1]], now), TypeError);
  assert.throws(() => fwiWindow([{ ...rows[0], dc: -1 }, rows[1]], now), TypeError);
  assert.throws(() => fwiWindow([rows[0], rows[2]], now, 366), RangeError); // hour skipped
});

test('the Fire tab has its hours before any model has come, the same as with one', () => {
  const now = Date.UTC(2026, 11, 22, 9, 30), t = fireHours(now);
  assert.equal(t.length, 17 * 24);
  assert.equal(t[0], Date.UTC(2026, 11, 8));
  assert.equal(t.at(-1), Date.UTC(2026, 11, 24, 23));
});

test('what has come so far is shown; what is missing is left out, never invented', () => {
  const time = fireHours(Date.UTC(2026, 11, 22), 0, 0), flat = (x) => time.map(() => x);
  const all = (x) => Object.fromEntries(FWI_NAMES.map((n) => [n, flat(x)]));
  const base = { time, models: ['a', 'b', 'c'], ipmaId: 'ipma' };
  assert.deepEqual(fireSources({ ...base, windows: {} }), {});
  const s = fireSources({ ...base, windows: { a: { time: time.slice(1), ...Object.fromEntries(FWI_NAMES.map((n) => [n, flat(5).slice(1)])) } }, hdw: { b: flat(90), c: flat(null) }, ipma: all(2) });
  assert.deepEqual(Object.keys(s), ['a', 'b', 'ipma']);
  assert.deepEqual([s.a.fwi[0], s.a.fwi[1]], [null, 5]);
  assert.deepEqual(withValues(['a', 'b', 'c', 'ipma'], s, 'fwi'), ['a', 'ipma']);
  assert.deepEqual(withValues(['a', 'b', 'c', 'ipma'], s, 'hdw'), ['b']);
  assert.deepEqual(Object.keys(fireSources({ ...base, windows: {}, ipma: { ...all(2), dc: flat(null) } })), []);
});
