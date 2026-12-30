import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runFwi } from '../site/js/fwi.js';
import { askFireWeather, getFireWeather, historyUrl, parseHistory, seasonStart, squareOf } from '../site/js/fwi-history.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;

// Made-up weather that depends only on the time, with some rain, answered like Open-Meteo.
function answer(url) {
  const q = new URL(url).searchParams;
  const from = Date.parse(q.get('start_date')), to = Date.parse(q.get('end_date')) + DAY;
  const time = [];
  for (let t = from; t < to; t += HOUR) time.push(t / 1000);
  const clock = (t) => (t / 3600) % 24;
  return { hourly: {
    time,
    temperature_2m: time.map((t) => 15 + 8 * Math.sin((clock(t) - 9) / 24 * 2 * Math.PI)),
    relative_humidity_2m: time.map((t) => 60 - 25 * Math.sin((clock(t) - 9) / 24 * 2 * Math.PI)),
    wind_speed_10m: time.map((t) => 5 + clock(t) % 7),
    precipitation: time.map((t) => (t % (11 * 86400) < 4 * 3600 ? 1.3 : 0)),
  } };
}
const server = (asked) => async (url) => { asked.push(url); return new Response(JSON.stringify(answer(url))); };
function memory() {
  const map = new Map();
  return { map, load: (k, fallback) => (map.has(k) ? JSON.parse(map.get(k)) : fallback), save: (k, v) => map.set(k, JSON.stringify(v)), remove: (k) => map.delete(k) };
}

test('nearby points share one square, the season starts in winter', () => {
  assert.deepEqual(squareOf(39.804, -8.104), { lat: 39.8, lon: -8.1 });
  assert.deepEqual(squareOf(39.8, -8.09), squareOf(39.83, -8.13));
  assert.ok(Object.is(squareOf(0, -0.04).lon, 0));
  assert.equal(seasonStart(39.8, Date.UTC(2026, 11, 13)), Date.UTC(2025, 0, 1));
  assert.equal(seasonStart(-33, Date.UTC(2026, 11, 13)), Date.UTC(2025, 6, 1));
  assert.equal(seasonStart(-33, Date.UTC(2026, 2, 1)), Date.UTC(2024, 6, 1));
  assert.throws(() => squareOf(99, 0));
});

test('a later visit downloads only the new days and gives the same values', async () => {
  const asked = [], store = memory();
  const first = await getFireWeather(39.8, -8.1, { now: Date.UTC(2026, 6, 1, 15), fetchImpl: server(asked), store });
  assert.equal(first.from, Date.UTC(2025, 0, 1));
  const later = await getFireWeather(39.81, -8.08, { now: Date.UTC(2026, 6, 9, 15), fetchImpl: server(asked), store });
  assert.equal(later.from, Date.UTC(2026, 5, 30));
  assert.match(asked[1], /start_date=2026-06-30&end_date=2026-07-11/);

  const fresh = await getFireWeather(39.8, -8.1, { now: Date.UTC(2026, 6, 9, 15), fetchImpl: server([]), store: memory() });
  assert.deepEqual(later.rows, fresh.rows);
  assert.equal(later.rows[0].time, Date.UTC(2026, 6, 8));
});

test('saved values that do not fit are ignored', async () => {
  const store = memory(), options = { now: Date.UTC(2026, 6, 1, 15), fetchImpl: server([]), store };
  await getFireWeather(39.8, -8.1, options);
  const [key] = store.map.keys();
  const good = JSON.parse(store.map.get(key));
  for (const bad of [null, 'x', { ...good, version: 0 }, { ...good, season: Date.UTC(2026, 0, 1) }, { ...good, season: 'x' }, { ...good, season: good.season - 1 }, { ...good, until: good.until + 1 },
    { ...good, until: Date.UTC(2027, 0, 1) }, { ...good, state: { ...good.state, deep: -1 } }]) {
    store.map.set(key, JSON.stringify(bad));
    assert.equal((await getFireWeather(39.8, -8.1, options)).from, Date.UTC(2025, 0, 1));
  }
});

