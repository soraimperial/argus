// Downloads, for each place in places.json, the daily fire indices of IPMA (MF2 service) and Argus's hourly FWI driven by the
// weather of three models, and saves one <id>.days.json per place (see README.md).
// Usage: node tools/comparison/fetch.mjs <outdir> [--year 2026] [--named-icon]
import fs from 'node:fs';
import path from 'node:path';
import { runFwi, START_VALUES } from '../../site/js/fwi.js';
import { parseHistory, historyUrl } from '../../site/js/fwi-history.js';
import { fireUrl, parseFire } from '../../site/js/mf2.js';

const DAY = 86_400_000;
const args = process.argv.slice(2);
const yearAt = args.indexOf('--year');
const outDir = args.find((a, i) => !a.startsWith('--') && (yearAt < 0 || i !== yearAt + 1));
if (!outDir) { console.error('usage: node tools/comparison/fetch.mjs <outdir> [--year 2026] [--named-icon]'); process.exit(1); }
const year = yearAt >= 0 ? Number(args[yearAt + 1]) : 2026;
// ICON is asked without naming a model by default (the service then uses its own choice, ICON in Portugal), as in the published comparison;
// --named-icon asks for DWD ICON by name, as the page does.
const MODELS = { icon: args.includes('--named-icon') ? 'dwd_icon_seamless' : null, ecmwf: 'ecmwf_ifs025', gfs: 'ncep_gfs_seamless' };
const INDICES = ['ffmc', 'dmc', 'dc', 'isi', 'bui', 'fwi'];
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const timeout = (ms) => AbortSignal.timeout(ms);

async function argusSeries(place, model, start, today) {
  const url = new URL(historyUrl({ lat: Math.round(place.lat * 10) / 10, lon: Math.round(place.lon * 10) / 10 }, start, today + DAY));
  if (model) url.searchParams.set('models', model); else url.searchParams.delete('models');
  const hours = parseHistory(await (await fetch(url, { signal: timeout(60_000) })).json());
  const { rows } = runFwi(hours, { lat: place.lat, lon: place.lon, utcOffset: Math.round(place.lon / 15) }, START_VALUES);
  const byTime = new Map(rows.map((r) => [r.time, r]));
  const rain = new Map();
  for (const h of hours) { const d = Math.floor(h.time / DAY) * DAY; rain.set(d, (rain.get(d) ?? 0) + h.prec); }
  return { byTime, rain };
}

async function ipmaDaily(place, start, today) {
  const refs = [];
  for (let d = today; d >= start; d -= 8 * DAY) refs.push(d); // each answer holds 7 days before, the day and 3 after
  const daily = new Map();
  for (let i = 0; i < refs.length; i += 5) {
    const batch = await Promise.all(refs.slice(i, i + 5).map(async (d) => {
      try { return [d, parseFire(await (await fetch(fireUrl(place.lat, place.lon, d), { signal: timeout(30_000) })).json(), d)]; } catch { return [d, null]; }
    }));
    for (const [d, f] of batch) {
      if (!f) continue;
      f.time.forEach((t, k) => { if (!daily.has(t) || d === today) daily.set(t, Object.fromEntries(INDICES.map((n) => [n, f.values[n][k]]))); });
    }
  }
  return daily;
}

fs.mkdirSync(outDir, { recursive: true });
const places = JSON.parse(fs.readFileSync(new URL('./places.json', import.meta.url), 'utf8'));
const today = Math.floor(Date.now() / DAY) * DAY, start = Date.UTC(year, 0, 1);
for (const place of places) {
  console.log(`${place.name}: IPMA daily values and three models…`);
  const ipma = await ipmaDaily(place, start, today);
  const sets = {};
  for (const [key, model] of Object.entries(MODELS)) sets[key] = await argusSeries(place, model, start, today);
  const pick = (set, t) => Object.fromEntries([12, 15].map((h) => { const r = set.byTime.get(t + h * 3_600_000); return [h, r ? Object.fromEntries(INDICES.map((n) => [n, r[n]])) : null]; }));
  const days = [...ipma.keys()].filter((t) => t <= today).sort((a, b) => a - b).map((t) => ({
    d: iso(t), ipma: ipma.get(t),
    icon: pick(sets.icon, t), ecmwf: pick(sets.ecmwf, t), gfs: pick(sets.gfs, t),
    rain: { icon: sets.icon.rain.get(t) ?? null, ecmwf: sets.ecmwf.rain.get(t) ?? null, gfs: sets.gfs.rain.get(t) ?? null },
  }));
  fs.writeFileSync(path.join(outDir, `${place.id}.days.json`), JSON.stringify({ name: place.name, lat: place.lat, lon: place.lon, days }));
  console.log(`  ${days.length} IPMA days saved`);
}
