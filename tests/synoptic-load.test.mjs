import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSource, filePaths, parseGfsIndex, parseIndex, runCandidates } from '../site/js/synoptic-load.js';
import { message } from './grib2.test.mjs';

const NOW = Date.UTC(2026, 11, 23, 1), H = 3600000;
const row = (param, levtype, at, length, levelist) => JSON.stringify({ param, levtype, levelist, _offset: at, _length: length });
const msg = message();
const INDEX = [row('msl', 'sfc', 0, msg.length), row('gh', 'pl', 1000, msg.length, '500'), row('gh', 'pl', 5000, msg.length, '300')].join('\n');

// The service: one run is there; a missing file looks like "no connection", as in a browser.
function service({ there = '20261222120000', partial = true, body = msg, index = INDEX } = {}) {
  const asked = [];
  const fetchImpl = async (url, { headers, signal } = {}) => {
    asked.push(`${url.split('/').at(-1)}${headers ? ` ${headers.Range}` : ''}`);
    if (signal?.aborted) throw new Error('aborted');
    if (!url.includes(there)) throw new TypeError('Failed to fetch');
    if (url.endsWith('.index')) return new Response(index);
    return new Response(body, { status: partial ? 206 : 200 });
  };
  return { asked, fetchImpl, now: () => NOW, retryMs: 1 };
}

test('runs are tried from the newest that can be out; addresses follow the service', () => {
  assert.deepEqual(runCandidates(NOW).map((t) => new Date(t).toISOString().slice(0, 13)), ['2026-12-22T12', '2026-12-22T00', '2026-12-21T12', '2026-12-21T00']);
  assert.equal(filePaths('ecmwf', Date.UTC(2026, 11, 22, 12), 24).index, '20261222/12z/ifs/0p25/oper/20261222120000-24h-oper-fc.index');
  assert.equal(filePaths('gfs', Date.UTC(2026, 11, 22, 12), 6).data, 'gfs.20261222/12/atmos/gfs.t12z.pgrb2.0p25.f006');
  assert.throws(() => filePaths('toString', Date.UTC(2026, 11, 22, 12), 6), RangeError);
  for (const [run, step] of [[NOW, 24], [Date.UTC(2026, 11, 22), 5], [Date.UTC(2026, 11, 22), 246], [Date.UTC(2026, 11, 22), -6]]) assert.throws(() => filePaths('ecmwf', run, step), RangeError);
});

test('the index gives the place of each field; a bad one is refused', () => {
  assert.deepEqual(parseIndex(INDEX).get('gh 500'), [1000, msg.length]);
  for (const bad of ['', 'x', '{"param":1}', row('msl', 'sfc', -1, 5), row('msl', 'sfc', 0, 0)]) assert.throws(() => parseIndex(bad), /index/);
});

test('when the newest run is not out yet the one before is used, and kept', async () => {
  const s = service({ there: '20261222000000' }), src = createSource(s);
  assert.equal(await src.newestRun('ecmwf'), Date.UTC(2026, 11, 22));
  const n = s.asked.length;
  await src.newestRun('ecmwf');
  assert.equal(s.asked.length, n);
});

test('no run at all is an error', async () => {
  await assert.rejects(createSource(service({ there: 'nothing' })).newestRun('ecmwf'), /NETWORK/);
});

test('only the bytes of the fields asked for are downloaded, and once', async () => {
  const s = service(), src = createSource(s), run = await src.newestRun('ecmwf');
  s.asked.length = 0;
  const f = await src.load('z500', run, 12);
  assert.deepEqual(Object.keys(f), ['gh500', 'msl']);
  assert.deepEqual(s.asked, ['20261222120000-12h-oper-fc.index', `20261222120000-12h-oper-fc.grib2 bytes=1000-${999 + msg.length}`, `20261222120000-12h-oper-fc.grib2 bytes=0-${msg.length - 1}`]);
  await src.load('z500', run, 12);
  assert.equal(s.asked.length, 3);
  assert.equal(src.kept().packed, 2);
});