test('the Drought Code goes on over New Year, with a saved count and without one', async () => {
  const store = memory(), asked = [];
  const dry = async (url) => { asked.push(url); const a = answer(url); a.hourly.precipitation.fill(0); return new Response(JSON.stringify(a)); };
  const old = await getFireWeather(37.2, -7.8, { now: Date.UTC(2026, 11, 30, 15), fetchImpl: dry, store });
  const next = await getFireWeather(37.2, -7.8, { now: Date.UTC(2027, 0, 3, 15), fetchImpl: dry, store });
  assert.match(asked[1], /start_date=2026-12-29/); // only the new days
  assert.ok(next.rows[0].dc >= old.rows[0].dc && old.rows[0].dc > 1000);
  const fresh = await getFireWeather(37.2, -7.8, { now: Date.UTC(2027, 0, 3, 15), fetchImpl: dry, store: memory() });
  assert.equal(fresh.from, Date.UTC(2026, 0, 1));
  assert.ok(fresh.rows[0].dc > 500, 'a year without rain is not forgotten on 1 January');
});

test('a run split in two equals one run, rain included', () => {
  const hours = parseHistory(answer(historyUrl({ lat: 39.8, lon: -8.1 }, Date.UTC(2026, 0, 1), Date.UTC(2026, 1, 1))));
  const place = { lat: 39.8, lon: -8.1 };
  const whole = runFwi(hours, place).rows;
  for (const cut of [1, 26, 265, 500]) {
    const second = runFwi(hours.slice(cut), place, runFwi(hours.slice(0, cut), place).state).rows;
    assert.deepEqual(second, whole.slice(cut), `cut at ${cut}`);
  }
});

test('bad weather answers', async () => {
  const good = answer(historyUrl({ lat: 39.8, lon: -8.1 }, Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 10)));
  const change = (fn) => { const j = structuredClone(good); fn(j.hourly); return j; };
  assert.throws(() => parseHistory({}));
  assert.throws(() => parseHistory(change((h) => { delete h.precipitation; })));
  assert.throws(() => parseHistory(change((h) => { h.time.splice(5, 1); h.temperature_2m.pop(); h.relative_humidity_2m.pop(); h.wind_speed_10m.pop(); h.precipitation.pop(); })), /skips/);
  assert.throws(() => parseHistory(change((h) => { h.precipitation.fill(null, 10, 40); })), /missing hours/);
  const oneGap = parseHistory(change((h) => { h.precipitation[0] = 0; h.temperature_2m[7] = 999; }));
  assert.equal(oneGap[7].temp, oneGap[6].temp);
  const cut = parseHistory(change((h) => { h.wind_speed_10m.fill(null, h.time.length - 30); }));
  assert.equal(cut.length, good.hourly.time.length - 30);
  await assert.rejects(getFireWeather(39.8, -8.1, { now: Date.UTC(2026, 6, 1), fetchImpl: async () => new Response(JSON.stringify(good)), store: memory() }), /cover/);
});

test('the weather model is always named in the request and each model keeps its own saved state', async () => {
  assert.equal(new URL(historyUrl({ lat: 39.8, lon: -8.1 }, Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 3))).searchParams.get('models'), 'dwd_icon_seamless');
  assert.equal(new URL(historyUrl({ lat: 39.8, lon: -8.1 }, Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 3), 'ecmwf_ifs025')).searchParams.get('models'), 'ecmwf_ifs025');
  assert.throws(() => historyUrl({ lat: 39.8, lon: -8.1 }, Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 3), 'best_match'), RangeError);
  const asked = [], store = memory();
  const now = Date.UTC(2026, 6, 1, 15);
  await getFireWeather(39.8, -8.1, { now, fetchImpl: server(asked), store });
  await getFireWeather(39.8, -8.1, { now, fetchImpl: server(asked), store, model: 'ecmwf_ifs025' });
  assert.match(asked[1], /models=ecmwf_ifs025/);
  assert.match(asked[1], /start_date=2025-01-01/); // not the days saved for ICON
  assert.equal([...store.map.keys()].length, 2);
  await assert.rejects(getFireWeather(39.8, -8.1, { now, fetchImpl: server([]), store, model: 'nope' }), RangeError);
});

