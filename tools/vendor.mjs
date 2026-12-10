// Copies the map library from node_modules into site/vendor, so the site loads it from its own address
// (no outside script hosts, which keeps the security policy strict). Run after updating maplibre-gl:
//   npm run vendor
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const src = new URL('../node_modules/maplibre-gl/', import.meta.url);
const dst = new URL('../site/vendor/maplibre/', import.meta.url);
mkdirSync(dst, { recursive: true });
for (const f of ['dist/maplibre-gl-csp.js', 'dist/maplibre-gl-csp-worker.js', 'dist/maplibre-gl.css', 'LICENSE.txt']) {
  copyFileSync(new URL(f, src), new URL(f.replace('dist/', ''), dst));
}
const { version } = JSON.parse(readFileSync(new URL('package.json', src), 'utf8'));
writeFileSync(new URL('VERSION', dst), version + '\n');
console.log(`maplibre-gl ${version} copied to site/vendor/maplibre`);
