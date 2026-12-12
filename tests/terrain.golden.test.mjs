// slopeAspect against gdaldem (Horn algorithm) on a real 30 m elevation tile; see tests/fixtures/terrain-golden.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { slopeAspect } from '../site/js/terrain.js';

const f = JSON.parse(readFileSync(new URL('./fixtures/terrain-golden.json', import.meta.url)));
const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

test('interior cells equal gdaldem (Horn): slope within 1e-4 degrees, aspect within 1e-3 degrees', () => {
  const r = slopeAspect({ Z: f.Z, nx: f.nx, ny: f.ny, csx: f.csx, csy: f.csy });
  let n = 0;
  for (let j = 1; j < f.ny - 1; j++) {
    for (let i = 1; i < f.nx - 1; i++) {
      const k = j * f.nx + i;
      const slopeDeg = Math.atan(r.slope[k]) * 180 / Math.PI;
      assert.ok(Math.abs(slopeDeg - f.slopeDeg[k]) < 1e-4, `slope at ${i},${j}: ${slopeDeg} vs ${f.slopeDeg[k]}`);
      assert.ok(angleDiff(r.aspect[k], f.aspectDeg[k]) < 1e-3, `aspect at ${i},${j}: ${r.aspect[k]} vs ${f.aspectDeg[k]}`);
      n++;
    }
  }
  assert.equal(n, (f.nx - 2) * (f.ny - 2));
});

test('border cells: finite values (the border rule differs from gdaldem -compute_edges on purpose)', () => {
  const r = slopeAspect({ Z: f.Z, nx: f.nx, ny: f.ny, csx: f.csx, csy: f.csy });
  for (const v of [...r.slope, ...r.aspect]) assert.ok(Number.isFinite(v));
});
