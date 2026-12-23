import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeCcsds, decodeGroups, readField } from '../site/js/grib2.js';

// A small coder for the tests: the same number written with each way of coding a block.
class Writer {
  constructor() { this.bits = []; }
  put(v, n) { for (let i = n - 1; i >= 0; i--) this.bits.push(Math.floor(v / 2 ** i) % 2); return this; }
  zeros(n) { for (let i = 0; i < n; i++) this.bits.push(0); this.bits.push(1); return this; }
  bytes() { const b = new Uint8Array(Math.ceil(this.bits.length / 8)); this.bits.forEach((x, i) => { b[i >> 3] |= x << (7 - (i & 7)); }); return b; }
}
const settings = { bits: 12, block: 8, rsi: 4, preprocess: false, padded: false };

test('a block stored as it is', () => {
  const x = [0, 1, 4095, 7, 8, 9, 10, 2048], w = new Writer().put(15, 4);
  for (const v of x) w.put(v, 12);
  assert.deepEqual([...decodeCcsds(w.bytes(), { ...settings, count: 8 })], x);
});

test('a block split in a high part (zeros) and k low bits', () => {
  const x = [3, 17, 0, 9, 30, 4, 4, 8], k = 3, w = new Writer().put(k + 1, 4);
  for (const v of x) w.zeros(v >> k);
  for (const v of x) w.put(v & 7, k);
  assert.deepEqual([...decodeCcsds(w.bytes(), { ...settings, count: 8 })], x);
});

test('pairs of small numbers coded together', () => {
  const x = [0, 0, 1, 0, 0, 1, 2, 1], w = new Writer().put(0, 4).put(1, 1);
  for (let i = 0; i < 8; i += 2) { const s = x[i] + x[i + 1]; w.zeros((s * (s + 1)) / 2 + x[i + 1]); }
  assert.deepEqual([...decodeCcsds(w.bytes(), { ...settings, count: 8 })], x);
});

