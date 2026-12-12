// Data access check for Argus layers. Writes results with textContent only.
import { checkLayer } from '../../site/js/validate.js';

const TIMEOUT_MS = 15000;
const LISBON = { lon: -9.14, lat: 38.72 };
const PT_BBOX = [-9.6, 36.9, -6.1, 42.2];
const REGIONS = ['world', 'portugal'];
const results = [];

const $ = (id) => document.getElementById(id);
$('origin').textContent = `Testing from ${location.origin}`;

function tileXY(lon, lat, z) {
  const n = 2 ** z, r = lat * Math.PI / 180;
  return { x: Math.floor((lon + 180) / 360 * n), y: Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n), z };
}
function to3857(lon, lat) {
  const R = 6378137;
  return [R * lon * Math.PI / 180, R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))];
}
function xyzUrl(template) {
  const t = tileXY(LISBON.lon, LISBON.lat, 8);
  return template.replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y).replace('{s}', 'a');
}
function wmsGetMap(layer) {
  const [w, s] = to3857(PT_BBOX[0], PT_BBOX[1]), [e, n] = to3857(PT_BBOX[2], PT_BBOX[3]);
  const u = new URL(layer.url);
  Object.entries({ SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: layer.params.layers, STYLES: '',
    CRS: 'EPSG:3857', BBOX: [w, s, e, n].join(','), WIDTH: '256', HEIGHT: '256', FORMAT: 'image/png', TRANSPARENT: 'true' })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  return u.href;
}
function capabilitiesUrl(layer, service) {
  const u = new URL(layer.url);
  u.searchParams.set('SERVICE', service); u.searchParams.set('REQUEST', 'GetCapabilities');
  return u.href;
}

function loadImage(src, cors) {
  return new Promise((resolve) => {
    const img = new Image(), t0 = performance.now();
    if (cors) img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => { img.src = ''; resolve({ ok: false, why: 'timed out' }); }, TIMEOUT_MS);
    img.onload = () => {
      clearTimeout(timer);
      const out = { ok: true, ms: performance.now() - t0, w: img.naturalWidth };
      if (cors) {
        try {
          const c = document.createElement('canvas'); c.width = c.height = 4;
          const g = c.getContext('2d'); g.drawImage(img, 0, 0, 4, 4); g.getImageData(0, 0, 1, 1);
        } catch { out.ok = false; out.why = 'pixels not readable'; }
      }
      resolve(out);
    };
    img.onerror = () => { clearTimeout(timer); resolve({ ok: false, why: cors ? 'refused with CORS' : 'did not load' }); };
    img.src = src;
  });
}

async function fetchCheck(url, init = {}) {
  const ctrl = new AbortController(), t0 = performance.now();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { ...init, mode: 'cors', signal: ctrl.signal, credentials: 'omit' });
    const text = await r.text();
    return { ok: r.ok, status: r.status, ms: performance.now() - t0, bytes: text.length, text, type: r.headers.get('content-type') || '' };
  } catch (err) {
    if (err.name === 'AbortError') return { ok: false, why: 'timed out' };
    try { // CORS refusal and a dead server look the same; an opaque request tells them apart
      await fetch(url, { mode: 'no-cors', credentials: 'omit' });
      return { ok: false, reachable: true, why: 'server answers, but the page may not read it (CORS)' };
    } catch { return { ok: false, why: 'server not reachable' }; }
  } finally { clearTimeout(timer); }
}

function verdict(layer, shown, readable) {
  if (layer.access?.key === 'secret') return 'JOB_ONLY';
  if (layer.role === 'simulator') return readable ? 'OK' : shown ? 'NEEDS_JOB' : 'BLOCKED';
  return shown || readable ? 'OK' : 'BLOCKED';
}

