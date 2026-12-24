// Downloads single fields of the ECMWF open data and of NCEP's GFS straight into the page: the small index of a forecast hour says where each
// field lies in the large file, and only those bytes are asked for. Nothing is downloaded until a map is asked for.
import { readField } from './grib2.js';
import { NetError } from './net.js';
import { mayPass } from './queue.js';
import { ecmwfField, fieldsOf, LAST_STEP, modelOf, STEP_HOURS } from './synoptic.js';

// Each model: its server, then the copy asked when the server fails or refuses (the cloud copies its owner names).
const SERVERS = {
  ecmwf: ['https://data.ecmwf.int/forecasts', 'https://storage.googleapis.com/ecmwf-open-data'],
  gfs: ['https://noaa-gfs-bdp-pds.s3.amazonaws.com'], // the Google copy of GFS does not let a page read it
};
const HOUR_MS = 3600000, RUN_MS = 12 * HOUR_MS; // the 00 and 12 UTC runs
const READY_MS = 6 * HOUR_MS; // a run is never out earlier than this
const RUNS_TRIED = 4; // the service keeps two to three days
const RUN_KEPT_MS = HOUR_MS; // after this a newer run is looked for
const MAX_INDEX = 500_000, MAX_FIELD = 5_000_000;
const TIMEOUT_MS = 30000, TOGETHER = 2, RETRY_MS = 1500; // bursts of requests are refused by the servers now and then
const KEPT_BYTES = 80_000_000, KEPT_FIELDS = 8; // packed fields are kept for going back in time; unpacked ones take 4 MB each

export function runCandidates(now) {
  if (!Number.isFinite(now)) throw new RangeError('now must be a time in ms');
  const newest = Math.floor((now - READY_MS) / RUN_MS) * RUN_MS;
  return Array.from({ length: RUNS_TRIED }, (_, i) => newest - i * RUN_MS);
}

/** Path of the file of a run (ms) and forecast hour on every server of a model: { data, index }. */
export function filePaths(model, run, step) {
  if (!Object.hasOwn(SERVERS, model)) throw new RangeError('unknown model');
  if (!Number.isInteger(run / RUN_MS) || !Number.isInteger(step / STEP_HOURS) || step < 0 || step > LAST_STEP) throw new RangeError('no such run or forecast hour');
  const iso = new Date(run).toISOString(), day = iso.slice(0, 10).replaceAll('-', ''), hour = iso.slice(11, 13);
  if (model === 'gfs') {
    const data = `gfs.${day}/${hour}/atmos/gfs.t${hour}z.pgrb2.0p25.f${String(step).padStart(3, '0')}`;
    return { data, index: `${data}.idx` };
  }
  const name = `${day}/${hour}z/ifs/0p25/oper/${day}${hour}0000-${step}h-oper-fc`;
  return { data: `${name}.grib2`, index: `${name}.index` };
}

/** The index as a map 'param' or 'param level' -> [first byte, length]. Bad lines make the whole index refused. */
export function parseIndex(text) {
  const out = new Map();
  for (const row of text.split('\n')) {
    if (!row.trim()) continue;
    let r;
    try { r = JSON.parse(row); } catch { throw new Error('the ECMWF index cannot be read'); }
    if (!r || typeof r.param !== 'string' || !Number.isSafeInteger(r._offset) || r._offset < 0 || !Number.isSafeInteger(r._length) || r._length < 1) throw new Error('the ECMWF index cannot be read');
    if (r.levtype === 'sfc') out.set(r.param, [r._offset, r._length]);
    else if (r.levtype === 'pl') out.set(`${r.param} ${r.levelist}`, [r._offset, r._length]);
  }
  if (!out.size) throw new Error('the ECMWF index is empty');
  return out;
}

/** The index of a GFS file: lines "number:first byte:date:variable:level:...". A field ends where the next one starts. */
export function parseGfsIndex(text) {
  const rows = text.split('\n').filter((x) => x.trim()).map((x) => x.split(':')), out = new Map();
  rows.forEach((r, i) => {
    const from = Number(r[1]), to = i + 1 < rows.length ? Number(rows[i + 1][1]) : null;
    if (r.length < 6 || !Number.isSafeInteger(from) || from < 0 || (to !== null && !(to >= from))) throw new Error('the GFS index cannot be read');
    const key = `${r[3]} ${r[4]}`;
    if (to !== null && to > from && !out.has(key)) out.set(key, [from, to - from]);
  });
  if (!out.size) throw new Error('the GFS index is empty');
  return out;
}

// "255-0 mb above ground" is the most unstable air of the lowest layers.
const GFS_FIELDS = { gfs_cape: 'CAPE 255-0 mb above ground', gfs_cin: 'CIN 255-0 mb above ground' };
function indexKey(model, name) {
  if (model === 'gfs') return GFS_FIELDS[name];
  const { param, level } = ecmwfField(name);
  return level ? `${param} ${level}` : param;
}

