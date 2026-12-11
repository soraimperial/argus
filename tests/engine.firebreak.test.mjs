// Fire must not step over ground that cannot burn, and the ellipse must use the wind units of
// Finney (1998, eq. 13): midflame wind in m/s.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate, lengthToWidth } from '../site/js/engine.js';

function burntBeyond(blocked, beyond, { wdir = 270, speed = 20 } = {}) {
  const nx = 41, ny = 41, cells = nx * ny;
  const fuel = new Float64Array(cells).fill(1);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (blocked(x, y)) fuel[y * nx + x] = 0;
  const T = simulate({ Z: new Float64Array(cells), fuel, nx, ny, cs: 30, src: [[10, 20]],
    speed: Array(6).fill(speed), wdir: Array(6).fill(wdir), rh: Array(6).fill(30), minutes: 360 });
  let n = 0, near = 0;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (T[y * nx + x] >= 1e8) continue;
    if (beyond(x, y)) n++; else near++;
  }
  return { n, near };
}

test('a one-cell straight road stops the fire', () => {
  const r = burntBeyond((x) => x === 20, (x) => x > 20);
  assert.ok(r.near > 50, 'the fire should grow on its own side');
  assert.equal(r.n, 0, `${r.n} cells burnt beyond the road`);
});

test('a one-cell diagonal road stops the fire', () => {
  for (const wdir of [270, 225, 315]) {
    const r = burntBeyond((x, y) => x + y === 40, (x, y) => x + y > 40, { wdir });
    assert.equal(r.n, 0, `wind from ${wdir}: ${r.n} cells burnt beyond the road`);
  }
});

test('the other diagonal direction is stopped too', () => {
  const r = burntBeyond((x, y) => x - y === 0, (x, y) => x - y > 0, { wdir: 180 });
  assert.equal(r.n, 0, `${r.n} cells burnt beyond the road`);
});

test('a road with a gap lets fire through the gap', () => {
  const r = burntBeyond((x, y) => x === 20 && y !== 20, (x) => x > 20);
  assert.ok(r.n > 0, 'fire should pass through the gap');
});

test('a single rock does not stop a diagonal step past its corner', () => {
  // Rock at (21, 20); fire must still reach (22, 21) region and beyond on both sides.
  const r = burntBeyond((x, y) => x === 21 && y === 20, (x) => x > 21);
  assert.ok(r.n > 50);
});

test('length-to-breadth follows Finney (1998, eq. 13) with midflame wind in m/s', () => {
  const finney = (u) => 0.936 * Math.exp(0.2566 * u) + 0.461 * Math.exp(-0.1548 * u) - 0.397;
  // the prototype takes 10 m wind in km/h and uses 0.4 of it as midflame wind
  for (const kmh of [0, 10, 20, 40]) {
    const u = 0.4 * kmh / 3.6;
    assert.ok(Math.abs(lengthToWidth(kmh) - finney(u)) < 1e-12, `at ${kmh} km/h`);
  }
  assert.ok(Math.abs(lengthToWidth(0) - 1) < 1e-12, 'no wind gives a circle');
  assert.ok(lengthToWidth(40) < 3, 'a 40 km/h wind should not make an 11:1 ellipse');
});
