// Asks NASA FIRMS for the newest hotspots of mainland Portugal and writes the small file the page reads.
// Needs a free FIRMS map key in the environment variable FIRMS_MAP_KEY; the key is never printed or saved.
// Run from the repository root:  node tools/hotspots/make.mjs [file]
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseStaticSites } from '../../site/js/static-sites.js';
import { parseConcelhos } from '../../site/js/pir.js';
import { buildFile, firmsUrl, SATELLITES } from './hotspots.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(`../../regions/portugal/${path}`, import.meta.url), 'utf8'));
const out = process.argv[2] || 'sources/hotspots.json';
const key = (process.env.FIRMS_MAP_KEY || '').trim();
const hide = (s) => String(s).replaceAll(key, '***');

async function table(source, bbox) {
  let why = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(firmsUrl(key, source, bbox), { signal: AbortSignal.timeout(45000) });
      const text = await res.text();
      if (res.ok && text.startsWith('latitude,longitude')) return text;
      why = `answer ${res.status}: ${text.slice(0, 120)}`;
    } catch (err) { why = err.message; }
    if (attempt < 3) await new Promise((r) => { setTimeout(r, 5000 * attempt); });
  }
  console.error(hide(`${source}: ${why}`));
  return null;
}

async function main() {
  const sites = parseStaticSites(read('static-sites.json')), concelhos = parseConcelhos(read('concelhos.geojson')), { bbox } = read('region.json');
  const tables = [];
  for (const s of SATELLITES) tables.push({ id: s.id, text: await table(s.source, bbox) });
  const { file, problems } = buildFile({ tables, sites, concelhos, now: Date.now() });
  for (const p of problems) console.error(hide(p));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(`${out}.part`, `${JSON.stringify(file)}\n`);
  renameSync(`${out}.part`, out);
  const l = file.leftOut;
  console.log(`satellites: ${file.satellites.map((s) => `${s.id} ${s.ok ? 'ok' : 'MISSING'}`).join(', ')}`);
  console.log(`hotspots in the last ${file.hours} hours: ${file.hotspots.length}`);
  if (file.hotspots.length) console.log(`newest: ${new Date(file.hotspots[0][2] * 1000).toISOString()}`);
  console.log(`left out: ${l.knownSites} at known heat sites, ${l.lowConfidence} of low confidence, ${l.outside} outside Portugal, ${l.unreadable} unreadable`);
  console.log(`written: ${out}`);
}

if (!/^[0-9a-f]{32}$/i.test(key)) {
  console.error('FIRMS_MAP_KEY is not set in this terminal (or is not a FIRMS key).');
  process.exitCode = 1;
} else {
  try { await main(); } catch (err) { console.error(hide(err.message)); process.exitCode = 1; }
}