test('runs of zero blocks: a counted run, a longer one, and the rest of the segment', () => {
  const five = new Writer().put(0, 4).put(0, 1).zeros(5); // 5 zero blocks are written as 6 (5 means "the rest")
  assert.deepEqual([...decodeCcsds(five.bytes(), { ...settings, rsi: 8, count: 40 })], new Array(40).fill(0));
  const w = new Writer().put(0, 4).put(0, 1).zeros(1).put(15, 4); // 2 zero blocks, then one stored as it is
  for (let i = 0; i < 8; i++) w.put(i, 12);
  assert.deepEqual([...decodeCcsds(w.bytes(), { ...settings, count: 24 })], [...new Array(16).fill(0), 0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual([...decodeCcsds(new Writer().put(0, 4).put(0, 1).zeros(4).bytes(), { ...settings, count: 32 })], new Array(32).fill(0));
});

test('differences: the first value as it is, small steps both ways, large steps near a limit', () => {
  // from 5: +2 (4), -3 (5), then 100 is beyond twice the distance to 0, so it is written as it is
  const w = new Writer().put(15, 4);
  for (const v of [5, 4, 5, 100, 0, 1, 2, 0]) w.put(v, 12);
  assert.deepEqual([...decodeCcsds(w.bytes(), { ...settings, preprocess: true, count: 8 })], [5, 7, 4, 100, 100, 99, 100, 100]);
  const high = new Writer().put(15, 4);
  for (const v of [4095, 95, 0, 0, 0, 0, 0, 0]) high.put(v, 12);
  assert.equal(decodeCcsds(high.bytes(), { ...settings, preprocess: true, count: 8 })[1], 4000);
});

test('packed data that end early or settings that do not exist are refused', () => {
  assert.throws(() => decodeCcsds(new Uint8Array([0xf0]), { ...settings, count: 8 }), /too early/);
  assert.throws(() => decodeCcsds(new Uint8Array(4), { ...settings, count: 8 }), /too early/);
  for (const bad of [{ bits: 0 }, { bits: 40 }, { block: 7 }, { rsi: 0 }]) assert.throws(() => decodeCcsds(new Uint8Array(4), { ...settings, count: 8, ...bad }), /settings/);
  assert.throws(() => decodeCcsds(new Uint8Array(4), { ...settings, count: 1e9 }), /too many/);
});

test('groups of second differences (GFS), with a group of width 0, and bad settings', () => {
  const x = [10, 12, 15, 19, 24, 20, 16, 12, 8, 4], d2 = x.map((v, i) => (i < 2 ? 0 : v - 2 * x[i - 1] + x[i - 2])), least = Math.min(...d2.slice(2));
  const y = d2.map((v, i) => (i < 2 ? 0 : v - least)); // 0 0 10 10 10 0 9 9 9 9
  const w = new Writer().put(0, 1).put(10, 15).put(0, 1).put(12, 15).put(1, 1).put(-least, 15);
  const pad = () => { while (w.bits.length % 8) w.bits.push(0); };
  w.put(0, 4).put(9, 4); pad(); // lowest value of each group
  w.put(4, 4).put(0, 4); pad(); // widths
  w.put(3, 4).put(0, 4); pad(); // lengths: 3 + 1 * 3 = 6, then the last one
  for (const v of y.slice(0, 6)) w.put(v, 4);
  const o = { count: 10, bits: 4, groups: 2, widthBase: 0, widthBits: 4, lengthBase: 3, lengthStep: 1, lastLength: 4, lengthBits: 4, order: 2, extra: 2 };
  assert.deepEqual([...decodeGroups(w.bytes(), o)], x);
  assert.throws(() => decodeGroups(w.bytes(), { ...o, lastLength: 5 }), /do not fit/);
  assert.throws(() => decodeGroups(w.bytes(), { ...o, lastLength: 3 }), /do not fit/);
  assert.throws(() => decodeGroups(w.bytes(), { ...o, order: 3 }), /settings/);
  assert.throws(() => decodeGroups(w.bytes().subarray(0, 6), o), /too early/);
});

// A whole message with simple packing: 4 x 3 points, 90 N to the south, starting at 180 degrees.
export function message({ nx = 4, ny = 3, values = Array.from({ length: nx * ny }, (_, i) => i), template = 0, scan = 0, bitmap = 255 } = {}) {
  const section = (n, len) => { const b = new Uint8Array(len); new DataView(b.buffer).setUint32(0, len); b[4] = n; return b; };
  const s3 = section(3, 72), g = new DataView(s3.buffer);
  g.setUint32(30, nx); g.setUint32(34, ny); g.setUint32(46, 90e6); g.setUint32(50, 180e6); g.setUint32(63, 90e6); g.setUint32(67, 90e6); s3[71] = scan;
  const s5 = section(5, 21), p = new DataView(s5.buffer);
  p.setUint32(5, nx * ny); p.setUint16(9, template); p.setFloat32(11, -10); p.setUint16(15, 0x8001); p.setUint16(17, 1); s5[19] = 8; // (-10 + x / 2) / 10
  const s6 = section(6, 6); s6[5] = bitmap;
  const s7 = section(7, 5 + values.length); s7.set(values, 5);
  const parts = [new Uint8Array(16), s3, s5, s6, s7, new TextEncoder().encode('7777')];
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of parts) { out.set(x, at); at += x.length; }
  out.set(new TextEncoder().encode('GRIB')); out[7] = 2;
  new DataView(out.buffer).setUint32(12, out.length);
  return out;
}

test('a message: grid, negative scales, values', () => {
  const f = readField(message());
  assert.deepEqual([f.nx, f.ny, f.west, f.north, f.dx, f.dy], [4, 3, -180, 90, 90, 90]);
  assert.ok(Math.abs(f.values[0] + 1) < 1e-6 && Math.abs(f.values[11] + 0.45) < 1e-6);
});

test('a message that is cut, of another kind or with missing points is refused', () => {
  const m = message();
  for (const bad of [null, 'GRIB', new Uint8Array(10), new Uint8Array(100), m.subarray(0, m.length - 3), message({ scan: 64 }), message({ template: 3 }), message({ bitmap: 0 }), message({ values: [1, 2] })]) {
    assert.throws(() => readField(bad), /GRIB/);
  }
});
