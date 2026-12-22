// The weather desk access checks: parsing of answers and what is reported for good and bad ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hourlySummary, firstIndexRecord, weatherChecks, runWeatherChecks } from '../tools/probe/weather-checks.js';

test('an hourly answer is summarised, errors and odd shapes are reasons, not crashes', () => {
  const ok = { hourly: { time: [1, 2], a: [1, null], b: [null, null] } };
  assert.deepEqual(hourlySummary(ok), { keys: ['a', 'b'], filled: { a: 1, b: 0 }, reason: null });
  assert.equal(hourlySummary({ error: true, reason: 'bad model' }).reason, 'bad model');
  for (const bad of [null, 5, 'x', {}, { hourly: 3 }]) assert.ok(hourlySummary(bad).reason, String(bad));
  assert.deepEqual(hourlySummary({ hourly: { time: [1], a: 'x' } }).filled, { a: 0 });
});

test('the first record of an index file gives the byte range; anything else gives null', () => {
  assert.deepEqual(firstIndexRecord('\n{"param":"2t","_offset":0,"_length":1200}\n{"_offset":1200,"_length":9}'), { offset: 0, length: 1200 });
  for (const bad of ['', '\n\n', 'not json', '{"_offset":"0","_length":5}', '{"_offset":0,"_length":0}', '{"_offset":-1}', null, 7]) {
    assert.equal(firstIndexRecord(bad), null, String(bad));
  }
});

test('the addresses use yesterday 00 UTC for ECMWF files and ask for the four upper-air variables', () => {
  const c = weatherChecks(Date.UTC(2026, 11, 22, 15));
  assert.match(c.indexUrl, /\/20261221\/00z\/ifs\/0p25\/oper\/20261221000000-24h-oper-fc\.index$/);
  assert.match(c.gribUrl, /\.grib2$/);
  assert.equal(c.pressure.length, 4);
  assert.ok(c.pressure.every((p) => p.url.includes('temperature_850hPa') && p.url.includes('geopotential_height_500hPa')));
});

test('good answers pass and failures are reported with their reason', async () => {
  const hourly = (keys) => JSON.stringify({ hourly: { time: [1, 2], ...Object.fromEntries(keys.map((k) => [k, [1, 2]])) } });
  const check = async (url, init) => {
    if (url.includes('api.open-meteo.com/v1/forecast') && url.includes('models=ecmwf_ifs&')) return { ok: true, status: 200, ms: 5, text: hourly(['temperature_850hPa', 'dew_point_850hPa', 'geopotential_height_500hPa', 'wind_speed_500hPa']) };
    if (url.includes('api.open-meteo.com/v1/forecast')) return { ok: false, status: 400, ms: 5, text: JSON.stringify({ error: true, reason: 'unknown model' }) };
    if (url.includes('air-quality-api')) return { ok: true, status: 200, ms: 4, text: hourly(['pm10', 'pm2_5']) };
    if (url.includes('hourly=temperature_2m')) return { ok: true, status: 200, ms: 6, text: hourly(['temperature_2m', 'temperature_2m_member01', 'temperature_2m_member02']) };
    if (url.includes('ensemble-api')) return { ok: false, status: 400, ms: 6, text: JSON.stringify({ error: true, reason: 'no such variable' }) };
    if (url.endsWith('oper-fc.index')) return { ok: true, status: 200, ms: 7, text: '{"_offset":0,"_length":100}' };
    if (url.endsWith('.grib2')) return { ok: true, status: init?.headers?.Range === 'bytes=0-99' ? 206 : 200, ms: 8, text: '' };
    return { ok: false, ms: 9, why: 'server answers, but the page may not read it (CORS)' };
  };
  const rows = await runWeatherChecks(check, Date.UTC(2026, 11, 22));
  const by = (part) => rows.find((r) => r.id.includes(part));
  assert.equal(rows.find((r) => r.id.endsWith(', ecmwf_ifs')).ok, true);
  assert.equal(by('ecmwf_ifs025').ok, false);
  assert.match(by('ecmwf_ifs025').notes[0], /unknown model/);
  assert.equal(by('ensemble members').ok, true);
  assert.equal(by('air quality').ok, false);
  assert.match(by('air quality').notes[0], /carbon_monoxide/);
  assert.equal(by('ensemble, pressure').ok, false);
  assert.equal(by('index file').ok, true);
  assert.equal(by('byte range').ok, true);
  assert.equal(by('ensemble index').ok, false);
  assert.match(by('ensemble index').notes[0], /CORS/);
});

