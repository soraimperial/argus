// The step that starts the next run of the hotspot job: one line of runs, never without a wait.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, next, LEAST_MS } from '../tools/hotspots/next.mjs';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const run = (id, minutes, status = 'in_progress', conclusion = null) => ({ id, run_started_at: new Date(NOW - minutes * 60_000).toISOString(), status, conclusion });
const env = { GH_TOKEN: 't', GITHUB_API_URL: 'https://api.test', GITHUB_REPOSITORY: 'a/b', GITHUB_RUN_ID: '5', GITHUB_REF_NAME: 'main' };

/** A stand-in for GitHub: gives the list of runs, notes every start, and fails the first `failures` calls. */
function github(runs, failures = 0) {
  const starts = [], pauses = [];
  let left = failures;
  const ask = async (url, options) => {
    if (left-- > 0) return { ok: false, status: 502 };
    if (options.method === 'POST') { starts.push([url, JSON.parse(options.body)]); return { ok: true }; }
    return { ok: true, json: async () => ({ workflow_runs: runs }) };
  };
  return { starts, pauses, go: (more = {}) => next({ env: { ...env, ...more }, ask, now: NOW, pause: async (ms) => { pauses.push(ms); } }) };
}

test('the newest run starts the next one, whatever the order of the list', () => {
  assert.equal(decide([run(4, 100, 'completed', 'success'), run(5, 51)], 5, NOW), 'start');
  assert.equal(decide([run(5, 51), run(6, 20, 'waiting')], 5, NOW), 'newer');
  assert.equal(decide([run(5, 51), run(6, 20, 'completed', 'success')], 5, NOW), 'newer');
});

test('a newer run that was cancelled or failed does not end the line', () => {
  for (const end of ['cancelled', 'failure', 'skipped']) assert.equal(decide([run(6, 20, 'completed', end), run(5, 51)], 5, NOW), 'start', end);
});

test('two lines of runs become one', () => {
  const runs = [run(5, 51, 'waiting'), run(6, 40, 'waiting')];
  assert.deepEqual([5, 6].map((id) => decide(runs, id, NOW + 20 * 60_000)), ['newer', 'start']);
});

test('without the wait nothing is started: no endless round', async () => {
  assert.equal(decide([run(5, LEAST_MS / 60_000 - 1)], 5, NOW), 'early');
  const g = github([run(5, 1)]);
  await assert.rejects(g.go(), /did not wait/);
  assert.equal(g.starts.length, 0);
});

test('one start on main, none on another branch or behind a newer run', async () => {
  const g = github([run(5, 51)]);
  assert.match(await g.go(), /was started/);
  assert.deepEqual(g.starts, [['https://api.test/repos/a/b/actions/workflows/hotspots.yml/dispatches', { ref: 'main' }]]);
  const trial = github([run(5, 51)]);
  assert.match(await trial.go({ GITHUB_REF_NAME: 'hotspot-chain' }), /Trial/);
  const behind = github([run(5, 51), run(6, 2)]);
  assert.match(await behind.go(), /newer/);
  assert.equal(trial.starts.length + behind.starts.length, 0);
});

test('GitHub not answering: tried three times, then the step fails', async () => {
  const twice = github([run(5, 51)], 2);
  await twice.go();
  assert.equal(twice.starts.length, 1);
  assert.equal(twice.pauses.length, 2);
  const never = github([run(5, 51)], 99);
  await assert.rejects(never.go(), /502/);
});

test('bad input is refused', () => {
  assert.throws(() => decide(undefined, 5, NOW), /missing/);
  assert.throws(() => decide([run(5, 51)], NaN, NOW), /missing/);
  assert.throws(() => decide([run(4, 51)], 5, NOW), /not in the list/);
  assert.throws(() => decide([{ id: 5, run_started_at: 'x' }], 5, NOW), /not in the list/);
});
