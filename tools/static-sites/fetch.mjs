// Downloads one year of archived VIIRS hotspots (NASA FIRMS, standard processing) for mainland Portugal, in pieces of 5 days.
// The archive, unlike the near-real-time file, says what kind of heat source each hotspot is (column `type`).
// Needs a free FIRMS map key in the environment variable FIRMS_MAP_KEY; the key is never printed or saved.
// Run from the repository root:  node tools/static-sites/fetch.mjs [folder] [--list]
// Pieces already in the folder are not asked for again, so it can be stopped and started. --list only shows the pieces.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FIRST = '2025-10-01', LAST = '2026-09-30', DAYS = 5;
const SOURCES = ['VIIRS_NOAA20_SP', 'VIIRS_NOAA21_SP'];
const BBOX = JSON.parse(readFileSync(new URL('../../regions/portugal/region.json', import.meta.url), 'utf8')).bbox;

const args = process.argv.slice(2), list = args.includes('--list');
const folder = args.find((a) => !a.startsWith('--')) || 'sources/firms-archive';
const key = (process.env.FIRMS_MAP_KEY || '').trim();

const pieces = [];
for (const source of SOURCES) {
  for (let t = Date.parse(FIRST); t <= Date.parse(LAST); t += DAYS * 86400000) {
    const days = Math.min(DAYS, (Date.parse(LAST) - t) / 86400000 + 1);
    const start = new Date(t).toISOString().slice(0, 10);
    pieces.push({ source, start, days, file: join(folder, `${source}-${start}.csv`) });
  }
}

async function get(p) {
  const res = await fetch(`https://firms.modaps.eosdis.nasa.gov/api/area/csv/${key}/${p.source}/${BBOX.join(',')}/${p.days}/${p.start}`, { signal: AbortSignal.timeout(60000) });
  const text = await res.text();
  if (!res.ok || !text.startsWith('latitude,longitude')) throw new Error(`answer ${res.status}: ${text.slice(0, 120).replaceAll(key, '***')}`);
  return text;
}

if (list) {
  for (const p of pieces) console.log(p.source, p.start, `${p.days} days`);
  console.log(`${pieces.length} pieces`);
} else if (!/^[0-9a-f]{32}$/i.test(key)) {
  console.error('FIRMS_MAP_KEY is not set in this terminal (or is not a FIRMS key).');
  process.exitCode = 1;
} else {
  mkdirSync(folder, { recursive: true });
  let hotspots = 0, failed = 0;
  for (const [i, p] of pieces.entries()) {
    if (existsSync(p.file)) continue;
    let text = null, why = '';
    for (let attempt = 1; attempt <= 3 && text === null; attempt++) {
      try { text = await get(p); } catch (err) {
        why = String(err.message).replaceAll(key, '***');
        await new Promise((r) => { setTimeout(r, 3000 * attempt); });
      }
    }
    if (text === null) { failed += 1; console.error(`${p.source} ${p.start}: ${why}`); if (failed >= 5) break; continue; }
    writeFileSync(`${p.file}.part`, text);
    renameSync(`${p.file}.part`, p.file);
    const n = text.trim().split('\n').length - 1;
    hotspots += n;
    console.log(`${i + 1}/${pieces.length} ${p.source} ${p.start}: ${n} hotspots`);
  }
  console.log(failed ? `${failed} pieces failed: run the same command again` : `done: ${hotspots} new hotspots in ${folder}`);
  if (failed) process.exitCode = 1;
}