test('without a readable index no byte range is tried', async () => {
  let ranged = false;
  const check = async (url, init) => { if (init?.headers) ranged = true; return { ok: false, ms: 1, why: 'server not reachable' }; };
  const rows = await runWeatherChecks(check, Date.UTC(2026, 11, 22));
  assert.equal(ranged, false);
  assert.equal(rows.find((r) => r.id.includes('byte range')).ok, false);
  assert.ok(rows.every((r) => r.notes.length > 0));
});

test('the AROME-PT check tries the newest run, then the one before, and reports why it fails', async () => {
  const stamp = (ms) => new Date(ms).toISOString().slice(0, 16);
  const now = Date.UTC(2026, 11, 22, 15);
  const good = (run) => JSON.stringify({ data: Array.from({ length: 48 }, (_, k) => ({ datetime: stamp(run + k * 3600000), 'arome.2m.temperature.continent': 12 })) });
  const asked = [];
  const only = (run) => async (url) => {
    if (!url.includes('mf2.ipma.pt')) return { ok: false, ms: 1, why: 'skipped' };
    const ref = new URL(url).searchParams.get('reference_time');
    if (!url.includes('arome')) return { ok: true, status: 200, ms: 4, text: '{}' }; // the fire-index request goes to the same host
    asked.push(ref);
    return ref === new Date(run).toISOString().slice(0, 19) ? { ok: true, status: 200, ms: 4, text: good(run) } : { ok: true, status: 200, ms: 4, text: '{"data":[]}' };
  };
  const row = async (check) => (await runWeatherChecks(check, now)).find((r) => r.id.includes('AROME-PT'));
  const older = await row(only(Date.UTC(2026, 11, 22, 0)));
  assert.equal(older.ok, true);
  assert.match(older.notes[0], /00 UTC run: 48 of 48/);
  assert.deepEqual(asked, ['2026-12-22T12:00:00', '2026-12-22T00:00:00']);
  const none = await row(only(Date.UTC(2026, 11, 20, 0)));
  assert.equal(none.ok, false);
  assert.match(none.notes[0], /too few hours/);
  const down = await row(async () => ({ ok: false, ms: 2, why: 'server not reachable' }));
  assert.equal(down.ok, false);
  assert.match(down.notes[0], /not reachable/);
});

test('the air quality check passes when all three variables have values', async () => {
  const check = async (url) => (url.includes('air-quality-api')
    ? { ok: true, status: 200, ms: 3, text: JSON.stringify({ hourly: { time: [1], pm10: [5], pm2_5: [3], carbon_monoxide: [120] } }) }
    : { ok: false, ms: 1, why: 'skipped' });
  const row = (await runWeatherChecks(check, Date.UTC(2026, 11, 22))).find((r) => r.id.includes('air quality'));
  assert.equal(row.ok, true);
  assert.match(row.notes[0], /all 3 variables/);
});

test('the convection check needs CAPE from every model and names the empty series', async () => {
  const hourly = (filled) => JSON.stringify({ hourly: { time: [1, 2], ...Object.fromEntries(Object.entries(filled).map(([k, v]) => [k, v ? [1, 2] : [null, null]])) } });
  const asked = (filled) => async (url) => (url.includes('cloud_cover_low')
    ? { ok: true, status: 200, ms: 3, text: hourly(filled) }
    : { ok: false, ms: 1, why: 'skipped' });
  const row = async (filled) => (await runWeatherChecks(asked(filled), Date.UTC(2026, 11, 22))).find((r) => r.id.includes('convection'));
  const good = await row({ cape_ecmwf_ifs025: 1, cape_ncep_gfs_seamless: 1, cape_dwd_icon_seamless: 1, lifted_index_ecmwf_ifs025: 0 });
  assert.equal(good.ok, true);
  assert.match(good.notes[0], /lifted_index_ecmwf_ifs025/);
  assert.match(good.notes[0], /C-Haines inputs missing for: ecmwf_ifs025, ncep_gfs_seamless, dwd_icon_seamless/);
  const full = await row({ cape_ecmwf_ifs025: 1, cape_ncep_gfs_seamless: 1, cape_dwd_icon_seamless: 1, ...Object.fromEntries(['ecmwf_ifs025', 'ncep_gfs_seamless', 'dwd_icon_seamless'].flatMap((m) => ['temperature_850hPa', 'temperature_700hPa', 'dew_point_850hPa'].map((v) => [`${v}_${m}`, 1]))) });
  assert.match(full.notes[0], /C-Haines inputs for all 3 models/);
  const bad = await row({ cape_ecmwf_ifs025: 1, cape_ncep_gfs_seamless: 1, cape_dwd_icon_seamless: 0 });
  assert.equal(bad.ok, false);
  assert.match(bad.notes[0], /dwd_icon_seamless/);
  const err = (await runWeatherChecks(async (url) => (url.includes('cloud_cover_low') ? { ok: false, status: 400, ms: 2, text: JSON.stringify({ error: true, reason: 'bad variable' }) } : { ok: false, ms: 1, why: 'skipped' }), Date.UTC(2026, 11, 22))).find((r) => r.id.includes('convection'));
  assert.equal(err.ok, false);
  assert.match(err.notes[0], /bad variable/);
});