async function probe(layer) {
  const r = { id: layer.id, kind: layer.kind, role: layer.role, shown: null, readable: null, ms: null, notes: [] };
  const problems = checkLayer(layer);
  if (problems.length) r.notes.push('Format problems: ' + problems.join('; '));
  if (layer.access?.key === 'secret') {
    r.notes.push('Needs a secret key: tested by the scheduled job, not here.');
    r.verdict = verdict(layer); return r;
  }
  try {
    if (layer.kind === 'xyz' || layer.kind === 'wms') {
      const src = layer.kind === 'xyz' ? xyzUrl(layer.url) : wmsGetMap(layer);
      const plain = await loadImage(src, false), cors = await loadImage(src, true);
      r.shown = plain.ok; r.readable = cors.ok; r.ms = plain.ms ?? cors.ms ?? null;
      if (!plain.ok) r.notes.push('Image: ' + plain.why);
      if (plain.ok && !cors.ok) r.notes.push('Image shows, but ' + cors.why);
      if (layer.kind === 'wms') {
        const cap = await fetchCheck(capabilitiesUrl(layer, 'WMS'));
        if (cap.ok) {
          const has = layer.params.layers.split(',').every((n) => cap.text.includes(`<Name>${n}</Name>`));
          r.notes.push(has ? 'Capabilities list this layer.' : `Capabilities do not list "${layer.params.layers}".`);
        } else r.notes.push('Capabilities: ' + (cap.why || `HTTP ${cap.status}`));
      }
    } else if (layer.kind === 'wmts') {
      const cap = await fetchCheck(capabilitiesUrl(layer, 'WMTS'));
      r.readable = cap.ok; r.shown = cap.ok || !!cap.reachable; r.ms = cap.ms ?? null;
      r.notes.push(cap.ok ? 'Capabilities read; tile test not done yet.' : 'Capabilities: ' + (cap.why || `HTTP ${cap.status}`));
    } else {
      const res = await fetchCheck(layer.probe || layer.url);
      r.readable = res.ok; r.shown = res.ok; r.ms = res.ms ?? null;
      if (res.ok) r.notes.push(`HTTP ${res.status}, ${res.bytes} bytes, ${res.type || 'unknown type'}`);
      else r.notes.push(res.why || `HTTP ${res.status}`);
    }
  } catch (err) {
    r.notes.push('Check failed: ' + String(err && err.message || err));
  }
  r.verdict = verdict(layer, r.shown, r.readable);
  return r;
}

function cell(text, cls) { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; return td; }
const yn = (v) => (v === null ? '—' : v ? 'yes' : 'no');
function render(r, row) {
  row.replaceChildren(cell(r.id), cell(`${r.kind} / ${r.role}`), cell(yn(r.shown)), cell(yn(r.readable)),
    cell(r.ms === null || r.ms === undefined ? '—' : `${Math.round(r.ms)} ms`), cell((r.verdict || 'RUNNING').replace('_', ' '), r.verdict || 'RUNNING'),
    cell(r.notes.join(' ')));
}

async function runOne(layer) {
  const row = document.createElement('tr'); $('rows').append(row);
  render({ id: layer.id || '(custom)', kind: layer.kind, role: layer.role, shown: null, readable: null, ms: null, notes: [] }, row);
  const r = await probe(layer);
  render(r, row); results.push(r); $('download').disabled = false;
}

async function loadLayers() {
  const all = [];
  for (const reg of REGIONS) {
    const res = await fetch(`../../regions/${reg}/layers.json`, { cache: 'no-store' }).catch(() => null);
    if (!res || !res.ok) continue;
    const list = await res.json().catch(() => []);
    if (Array.isArray(list)) all.push(...list);
  }
  return all;
}

$('run').addEventListener('click', async () => {
  $('run').disabled = true; $('rows').replaceChildren(); results.length = 0;
  const layers = await loadLayers();
  if (!layers.length) {
    const row = document.createElement('tr'); row.append(cell('No layers found. Start a local server in the repository folder (see tools/probe/README.md).')); $('rows').append(row);
  }
  for (const l of layers) await runOne(l); // one at a time, to be gentle with the services
  $('run').disabled = false;
});

$('c-run').addEventListener('click', () => {
  const url = $('c-url').value.trim();
  let host = 'custom';
  try { host = new URL(url).hostname; } catch { /* checkLayer reports a bad address */ }
  const layer = {
    id: ('custom-' + host).toLowerCase().replace(/[^a-z0-9_.-]/g, '-').slice(0, 64),
    title: { en: 'Custom', pt: 'Personalizada' }, kind: $('c-kind').value, url, role: $('c-role').value,
    variable: $('c-role').value === 'simulator' ? 'elevation' : undefined,
    params: { layers: $('c-layers').value.trim() || 'x' }, refresh: 'static', status: 'candidate',
    licence: { name: 'unknown', attribution: 'unknown' }, access: { key: 'none', via: 'direct' },
  };
  runOne(layer);
});

$('download').addEventListener('click', () => {
  const report = { origin: location.origin, userAgent: navigator.userAgent, when: new Date().toISOString(), results };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  a.download = `argus-access-report-${report.when.slice(0, 10)}.json`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
