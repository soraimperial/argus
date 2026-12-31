// Map layers of a run: value steps and colours, hour contours and the values written on them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quarterSteps, valuePixels, hourColours } from '../site/js/render.js';
import { growingHours, hourContours, perimeterMetres, majorPaths, runNotes } from '../site/js/simulation.js';
import { formatLocale } from '../site/js/i18n.js';
import { layerPicture, contourLabels, contoursOf, MAP_LAYERS } from '../site/js/mapview.js';

const tools = { t: (key, v) => (v ? `${key} ${v.n}` : key), lang: 'en' };

// 5 x 1 grid started in the middle: two cells more in hour 1, two more in hour 2.
const run = {
  T: Float64Array.from([90, 30, 0, 30, 90]), nx: 5, ny: 1, cs: 100, hours: 2, grid: { centreCell: [2, 0] },
  rate: Float32Array.from([3, 1, NaN, 2, 4]), flame: Float32Array.from([1, 1, NaN, 1, 1]),
  intensity: Float32Array.from([600, 100, NaN, 200, 900]), heat: Float32Array.from([1, 2, NaN, 3, 4]),
  from: Int32Array.from([1, 2, -1, 2, 3]),
};

test('quarter steps split the values and drop the steps that would be empty', () => {
  assert.deepEqual(quarterSteps([NaN, 1, 2, 3, 4, 5, 6, 7, 8]), { min: 1, max: 8, limits: [3, 5, 7] });
  assert.deepEqual(quarterSteps([2, 2, 5, 5]).limits, [5]);
  assert.deepEqual(quarterSteps([3, 3]).limits, []);
  assert.equal(quarterSteps([NaN]), null);
  assert.throws(() => quarterSteps(null));
});

test('speed has fixed classes, one colour each', () => {
  const { key } = layerPicture(run, 'rate', tools);
  assert.deepEqual(key.map(([, label]) => label), ['<5', '5\u201315', '15\u201320', '20\u201350', '50\u2013100', '\u2265100']);
  assert.equal(new Set(key.map(([rgb]) => rgb.join())).size, 6);
});

test('value pixels colour by step and leave cells without a value clear', () => {
  const px = valuePixels([1, 5, NaN], 3, 1, [5], [[1, 1, 1], [2, 2, 2]]);
  assert.deepEqual([...px], [1, 1, 1, 200, 2, 2, 2, 200, 0, 0, 0, 0]);
  assert.throws(() => valuePixels([1], 2, 2, [], [[0, 0, 0]]));
  assert.throws(() => valuePixels([1], 1, 1, [5], [[0, 0, 0]]));
});

test('every map layer has a picture and a key', () => {
  for (const layer of MAP_LAYERS) {
    const { px, key } = layerPicture(run, layer, tools);
    assert.equal(px.length, 20, layer);
    assert.ok(key.length > 0, layer);
  }
  assert.throws(() => layerPicture(run, 'smoke', tools));
});

test('hour contours are as long as the measured edge', () => {
  const contours = hourContours(run.T, 5, 1, 2);
  contours.forEach((lines, h) => {
    const length = lines.reduce((s, [[x0, y0], [x1, y1]]) => s + Math.hypot(x1 - x0, y1 - y0), 0);
    assert.ok(Math.abs(length * run.cs - perimeterMetres(run.T, 5, 1, run.cs, (h + 1) * 60)) < 1e-9);
  });
  // Two cells that touch only at a corner: each gets its own ring.
  const [diagonal] = hourContours(Float64Array.from([0, 1e9, 1e9, 0]), 2, 2, 1);
  assert.equal(diagonal.length, 8);
  assert.throws(() => hourContours(run.T, 5, 1, 0));
  assert.throws(() => hourContours(run.T, 4, 4, 2));
});

test('contour labels give the area by hour, or the high value first reached in that hour', () => {
  const contours = hourContours(run.T, 5, 1, 2);
  assert.deepEqual(contourLabels(run, 'hour', contours, tools).map((l) => l.text),
    ['sim.hours_after 1 \u00b7 3 sim.area_unit', 'sim.hours_after 2 \u00b7 5 sim.area_unit']);
  assert.deepEqual(contourLabels(run, 'rate', contours, tools).map((l) => l.text),
    ['sim.hours_after 1 \u00b7 2 m/min', 'sim.hours_after 2 \u00b7 4 m/min']);
});

test('every map goes from green to red, the ground reached first in red', () => {
  assert.deepEqual(hourColours(5)[0], [153, 0, 0]);
  assert.deepEqual(hourColours(5)[4], [0, 204, 51]);
  assert.deepEqual(hourColours(1), [[153, 0, 0]]);
});