test('the HDW check passes when every model gives a series and lists the levels each one has', async () => {
  const models = ['ecmwf_ifs025', 'ncep_gfs_seamless', 'dwd_icon_seamless'];
  const levels = { ecmwf_ifs025: [1000, 925, 850], ncep_gfs_seamless: [1000, 975, 950, 925, 900, 850], dwd_icon_seamless: [1000, 975, 950, 925, 900, 850] };
  const answer = (skip = []) => {
    const hourly = { time: [1767225600, 1767229200] };
    for (const m of models) {
      if (skip.includes(m)) continue;
      Object.assign(hourly, { [`surface_pressure_${m}`]: [1000, 1000], [`temperature_2m_${m}`]: [30, 30], [`dew_point_2m_${m}`]: [10, 10], [`wind_speed_10m_${m}`]: [3, 3] });
      for (const p of [1000, 975, 950, 925, 900, 850]) {
        const has = levels[m].includes(p);
        Object.assign(hourly, { [`temperature_${p}hPa_${m}`]: has ? [25, 25] : [null, null], [`dew_point_${p}hPa_${m}`]: has ? [5, 5] : [null, null], [`wind_speed_${p}hPa_${m}`]: has ? [8, 8] : [null, null] });
      }
    }
    return JSON.stringify({ hourly });
  };
  const row = async (text, status = 200) => (await runWeatherChecks(async (url) => (url.includes('surface_pressure') ? { ok: status === 200, status, ms: 3, text } : { ok: false, ms: 1, why: 'skipped' }), Date.UTC(2026, 11, 22))).find((r) => r.id.includes('HDW'));
  const good = await row(answer());
  assert.equal(good.ok, true);
  assert.match(good.notes[0], /ecmwf_ifs025 1000\/925\/850/);
  assert.match(good.notes[0], /dwd_icon_seamless 1000\/975\/950\/925\/900\/850/);
  const partial = await row(answer(['ncep_gfs_seamless']));
  assert.equal(partial.ok, false);
  assert.match(partial.notes[0], /no HDW for: ncep_gfs_seamless/);
  const err = await row(JSON.stringify({ error: true, reason: 'bad variable' }), 400);
  assert.equal(err.ok, false);
  assert.match(err.notes[0], /bad variable/);
  const down = (await runWeatherChecks(async () => ({ ok: false, ms: 1, why: 'server not reachable' }), Date.UTC(2026, 11, 22))).find((r) => r.id.includes('HDW'));
  assert.equal(down.ok, false);
  assert.match(down.notes[0], /not reachable/);
});

test('the PIR check reads IPMA\'s file and reports the date and the number of municipalities', async () => {
  const good = JSON.stringify({ dataPrev: '2026-12-22', dataRun: '2026-12-21', local: { 1001: { data: { rcm: 1 }, dico: '1001' }, 1106: { data: { rcm: 2 }, dico: '1106' } } });
  const row = async (res) => (await runWeatherChecks(async (url) => (url.includes('rcm-d0') ? res : { ok: false, ms: 1, why: 'skipped' }), Date.UTC(2026, 11, 22))).find((r) => r.id.includes('PIR'));
  const ok = await row({ ok: true, status: 200, ms: 3, text: good });
  assert.equal(ok.ok, true);
  assert.match(ok.notes[0], /2 municipalities with a class for 2026-12-22/);
  const bad = await row({ ok: true, status: 200, ms: 3, text: '{"dataPrev":"x","local":{}}' });
  assert.equal(bad.ok, false);
  const down = await row({ ok: false, ms: 1, why: 'server not reachable' });
  assert.equal(down.ok, false);
  assert.match(down.notes[0], /not reachable/);
});
