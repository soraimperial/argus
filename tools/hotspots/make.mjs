// Asks NASA FIRMS for the hotspots of mainland Portugal and writes the two small files the page reads: hotspots.json and perimeters.json.
// Needs a free FIRMS map key in the environment variable FIRMS_MAP_KEY; the key is never printed or saved.
// Run from the repository root:  node tools/hotspots/make.mjs [folder]
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseStaticSites } from '../../site/js/static-sites.js';
import { parseConcelhos } from '../../site/js/pir.js';
import { SATELLITES, firmsUrl, hotspotFile, perimeterFile, pieces, readTables } from './hotspots.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(`../../regions/portugal/${path}`, import.meta.url), 'utf8'));
const folder = process.argv[2] || 'sources/live';
const DEADLINE = Date.now() + 6 * 60_000; // after this nothing more is asked for: the files are made from what came
const key = (process.env.FIRMS_MAP_KEY || '').trim();
const hide = (s) => String(s).replaceAll(key, '***');

async function table(source, bbox, start) {
  let why = 'no time left';
  for (let attempt = 1; attempt <= 3 && Date.now() < DEADLINE; attempt++) {
    try {
      const res = await fetch(firmsUrl(key, source, bbox, start), { signal: AbortSignal.timeout(45000) });
      const text = await res.text();
      if (res.ok && text.startsWith('latitude,longitude')) return text;
      why = `answer ${res.status}: ${text.slice(0, 120)}`;
    } catch (err) { why = err.message; }
    if (attempt < 3) await new Promise((r) => { setTimeout(r, 5000 * attempt); });
  }
  console.error(hide(`${source} from ${start}: ${why}`));
  return null;
}

function write(name, data) {
  const path = join(folder, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${path}.part`, `${JSON.stringify(data)}\n`);
  renameSync(`${path}.part`, path);
  console.log(`written: ${path}`);
}

async function main() {
  const sites = parseStaticSites(read('static-sites.json')), concelhos = parseConcelhos(read('concelhos.geojson')), { bbox } = read('region.json');
  const now = Date.now(), tables = SATELLITES.map(({ id }) => ({ id, texts: [] }));
  for (const start of pieces(now)) for (const [i, s] of SATELLITES.entries()) tables[i].texts.push(await table(s.source, bbox, start)); // the newest days first
  const got = readTables({ tables, now });
  for (const p of got.problems) console.error(hide(p));
  const hot = hotspotFile({ read: got, sites, concelhos, now }), l = hot.leftOut;
  console.log(`satellites: ${got.satellites.map((s) => `${s.id} ${s.whole ? 'ok' : s.recent ? 'INCOMPLETE' : 'MISSING'}`).join(', ')}`);
  console.log(`hotspots in the last ${hot.hours} hours: ${hot.hotspots.length}${hot.hotspots.length ? `, newest ${new Date(hot.hotspots[0][2] * 1000).toISOString()}` : ''}`);
  console.log(`left out: ${l.knownSites} at known heat sites, ${l.lowConfidence} of low confidence, ${l.outside} outside Portugal, ${l.unreadable} unreadable`);
  write('hotspots.json', hot);
  try { // an error in the outlines must not hold back the hotspots
    const per = perimeterFile({ read: got, sites, concelhos, now }), o = per.leftOut;
    console.log(`perimeters: ${per.fires.length} fires outlined; without outline: ${o.small} too small, ${o.tooLarge} too large, ${o.steady} taken as permanent heat`);
    write('perimeters.json', per);
  } catch (err) { console.error(hide(`perimeters not made: ${err.message}`)); }
}

if (!/^[0-9a-f]{32}$/i.test(key)) {
  console.error('FIRMS_MAP_KEY is not set in this terminal (or is not a FIRMS key).');
  process.exitCode = 1;
} else {
  try { await main(); } catch (err) { console.error(hide(err.message)); process.exitCode = 1; }
}
