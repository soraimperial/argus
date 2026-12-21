// Fire danger classes by FWI: the data file, its check, the class of a value, and the peak hour of a run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkFwiClasses } from '../site/js/validate.js';
import { fwiClassIndex, peakFwi } from '../site/js/fwi-class.js';

const file = JSON.parse(readFileSync(new URL('../regions/portugal/fwi-classes.json', import.meta.url), 'utf8'));
const H = 3600000;

test('the Portuguese class file is valid and holds the seven classes with their limits', () => {
  assert.deepEqual(checkFwiClasses(file), []);
  assert.deepEqual(file.classes.map((c) => c.min), [0, 8.2, 17.2, 24.6, 38.3, 50.1, 64]);
});

test('the class check refuses bad files, whole', () => {
  const cls = file.classes[0];
  const bad = (x, what) => assert.ok(checkFwiClasses(x).some((p) => what.test(p)), String(what));
  bad({ ...file, extra: 1 }, /unknown field/);
  bad({ ...file, version: 2 }, /format must be/);
  bad({ ...file, basis: '' }, /basis must be text/);
  bad({ ...file, classes: [cls] }, /2 to 20/);
  bad({ ...file, classes: 'x' }, /2 to 20/);
  bad({ ...file, classes: [{ ...cls, min: 1 }, file.classes[1]] }, /must start at 0/);
  bad({ ...file, classes: [cls, { ...file.classes[1], min: 0 }] }, /higher than the class before/);
  bad({ ...file, classes: [cls, { ...file.classes[1], min: NaN }] }, /min must be a number/);
  bad({ ...file, classes: [cls, { ...file.classes[1], min: '9' }] }, /min must be a number/);
  bad({ ...file, classes: [cls, { ...file.classes[1], name: { en: 'x' } }] }, /name must be text/);
  bad({ ...file, classes: [cls, { ...file.classes[1], behaviour: undefined }] }, /behaviour must be text/);
  bad({ ...file, classes: [cls, { ...file.classes[1], more: 1 }] }, /unknown field/);
  bad({ ...file, classes: [cls, null] }, /not an object/);
  for (const x of [null, [], 'x', 3]) assert.ok(checkFwiClasses(x).length);
});