test('a server that sends the whole file, a cut answer or no such field is an error', async () => {
  const run = Date.UTC(2026, 11, 22, 12);
  await assert.rejects(createSource(service({ partial: false })).load('z500', run, 12), /RANGE/);
  await assert.rejects(createSource(service({ body: msg.subarray(0, 50) })).load('z500', run, 12), /wrong size/);
  await assert.rejects(createSource(service()).load('cape', run, 12), /no mucape/);
});

test('giving up stops the search for a run', async () => {
  const s = service({ there: 'nothing' }), ctrl = new AbortController();
  ctrl.abort(new Error('left'));
  await assert.rejects(createSource(s).newestRun('ecmwf', ctrl.signal));
  assert.equal(s.asked.length, 0);
  assert.ok(H);
});

test('when a server refuses, its copy is asked, and asked first from then on', async () => {
  const hosts = [], s = service();
  const src = createSource({ ...s, fetchImpl: async (url, o) => {
    hosts.push(new URL(url).host);
    if (url.includes('data.ecmwf.int')) return new Response('', { status: 429 });
    return s.fetchImpl(url, o);
  } });
  await src.load('z500', Date.UTC(2026, 11, 22, 12), 12);
  assert.deepEqual(hosts, ['data.ecmwf.int', 'storage.googleapis.com', 'storage.googleapis.com', 'storage.googleapis.com']);
});

test('a refusal that passes is tried again; one that stays is an error with its number', async () => {
  let left = 2;
  const s = service(), run = Date.UTC(2026, 11, 22, 12);
  const refuse = async (url, o) => (left-- > 0 ? new Response('', { status: 503 }) : s.fetchImpl(url, o));
  assert.equal(Object.keys(await createSource({ ...s, fetchImpl: refuse }).load('z500', run, 12)).length, 2);
  await assert.rejects(createSource({ ...s, fetchImpl: async () => new Response('', { status: 429 }) }).load('z500', run, 12), (e) => e.status === 429);
});

test('never more than two downloads together, never through the store of the browser', async () => {
  let running = 0, most = 0;
  const s = service({ index: ['u', 'v'].map((p) => row(p, 'pl', 0, msg.length, '500')).concat(['10u', '10v'].map((p) => row(p, 'sfc', 0, msg.length)), row('gh', 'pl', 0, msg.length, '500')).join('\n') });
  const src = createSource({ ...s, fetchImpl: async (url, o) => {
    assert.equal(o.cache, 'no-store');
    most = Math.max(most, ++running);
    await new Promise((r) => { setTimeout(r, 3); });
    running--;
    return s.fetchImpl(url, o);
  } });
  await src.load('shear', Date.UTC(2026, 11, 22, 12), 12);
  assert.equal(most, 2);
});

test('the GFS index: a field ends where the next starts; the most unstable CAPE and CIN are taken from it', async () => {
  const n = msg.length, text = `1:0:d=1:CAPE:255-0 mb above ground:30 hour fcst:\n2:${n}:d=1:CIN:255-0 mb above ground:30 hour fcst:\n3:${2 * n}:d=1:PLPL:x:y:\n`;
  assert.deepEqual(parseGfsIndex(text).get('CIN 255-0 mb above ground'), [n, n]);
  for (const bad of ['', '1:0:x', '1:9:d:A:b:c:\n2:3:d:B:b:c:']) assert.throws(() => parseGfsIndex(bad), /index/);
  const asked = [], src = createSource({ now: () => NOW, fetchImpl: async (url, o) => { asked.push(url); return url.endsWith('.idx') ? new Response(text) : new Response(msg, { status: o.headers ? 206 : 200 }); } });
  const f = await src.load('capecin', await src.newestRun('gfs'), 30);
  assert.deepEqual(Object.keys(f), ['gfs_cape', 'gfs_cin']);
  assert.ok(asked.every((u) => u.startsWith('https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.20261222/12/')));
});