test('an entry saved in the older form (no model in the key) is removed when the new one is written', async () => {
  const store = memory();
  store.save('fwi.39.8,-8.1', { version: 1 });
  store.save('fwi.38.7,-9.1', { version: 1 }); // another place: not touched
  await getFireWeather(39.8, -8.1, { now: Date.UTC(2026, 6, 1, 15), fetchImpl: server([]), store });
  assert.equal(store.map.has('fwi.39.8,-8.1'), false);
  assert.equal(store.map.has('fwi.38.7,-9.1'), true);
  assert.equal(store.map.has('fwi.dwd_icon_seamless.39.8,-8.1'), true);
});

test('the season comes from the history server, the days after a saved state from the quick one', async () => {
  const asked = [], store = memory();
  for (const now of [Date.UTC(2026, 6, 1, 15), Date.UTC(2026, 6, 9, 15), Date.UTC(2026, 11, 1, 15)]) await getFireWeather(39.8, -8.1, { now, fetchImpl: server(asked), store });
  assert.deepEqual(asked.map((u) => new URL(u).host), ['historical-forecast-api.open-meteo.com', 'api.open-meteo.com', 'historical-forecast-api.open-meteo.com']);
  const limit = Date.UTC(2026, 11, 23), DAYS = 86400000, host = (days) => new URL(historyUrl({ lat: 39.8, lon: -8.1 }, limit - days * DAYS, limit, undefined, limit)).host;
  assert.equal(host(85), 'api.open-meteo.com');
  assert.equal(host(86), 'historical-forecast-api.open-meteo.com');
});

test('a run joins the download started by the click, and finds it saved afterwards', async () => {
  const store = memory(), now = Date.UTC(2026, 6, 1, 15), click = new AbortController(), asked = [];
  const slow = async (url) => { asked.push(url); await new Promise((r) => { setTimeout(r, 10); }); return new Response(JSON.stringify(answer(url))); };
  const o = { now, store, fetchImpl: slow };
  const early = askFireWeather(37.27, -7.85, { ...o, signal: click.signal });
  const run = askFireWeather(37.27, -7.85, o);
  assert.deepEqual((await run).rows, (await early).rows);
  assert.equal(asked.length, 1);
  const again = await askFireWeather(37.27, -7.85, o);
  assert.match(asked[1], /start_date=2026-06-30/); // only the days that may still change
  assert.deepEqual(again.rows.at(-1), (await run).rows.at(-1));
});

test('the page never has two downloads of the season at once, and never gives up one that has started', async () => {
  const store = memory(), now = Date.UTC(2026, 6, 1, 15), ctrl = new AbortController();
  let together = 0, most = 0, stopped = 0;
  const asked = [];
  const slow = async (url, { signal }) => {
    asked.push(url); together += 1; most = Math.max(most, together);
    signal.addEventListener('abort', () => { stopped += 1; });
    await new Promise((r) => { setTimeout(r, 15); });
    together -= 1;
    return new Response(JSON.stringify(answer(url)));
  };
  const o = { now, store, fetchImpl: slow };
  const first = askFireWeather(39.8, -8.1, { ...o, signal: ctrl.signal });
  const waiting = askFireWeather(39.8, -8.1, { ...o, signal: ctrl.signal, model: 'ecmwf_ifs025' });
  setTimeout(() => ctrl.abort(), 5); // another place is clicked
  const elsewhere = [askFireWeather(41, -8, o), askFireWeather(41.02, -7.99, o)]; // two points of one square
  await assert.rejects(waiting);
  await first;
  const [a, b] = await Promise.all(elsewhere);
  assert.deepEqual(a.rows, b.rows);
  assert.deepEqual([most, stopped, asked.length], [1, 0, 2]);
  assert.equal(store.map.has('fwi.dwd_icon_seamless.39.8,-8.1'), true, 'the place left behind is saved for a return');
});

test('a refusal (429) is asked again until the server answers', async () => {
  const now = Date.UTC(2026, 6, 1, 15);
  let n = 0;
  const busy = async (url) => { n += 1; return n < 3 ? new Response('{}', { status: 429 }) : new Response(JSON.stringify(answer(url))); };
  assert.ok((await askFireWeather(39.8, -8.1, { now, store: memory(), fetchImpl: busy, waits: [1, 1] })).rows.length);
  assert.equal(n, 3);
});
