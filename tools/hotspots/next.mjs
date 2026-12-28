// Starts the next run of the hotspot job, after the wait of the environment "hotspot-wait" (see README.md).
// GitHub's own timetable leaves gaps of many hours, so each run starts the next one.
import { pathToFileURL } from 'node:url';

export const LEAST_MS = 30 * 60_000; // a run younger than this was not made to wait: starting another would go round without end
const TRIES = 3, PAUSE_MS = 20_000;

/**
 * What a run does after its wait: 'start' the next one, leave it to a 'newer' run, or stop because it is too 'early'.
 * runs: as GitHub lists them. Only the newest run goes on, so two lines of runs become one. A newer run that was
 * cancelled or failed does not count: if it did start another, that one is in the list too.
 */
export function decide(runs, id, now) {
  if (!Array.isArray(runs) || !Number.isSafeInteger(id) || !Number.isFinite(now)) throw new TypeError('the list of runs is missing');
  const own = runs.find((r) => r?.id === id);
  const started = Date.parse(own?.run_started_at);
  if (!Number.isFinite(started)) throw new Error('this run is not in the list');
  if (now - started < LEAST_MS) return 'early';
  return runs.some((r) => r.id > id && (r.status !== 'completed' || r.conclusion === 'success')) ? 'newer' : 'start';
}

/** Asks GitHub for the runs, decides, and starts the next run. On another branch than main it only says what it would do. */
export async function next({ env, ask = fetch, now = Date.now(), pause = (ms) => new Promise((done) => { setTimeout(done, ms); }) }) {
  const { GH_TOKEN, GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_REF_NAME } = env;
  const call = async (path, options = {}) => {
    for (let n = 1; ; n++) {
      try {
        const reply = await ask(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/workflows/hotspots.yml/${path}`, {
          ...options, headers: { Accept: 'application/vnd.github+json', ...(GH_TOKEN && { Authorization: `Bearer ${GH_TOKEN}` }) }, signal: AbortSignal.timeout(30_000),
        });
        if (!reply.ok) throw new Error(`GitHub answered ${reply.status}`);
        return reply;
      } catch (err) {
        if (n === TRIES) throw err;
        await pause(PAUSE_MS);
      }
    }
  };
  const list = await (await call(`runs?branch=${encodeURIComponent(GITHUB_REF_NAME)}&per_page=50`)).json();
  const what = decide(list.workflow_runs, Number(GITHUB_RUN_ID), now);
  if (what === 'early') throw new Error('this run did not wait: check the wait timer of the environment "hotspot-wait"');
  if (what === 'newer') return 'A newer run goes on. Nothing to start.';
  if (GITHUB_REF_NAME !== 'main') return 'Trial: on main, the next run would start now.';
  await call('dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
  return 'The next run was started.';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(await next({ env: process.env }));
