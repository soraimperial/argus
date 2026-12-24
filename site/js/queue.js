// Large downloads from one server that answers a single request at a time: asked one after another, never two for the
// same thing, and asked again when the server was busy. Pure: no page, no network.
//
// The rule of the service (Open-Meteo, docs/api-rate-limiting.md): one request at a time for each internet address; at
// most 5 together, waiting ones included; more are refused with 429. A request given up by the page keeps its place
// until the server has answered it. So a download that has started is left to finish, even when nobody waits for it.
const RETRY_WAITS_MS = [5000, 15000, 40000]; // pauses before each new try, longer each time

const pause = (ms, signal) => new Promise((resolve) => {
  if (signal?.aborted) { resolve(); return; }
  const timer = setTimeout(done, ms);
  function done() { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); }
  signal?.addEventListener('abort', done, { once: true });
});

/**
 * Whether an error of net.js may pass by itself: no connection, too many requests (429) or trouble at the server (5xx).
 * Not a timeout: that request still holds its place at the server, and another one would only make the queue longer.
 */
export function mayPass(err) {
  return err?.code === 'NETWORK' || (err?.code === 'HTTP' && (err.status === 429 || err.status >= 500));
}

/** Runs job() and, when it fails for a reason that may pass, runs it again after each of `waits` (ms). Any other error is thrown at once. */
export async function patiently(job, { signal, waits = RETRY_WAITS_MS } = {}) {
  for (let i = 0; ; i++) {
    try { return await job(); } catch (err) {
      if (signal?.aborted || i >= waits.length || !mayPass(err)) throw err;
      await pause(waits[i], signal);
      if (signal?.aborted) throw err;
    }
  }
}

/**
 * A queue: add(key, job, signal) starts job(s) when the one before it has ended, and gives its result. Asking again for a
 * key that waits or runs gives the same result, without a second job. `s` is a signal that is aborted when everyone who
 * asked for that key has left (their own signals aborted); a job nobody waits for any more is not started.
 */
export function createQueue() {
  let last = Promise.resolve();
  const open = new Map(); // key -> { result, ctrl, callers }
  function join(entry, signal) {
    entry.callers += 1;
    const leave = () => { entry.callers -= 1; if (!entry.callers) entry.ctrl.abort(); };
    if (signal?.aborted) leave();
    else signal?.addEventListener('abort', leave, { once: true });
    return entry.result;
  }
  return {
    add(key, job, signal) {
      const same = open.get(key);
      if (same && !same.ctrl.signal.aborted) return join(same, signal);
      const entry = { ctrl: new AbortController(), callers: 0 };
      entry.result = last.then(() => {
        if (entry.ctrl.signal.aborted) throw new Error('nobody waits for this download any more');
        return job(entry.ctrl.signal);
      }).finally(() => { if (open.get(key) === entry) open.delete(key); });
      last = entry.result.catch(() => {});
      open.set(key, entry);
      return join(entry, signal);
    },
  };
}