async function getBytes(url, { range, maxBytes, signal, fetchImpl, timeoutMs = TIMEOUT_MS }) {
  const ctrl = new AbortController(), stop = () => ctrl.abort(signal.reason);
  const timer = setTimeout(() => ctrl.abort(new NetError('TIMEOUT', 'no answer in time')), timeoutMs);
  if (signal) { if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true }); }
  try {
    // "no-store": Chrome's own store holds one request for an address at a time, so several parts of one file would wait for each other or fail.
    const res = await fetchImpl(url, { signal: ctrl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', ...(range && { headers: { Range: `bytes=${range[0]}-${range[0] + range[1] - 1}` } }) });
    if (!res.ok) throw Object.assign(new NetError('HTTP', `server answered ${res.status}`), { status: res.status });
    // Without "206 Partial Content" the whole file would come, over a hundred megabytes.
    if (range && res.status !== 206) { ctrl.abort(); throw new NetError('RANGE', 'the server does not send parts of a file'); }
    if (Number(res.headers.get('content-length')) > maxBytes) { ctrl.abort(); throw new NetError('TOO_LARGE', 'answer too large'); }
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > maxBytes || (range && bytes.length !== range[1])) throw new NetError('TOO_LARGE', 'answer of the wrong size');
    return bytes;
  } catch (err) {
    if (err instanceof NetError) throw err;
    if (ctrl.signal.aborted) throw ctrl.signal.reason instanceof Error ? ctrl.signal.reason : new NetError('ABORTED', 'cancelled');
    throw new NetError('NETWORK', String((err && err.message) || err));
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', stop);
  }
}

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** The source of the maps. It keeps what it has downloaded, up to a limit. */
export function createSource({ fetchImpl = (...a) => globalThis.fetch(...a), now = Date.now, retryMs = RETRY_MS } = {}) {
  const indexes = new Map(), packed = new Map(), open = new Map(), runs = new Map();
  const first = { ecmwf: 0, gfs: 0 }; // the server that answered last is asked first
  const waiting = [];
  let size = 0, running = 0;

  // At most TOGETHER downloads at a time.
  async function turn(job, signal) {
    if (running >= TOGETHER) await new Promise((resolve) => { waiting.push(resolve); });
    else running++;
    try {
      if (signal?.aborted) throw new NetError('ABORTED', 'cancelled');
      return await job();
    } finally {
      const next = waiting.shift();
      if (next) next(); else running--; // the place goes to the next one in line
    }
  }

  /** The bytes from the server of the model, else from its copy; with `again`, both are asked once more after a pause. */
  async function get(model, path, options, again = true) {
    const servers = SERVERS[model];
    let last;
    for (let i = 0; i < servers.length * (again ? 2 : 1); i++) {
      if (i === servers.length) await pause(retryMs);
      const k = (first[model] + (i % servers.length)) % servers.length;
      try {
        const bytes = await turn(() => getBytes(`${servers[k]}/${path}`, { ...options, fetchImpl }), options.signal);
        first[model] = k;
        return bytes;
      } catch (err) {
        if (options.signal?.aborted) throw err;
        if (!(mayPass(err) || err.code === 'TIMEOUT' || err.code === 'RANGE' || err.status === 404)) throw err;
        last = last?.status === 404 ? last : err; // "not there" says more than "no connection"
      }
    }
    throw last;
  }

  async function index(model, theRun, step, signal, again) {
    const path = filePaths(model, theRun, step).index;
    if (!indexes.has(path)) {
      const text = new TextDecoder().decode(await get(model, path, { maxBytes: MAX_INDEX, signal }, again));
      indexes.set(path, model === 'gfs' ? parseGfsIndex(text) : parseIndex(text));
    }
    return indexes.get(path);
  }

  /** The newest complete run of a model. At ECMWF a missing file comes without the header a browser asks for, so it looks like "no connection". */
  async function newestRun(model, signal) {
    const kept = runs.get(model);
    if (kept && now() - kept.at < RUN_KEPT_MS) return kept.run;
    let last;
    for (const run of runCandidates(now())) {
      try {
        await index(model, run, LAST_STEP, signal, false);
        runs.set(model, { run, at: now() });
        return run;
      } catch (err) {
        if (signal?.aborted || !(mayPass(err) || err.status === 404)) throw err;
        last = err;
      }
    }
    if (kept) return kept.run; // no newer one can be seen now: the known run still serves
    throw last;
  }

  async function field(model, theRun, step, name, signal) {
    const path = filePaths(model, theRun, step).data, key = `${path} ${name}`;
    let f = open.get(key);
    if (!f) {
      let bytes = packed.get(key);
      if (!bytes) {
        const range = (await index(model, theRun, step, signal)).get(indexKey(model, name));
        if (!range) throw new Error(`there is no ${name} for this hour`);
        if (range[1] > MAX_FIELD) throw new NetError('TOO_LARGE', 'field too large');
        bytes = await get(model, path, { range, maxBytes: MAX_FIELD, signal });
        if (!packed.has(key)) { packed.set(key, bytes); size += bytes.length; }
        for (const [k, b] of packed) { if (size <= KEPT_BYTES) break; packed.delete(k); size -= b.length; }
      }
      f = readField(bytes);
      open.set(key, f);
      while (open.size > KEPT_FIELDS) open.delete(open.keys().next().value);
    }
    return f;
  }

  return {
    newestRun,
    /** The fields of a map: { name: field }. */
    async load(id, theRun, step, signal) {
      const names = fieldsOf(id), model = modelOf(id);
      await index(model, theRun, step, signal); // once, before the fields ask for it together
      const got = await Promise.all(names.map((n) => field(model, theRun, step, n, signal)));
      return Object.fromEntries(names.map((n, i) => [n, got[i]]));
    },
    /** What is kept in memory (for the tests). */
    kept: () => ({ packed: packed.size, bytes: size, open: open.size }),
  };
}
