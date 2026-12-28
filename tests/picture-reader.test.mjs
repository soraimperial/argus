// Pictures decoded from their bytes give exactly the pixels another decoder gives; damaged ones are refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readPicture, readPixels } from '../site/js/picture-reader.js';

const file = (name) => readFileSync(new URL(`./fixtures/pictures/${name}`, import.meta.url));
const { pictures } = JSON.parse(file('expected.json'));

for (const [name, want] of Object.entries(pictures)) {
  test(`exact pixels: ${name}`, async () => {
    const got = await readPicture(new Blob([file(name)]));
    assert.deepEqual([got.width, got.height, got.data.length], [want.width, want.height, want.width * want.height * 4]);
    assert.equal(createHash('sha256').update(got.data).digest('hex'), want.sha256);
  });
}

test('other kinds of file are refused with a reason', async () => {
  await assert.rejects(readPixels(new Blob(['<html>'])), /neither PNG nor WebP/);
  await assert.rejects(readPixels(new Blob([])), /neither PNG nor WebP/);
  await assert.rejects(readPixels(new Blob([file('lossy.webp')])), /not lossless/);
});

test('a file cut short is refused, wherever it is cut', async () => {
  for (const name of ['ground.webp', 'rgba.png', 'noise00.webp']) {
    const whole = file(name);
    for (const part of [0.1, 0.5, 0.9, 0.99]) await assert.rejects(readPixels(new Blob([whole.subarray(0, Math.floor(whole.length * part))])), RangeError, `${name} ${part}`);
  }
});

test('damaged bytes never hang or give a picture of another size', async () => {
  let seed = 7;
  const next = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (const name of ['smooth1006.webp', 'pal16.webp', 'rgba.png']) {
    for (let k = 0; k < 60; k++) {
      const b = Uint8Array.from(file(name));
      for (let i = 0; i < 3; i++) b[(name.endsWith('png') ? 33 : 25) + next(b.length - 40)] = next(256);
      try {
        const p = await readPicture(new Blob([b]));
        assert.equal(p.data.length, p.width * p.height * 4);
      } catch (err) { assert.ok(err instanceof RangeError, `${name}: ${err.stack}`); }
    }
  }
});

test('a picture of an unreasonable size is refused before room is made for it', async () => {
  const png = Uint8Array.from(file('rgba.png'));
  new DataView(png.buffer).setUint32(16, 100_000);
  await assert.rejects(readPixels(new Blob([png])), /size 100000/);
});