test('major paths keep the steps that lead on to enough of the burnt area', () => {
  // Started at cell 0; a long route 0-1-2-3 and a single cell 4 to the side.
  const T = [0, 1, 2, 3, 1];
  const from = [-1, 0, 1, 2, 0];
  assert.equal(majorPaths(T, from, 5, 0.1).length, 2); // the two end cells lead nowhere
  assert.deepEqual(majorPaths(T, from, 5, 0.6), [[[0.5, 0.5], [1.5, 0.5]]]);
  assert.throws(() => majorPaths(T, [1, 0, 1, 2, 0], 5)); // goes forward in time
  assert.throws(() => majorPaths(T, from, 3));
  assert.throws(() => majorPaths(T, from, 5, 0));
});

test('contour labels sit where the edge is farthest from the start', () => {
  const east = { ...run, grid: { centreCell: [0, 0] } };
  assert.deepEqual(contourLabels(east, 'hour', hourContours(run.T, 5, 1, 2), tools)[1].at, [5, 0.5]);
});

test('run notes: missing data are said, a clean run says nothing', () => {
  const t = (key) => key;
  assert.deepEqual(runNotes({ T: [1e9, 1e9, 1e9, 1e9, 0, 1e9, 1e9, 1e9, 1e9], nx: 3, ny: 3 }, t), ['sim.no_spread']);
  const inside = new Array(25).fill(1e9); inside[12] = 0; inside[13] = 30;
  assert.deepEqual(runNotes({ T: inside, nx: 5, ny: 5 }, t), []);
  // The fire is on cells 12 and 13 (class 1); class 0 is everywhere else and never counts.
  const classOf = new Array(25).fill(0); classOf[12] = 1; classOf[13] = 1;
  const quiet = { wet: false, far: false, atLeast: false }, loud = { wet: true, far: true, atLeast: true };
  const said = (classes, noStation = false, more = {}) => runNotes({ T: inside, nx: 5, ny: 5, moisture: { classOf }, moistureNotes: { noStation, classes }, ...more }, t);
  assert.deepEqual(said([loud, quiet]), []);
  assert.deepEqual(said([quiet, loud], true), ['sim.wet_open', 'sim.far_cells', 'sim.no_station', 'sim.at_least']);
  assert.deepEqual(said([quiet, { ...quiet, wet: null }]), ['sim.wet_unknown']);
  assert.deepEqual(said([quiet, quiet], false, { heightsFailed: true }), ['sim.heights_failed']);
  const count = runNotes({ T: inside, nx: 5, ny: 5, moisture: { classOf }, moistureNotes: { noStation: false, classes: [loud, { ...quiet, far: true }] } }, (k, v) => `${k} ${v?.n}`);
  assert.deepEqual(count, ['sim.far_cells 2'], 'cells the fire reached, not the whole square');
  assert.deepEqual(runNotes({ ...run, noHeight: 2, noIrrigation: true }, t), ['sim.no_height_cells', 'sim.no_irrigation']);
});

test('Portuguese numbers are written the European way', () => {
  assert.equal(new Intl.NumberFormat(formatLocale('pt')).format(2000), '2000');
});

test('English dates have the day before the month', () => {
  const f = new Intl.DateTimeFormat(formatLocale('en'), { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  assert.equal(f.format(new Date(Date.UTC(2026, 11, 23))), '23/12');
  assert.equal(new Intl.NumberFormat(formatLocale('en')).format(2000.5), '2,000.5');
});

test('a fire that waits or stops: colours, key and contours only for the hours in which it reached new ground', () => {
  // A row of cells: the start, hours 1, 2 and 5 of a run of 12, and one never reached.
  const r = { ...run, T: Float64Array.from([0, 60, 61, 299, 1e9]), nx: 5, ny: 1, hours: 12 };
  assert.deepEqual(growingHours(r.T, 12), [0, 1, 4]);
  assert.deepEqual(growingHours([0, 1e9], 3), [0]);
  assert.deepEqual(growingHours([0, 720, 720.5], 12), [0, 11]);
  assert.throws(() => growingHours(null, 3));
  assert.throws(() => growingHours(r.T, 0));
  const { px, key } = layerPicture(r, 'hour', tools), cell = (i) => [...px.slice(4 * i, 4 * i + 3)];
  assert.deepEqual(cell(0), [153, 0, 0]);
  assert.deepEqual(cell(3), [0, 204, 51], 'the last ground reached is green');
  assert.equal(px[4 * 4 + 3], 0);
  assert.deepEqual(key.map(([colour]) => colour), [cell(0), cell(2), cell(3)]);
  const contours = contoursOf(r);
  assert.deepEqual(contours.flatMap((lines, h) => (lines.length ? [h] : [])), [0, 1, 4]);
  assert.equal(contourLabels(r, 'hour', contours, tools).length, 3);
  const steady = { ...r, T: Float64Array.from({ length: 24 }, (_, h) => h * 60 + 30), nx: 24, hours: 24 };
  assert.equal(layerPicture(steady, 'hour', tools).key.length, 5);
});
