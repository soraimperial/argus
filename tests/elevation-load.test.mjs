// Fetching elevation tiles (site/js/elevation-load.js) with a made-up server: missing tiles, failures, cache.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TILE_SIZE } from '../site/js/elevation.js';
import { gridElevation, canvasIsFaithful, MAX_TILE_BYTES } from '../site/js/elevation-load.js';
import { gridAround } from '../site/js/geo.js';

const { corners } = gridAround(-8, 40, 20, 20, 30);
const grid = { template: 'https://x.test/{z}/{x}/{y}.webp', corners, nx: 20, ny: 20, z: 12 };
const pixels = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
for (let i = 0; i < pixels.length; i += 4) pixels.set([129, 44, 0, 255], i); // 300 m
const readPixels = async () => pixels;
const server = (status = 200, body = 'tile') => {
  const calls = [];
  const fetchImpl = async (url) => { calls.push(url); return new Response(body, { status }); };
  return { calls, fetchImpl };
};

test('heights come from the tiles, and a second run uses the cache', async () => {
  const { calls, fetchImpl } = server();
  const cache = new Map();
  const a = await gridElevation({ ...grid, cache, fetchImpl, readPixels });
  assert.equal(a.missing, 0);
  assert.ok(a.Z.every((h) => Math.abs(h - 300) < 1e-9));
  const asked = calls.length;
  assert.ok(asked >= 1 && calls[0].startsWith('https://x.test/12/'));
  await gridElevation({ ...grid, cache, fetchImpl, readPixels });
  assert.equal(calls.length, asked);
});

test('no tile at the server (404): every cell is marked as without height', async () => {
  const r = await gridElevation({ ...grid, fetchImpl: server(404).fetchImpl, readPixels });
  assert.equal(r.missing, 400);
});

test('any other failure stops with an error and is not remembered', async () => {
  const cache = new Map();
  const fails = (extra, check) => assert.rejects(gridElevation({ ...grid, cache, readPixels, ...extra }), check);
  await fails({ fetchImpl: server(500).fetchImpl }, (e) => e.code === 'HTTP');
  await fails({ fetchImpl: async () => { throw new TypeError('down'); } }, (e) => e.code === 'NETWORK');
  await fails({ fetchImpl: server(200, 'x'.repeat(MAX_TILE_BYTES + 1)).fetchImpl }, (e) => e.code === 'TOO_LARGE');
  await fails({ fetchImpl: server().fetchImpl, readPixels: async () => new Uint8ClampedArray(16) }, /512 x 512/);
  const hang = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))));
  await fails({ fetchImpl: hang, timeoutMs: 20 }, (e) => e.code === 'TIMEOUT');
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), 10);
  await fails({ fetchImpl: hang, signal: ctrl.signal }, (e) => e.code === 'ABORTED');
  assert.equal(cache.size, 0);
});

test('two requests made together download each tile once, and a failed one is asked again', async () => {
  const { calls, fetchImpl } = server();
  const cache = new Map();
  const ask = () => gridElevation({ ...grid, cache, fetchImpl, readPixels });
  await Promise.all([ask(), ask()]);
  assert.equal(calls.length, new Set(calls).size);
  const again = new Map();
  await assert.rejects(gridElevation({ ...grid, cache: again, fetchImpl: server(500).fetchImpl, readPixels }));
  const r = await gridElevation({ ...grid, cache: again, fetchImpl, readPixels });
  assert.equal(r.missing, 0);
});

test('a tile that goes past the size limit is stopped before it has all arrived', async () => {
  let sent = 0;
  const endless = () => new ReadableStream({ pull(c) { sent += 1; c.enqueue(new Uint8Array(500_000)); } });
  await assert.rejects(gridElevation({ ...grid, readPixels, fetchImpl: async () => new Response(endless()) }), (e) => e.code === 'TOO_LARGE');
  assert.ok(sent < 40);
});

test('a canvas that alters pixels is noticed', () => {
  const canvas = (alter) => {
    let stored;
    const g = {
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: (img) => { stored = img.data.slice(); },
      getImageData: () => { const data = stored.slice(); alter(data); return { data }; },
    };
    return { getContext: () => g };
  };
  assert.equal(canvasIsFaithful(canvas(() => {})), true);
  assert.equal(canvasIsFaithful(canvas((d) => { d[4000] ^= 1; })), false);
});