test('a value takes the class whose limit it reaches; a value on a limit belongs to the higher class', () => {
  const at = (v) => fwiClassIndex(file.classes, v);
  assert.deepEqual([0, 8.1, 8.2, 17.1, 17.2, 24.5, 24.6, 38.2, 38.3, 50, 50.1, 63.9, 64, 500].map(at), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
});

test('class lookup refuses what is not a usable value', () => {
  for (const v of [-0.1, NaN, Infinity, '5', null, undefined]) assert.throws(() => fwiClassIndex(file.classes, v), RangeError, String(v));
  for (const c of [[], null, undefined]) assert.throws(() => fwiClassIndex(c, 5), RangeError);
});

// Two days of hourly rows from midnight UTC; the value is the hour of the day, except where a test changes it.
const t0 = Date.UTC(2026, 7, 1);
const rows = Array.from({ length: 48 }, (_, i) => ({ time: t0 + i * H, fwi: i % 24 }));

test('peak: the highest hour inside the run, and the 12 UTC value of that day', () => {
  const r = peakFwi(rows, t0 + 6 * H, 10); // 06:00 to 15:00: hours 6..15
  assert.deepEqual(r.peak, { time: t0 + 15 * H, fwi: 15 });
  assert.deepEqual(r.noon, { time: t0 + 12 * H, fwi: 12 });
});

test('peak: hours outside the run are ignored, the end hour is not part of it', () => {
  assert.equal(peakFwi(rows, t0 + 6 * H, 3).peak.fwi, 8); // hours 6, 7, 8
  assert.equal(peakFwi(rows, t0, 1).peak.fwi, 0);
});

test('peak: a run over midnight takes the noon of the day of its peak', () => {
  const r = peakFwi(rows, t0 + 20 * H, 8); // 20:00 to 03:59 next day: peak 23 on day 1
  assert.equal(r.peak.fwi, 23);
  assert.equal(r.noon.time, t0 + 12 * H);
  const lowDay = rows.map((x, i) => (i >= 24 && i < 28 ? { ...x, fwi: 40 + i } : x));
  assert.equal(peakFwi(lowDay, t0 + 20 * H, 8).noon.time, t0 + 36 * H); // peak is on day 2
});

test('peak: the first highest hour wins a tie; noon is null when the rows lack it', () => {
  const flat = rows.map((x) => ({ ...x, fwi: 5 }));
  assert.equal(peakFwi(flat, t0 + 3 * H, 5).peak.time, t0 + 3 * H);
  assert.equal(peakFwi(rows.slice(0, 10), t0, 10).noon, null);
});

test('peak: no hour of the run in the rows gives null, bad input is refused', () => {
  assert.equal(peakFwi(rows, t0 + 100 * H, 3), null);
  assert.equal(peakFwi([], t0, 3), null);
  assert.throws(() => peakFwi('x', t0, 3), TypeError);
  assert.throws(() => peakFwi([{ time: t0 }], t0, 3), TypeError);
  assert.throws(() => peakFwi([{ time: t0, fwi: NaN }], t0, 3), TypeError);
  assert.throws(() => peakFwi([null], t0, 3), TypeError);
  assert.throws(() => peakFwi(rows, NaN, 3), RangeError);
  for (const h of [0, -1, 1.5, '3', undefined]) assert.throws(() => peakFwi(rows, t0, h), RangeError, String(h));
});

test('the range of a class runs to the next limit; the last has no upper limit', async () => {
  const { fwiClassRange } = await import('../site/js/fwi-class.js');
  assert.deepEqual(fwiClassRange(file.classes, 0), [0, 8.2]);
  assert.deepEqual(fwiClassRange(file.classes, 6), [64, null]);
  for (const i of [-1, 7, 1.5, '1', undefined]) assert.throws(() => fwiClassRange(file.classes, i), RangeError, String(i));
  assert.throws(() => fwiClassRange(null, 0), RangeError);
});

test('the FWI of a run: peak and noon each with their class; nothing when the weather misses the run', async () => {
  const { fwiOfRun } = await import('../site/js/fwi-class.js');
  const day = Date.UTC(2025, 7, 10);
  const rows = [{ time: day + 11 * H, fwi: 20 }, { time: day + 12 * H, fwi: 17.2 }, { time: day + 15 * H, fwi: 40 }];
  const r = fwiOfRun(file.classes, rows, day + 11 * H, 6);
  assert.deepEqual([r.peak.fwi, r.peak.cls, r.noon.fwi, r.noon.cls], [40, 4, 17.2, 2]);
  assert.equal(fwiOfRun(file.classes, rows, day + 20 * H, 3), null);
  assert.equal(fwiOfRun(file.classes, [], day, 3), null);
  assert.equal(fwiOfRun(file.classes, [{ time: day + 15 * H, fwi: 40 }], day + 14 * H, 3).noon, null);
  assert.throws(() => fwiOfRun([], rows, day + 11 * H, 6), RangeError);
});

test('a region may name its FWI class file; a bad name is refused and the Portuguese file exists', async () => {
  const { checkRegion } = await import('../site/js/validate.js');
  const reg = JSON.parse(readFileSync(new URL('../regions/portugal/region.json', import.meta.url), 'utf8'));
  assert.deepEqual(checkRegion(reg), []);
  assert.equal(reg.fwiClasses, 'fwi-classes.json');
  for (const bad of ['', '../x.json', 'a/b.json', 'x.txt', 5, null]) {
    assert.ok(checkRegion({ ...reg, fwiClasses: bad }).some((p) => /fwiClasses/.test(p)), String(bad));
  }
});
