// Slope and aspect from an elevation grid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slopeAspect } from '../site/js/terrain.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const plane = (nx, ny, f) => { const Z = new Float64Array(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) Z[j * nx + i] = f(i, j); return Z; };

test('hand-computed 3x3 window (weights 1-2-1, as Esri)', () => {
  // rows (north to south): 1 2 4 / 1 3 7 / 2 5 9, cells of 10 m
  // dz/dx = ((4+14+9) - (1+2+2)) / 80 = 0.275; dz/dy = ((2+10+9) - (1+4+4)) / 80 = 0.15
  const r = slopeAspect({ Z: [1, 2, 4, 1, 3, 7, 2, 5, 9], nx: 3, ny: 3, csx: 10, csy: 10 });
  close(r.slope[4], Math.sqrt(0.275 ** 2 + 0.15 ** 2), 1e-6);
  close(r.aspect[4], 360 - Math.atan2(0.275, 0.15) * 180 / Math.PI, 1e-4); // downhill towards the west-north-west
  close(r.aspect[4], 298.61, 0.01);
});

test('tilted planes: slope and aspect are the same in every cell, edges included', () => {
  const s = 0.4, cs = 30;
  const cases = [
    ['downhill north', (i, j) => s * cs * j, 0],
    ['downhill east', (i, _j) => -s * cs * i, 90],
    ['downhill south', (i, j) => -s * cs * j, 180],
    ['downhill west', (i, _j) => s * cs * i, 270],
    ['downhill north-east', (i, j) => (s / Math.SQRT2) * cs * (j - i), 45],
    ['downhill south-west', (i, j) => (s / Math.SQRT2) * cs * (i - j), 225],
  ];
  for (const [name, f, bearing] of cases) {
    const r = slopeAspect({ Z: plane(5, 4, f), nx: 5, ny: 4, csx: cs, csy: cs });
    for (let k = 0; k < 20; k++) {
      close(r.slope[k], s, 1e-6, `${name} slope at ${k}`);
      close(angleDiff(r.aspect[k], bearing), 0, 1e-4, `${name} aspect at ${k}: ${r.aspect[k]}`);
    }
  }
});

test('flat ground: slope 0, aspect 0; a hill faces away from its top', () => {
  const flat = slopeAspect({ Z: new Float64Array(16).fill(250), nx: 4, ny: 4, csx: 25, csy: 25 });
  assert.ok(flat.slope.every((v) => v === 0) && flat.aspect.every((v) => v === 0));
  const hill = slopeAspect({ Z: plane(5, 5, (i, j) => -((i - 2) ** 2 + (j - 2) ** 2) * 5), nx: 5, ny: 5, csx: 10, csy: 10 });
  assert.equal(hill.slope[12], 0); // the top
  close(angleDiff(hill.aspect[2 * 5 + 4], 90), 0, 1e-4); // east side faces east
  close(angleDiff(hill.aspect[0 * 5 + 2], 0), 0, 1e-4); // north side faces north
});

test('cells wider than tall: the slope uses each distance', () => {
  // 1 m rise per column and per row, columns 20 m apart, rows 10 m apart: dz/dx = 0.05, dz/dy = 0.1
  const Z = plane(4, 4, (i, j) => i + j);
  const r = slopeAspect({ Z, nx: 4, ny: 4, csx: 20, csy: 10 });
  for (let k = 0; k < 16; k++) {
    close(r.slope[k], Math.hypot(0.05, 0.1), 1e-6);
    close(r.aspect[k], 360 - Math.atan2(0.05, 0.1) * 180 / Math.PI, 1e-4); // downhill towards the north-west
  }
});

test('single row or column and bad input', () => {
  const row = slopeAspect({ Z: [0, 10, 20], nx: 3, ny: 1, csx: 10, csy: 10 });
  close(row.slope[1], 1, 1e-6);
  close(angleDiff(row.aspect[1], 270), 0, 1e-4);
  const good = { Z: [1, 2, 3, 4], nx: 2, ny: 2, csx: 10, csy: 10 };
  for (const bad of [
    { nx: 0 }, { ny: 1.5 }, { nx: 3 }, { csx: 0 }, { csy: -5 }, { csx: 'x' }, { csy: 20000 }, { csx: NaN },
    { Z: [1, 2, 3] }, { Z: [1, 2, NaN, 4] }, { Z: [1, 2, Infinity, 4] }, { Z: [1, 2, '3', 4] }, { Z: null }, { nx: 1e5, ny: 1e5, Z: [1] },
  ]) assert.throws(() => slopeAspect({ ...good, ...bad }), /INVALID_INPUT/, JSON.stringify(bad));
});
