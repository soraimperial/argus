// Makes regions/portugal/static-sites.json from the hotspot archive downloaded by fetch.mjs.
// Run from the repository root:  node tools/static-sites/build.mjs [folder]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findSites } from './find-sites.mjs';
import { parseStaticSites } from '../../site/js/static-sites.js';
import { pointInPolygon } from '../../site/js/alpha-shape.js';

const folder = process.argv[2] || 'sources/firms-archive';
const spots = [], dates = [];
for (const file of readdirSync(folder).filter((f) => /^VIIRS_.*\.csv$/.test(f))) {
  const [head, ...lines] = readFileSync(join(folder, file), 'utf8').trim().split(/\r?\n/);
  const col = Object.fromEntries(head.split(',').map((name, i) => [name, i]));
  for (const need of ['latitude', 'longitude', 'acq_date', 'confidence', 'type']) if (!(need in col)) throw new Error(`${file} has no column ${need}`);
  for (const line of lines) {
    const v = line.split(',');
    spots.push({ lon: Number(v[col.longitude]), lat: Number(v[col.latitude]), date: v[col.acq_date], confidence: v[col.confidence], type: v[col.type] });
    dates.push(v[col.acq_date]);
  }
}
dates.sort();
const confirmed = JSON.parse(readFileSync(new URL('./confirmed.json', import.meta.url), 'utf8')).places;
const towns = JSON.parse(readFileSync('regions/portugal/concelhos.geojson', 'utf8')).features;
const placeOf = (s) => towns.find((t) => t.geometry.coordinates.some((poly) => pointInPolygon(poly, s.lon, s.lat)))?.properties.name ?? 'outside mainland Portugal';
const data = {
  format: 'argus-static-sites', version: 1, name: 'Permanent heat sources seen by VIIRS, mainland Portugal and surroundings',
  source: 'Computed from NASA FIRMS VIIRS 375 m active fires, NOAA-20 and NOAA-21, standard processing (column type: 2 other static land source, 3 offshore), by tools/static-sites; kinds, and places the archive labels as vegetation, from satellite imagery.',
  period: [dates[0], dates.at(-1)],
  sites: findSites(spots, confirmed).map((s) => ({ ...s, place: placeOf(s) })),
};
parseStaticSites(data);
writeFileSync('regions/portugal/static-sites.json', `${JSON.stringify(data, null, 2)}\n`);
console.log(`${spots.length} hotspots, ${data.sites.length} sites`);
console.table(data.sites);
