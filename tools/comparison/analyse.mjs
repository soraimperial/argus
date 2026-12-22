// Statistics, tables (Markdown) and figures (SVG) of the comparison between IPMA's daily fire indices and Argus's FWI,
// from the files written by fetch.mjs (see README.md).
// Usage: node tools/comparison/analyse.mjs <datadir> [--figures docs/figures]
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const figAt = args.indexOf('--figures');
const dataDir = args.find((a, i) => !a.startsWith('--') && (figAt < 0 || i !== figAt + 1));
if (!dataDir) { console.error('usage: node tools/comparison/analyse.mjs <datadir> [--figures docs/figures]'); process.exit(1); }
const figDir = figAt >= 0 ? args[figAt + 1] : 'docs/figures';

const PLACES = JSON.parse(fs.readFileSync(new URL('./places.json', import.meta.url), 'utf8'));
const K = ['ffmc', 'dmc', 'dc', 'isi', 'bui', 'fwi'];
const MODELS = [['icon', 'ICON', '#3a9a2a'], ['ecmwf', 'ECMWF', '#e8650a'], ['gfs', 'GFS', '#0a7c86']];
const SEASONS = ['DJF', 'MAM', 'JJA', 'SON'];
const DATA = Object.fromEntries(PLACES.map((p) => [p.name, JSON.parse(fs.readFileSync(path.join(dataDir, `${p.id}.days.json`), 'utf8'))]));
const NAMES = PLACES.map((p) => p.name);

// ---------- statistics ----------
const has = (v) => v !== null && v !== undefined;
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
function pearson(x, y) {
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxy / Math.sqrt(sxx * syy);
}
function stats({ x, y }) {
  const n = x.length, mx = mean(x), my = mean(y);
  let ae = 0, se = 0;
  for (let i = 0; i < n; i++) { ae += Math.abs(y[i] - x[i]); se += (y[i] - x[i]) ** 2; }
  const dx = x.slice(1).map((v, i) => v - x[i]), dy = y.slice(1).map((v, i) => v - y[i]);
  return { n, mi: mx, mo: my, bias: my - mx, rel: (my - mx) / mx * 100, mae: ae / n, rmse: Math.sqrt(se / n), r: pearson(x, y), rd: pearson(dx, dy) };
}
// Paired values (IPMA, Argus) of one place, model, index and hour of the Argus value (UTC).
function pairs(place, model, index, hour = 12) {
  const x = [], y = [], d = [];
  for (const r of DATA[place].days) {
    const a = r.ipma?.[index], b = r[model]?.[hour]?.[index];
    if (has(a) && has(b)) { x.push(a); y.push(b); d.push(r.d); }
  }
  return { x, y, d };
}
const pool = (model, index, hour = 12, keep = () => true) => {
  const x = [], y = [];
  for (const p of NAMES) { const q = pairs(p, model, index, hour); q.d.forEach((d, i) => { if (keep(d)) { x.push(q.x[i]); y.push(q.y[i]); } }); }
  return { x, y };
};
const seasonOf = (d) => { const m = +d.slice(5, 7); return m <= 2 || m === 12 ? 'DJF' : m <= 5 ? 'MAM' : m <= 8 ? 'JJA' : 'SON'; };

const S = {}, pooled = {}, seas = {}, hour = {}, rainTot = {};
for (const p of NAMES) { S[p] = {}; for (const [m] of MODELS) { S[p][m] = {}; for (const k of K) S[p][m][k] = stats(pairs(p, m, k)); } }
for (const [m] of MODELS) {
  pooled[m] = {}; seas[m] = {}; hour[m] = {};
  for (const k of K) {
    pooled[m][k] = stats(pool(m, k));
    seas[m][k] = {};
    for (const s of SEASONS) { const q = pool(m, k, 12, (d) => seasonOf(d) === s); seas[m][k][s] = mean(q.y) - mean(q.x); }
  }
  for (const k of ['ffmc', 'isi', 'fwi']) { hour[m][k] = {}; for (const h of [12, 15]) hour[m][k][h] = stats(pool(m, k, h)); }
}
for (const p of NAMES) { rainTot[p] = {}; for (const [m] of MODELS) rainTot[p][m] = DATA[p].days.reduce((s, r) => s + (r.rain[m] ?? 0), 0); }
fs.writeFileSync(path.join(dataDir, 'stats.json'), JSON.stringify({ S, pooled, seas, hour, rainTot }, null, 1));

// ---------- tables ----------
const f1 = (x, d = 1) => x.toFixed(d);
const sg = (x, d = 0) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x).toFixed(d);
let md = '**Table 4.4-1.** Pooled statistics\n\n| Index | Weather model | Mean IPMA | Bias | MAE | RMSE | *r* (levels) | *r* (daily change) |\n|---|---|---:|---:|---:|---:|---:|---:|\n';
for (const k of K) MODELS.forEach(([m, n], i) => { const q = pooled[m][k]; md += `| ${i ? '' : k.toUpperCase()} | ${n} | ${i ? '' : f1(q.mi)} | ${sg(q.bias, 1)} | ${f1(q.mae)} | ${f1(q.rmse)} | ${f1(q.r, 2)} | ${f1(q.rd, 2)} |\n`; });
md += '\n**Table 4.4-2.** Relative bias of the mean (%), ICON / ECMWF / GFS\n\n| Place | DMC | DC | BUI | FWI |\n|---|---|---|---|---|\n';
for (const p of NAMES) md += `| ${p} | ${['dmc', 'dc', 'bui', 'fwi'].map((k) => MODELS.map(([m]) => sg(S[p][m][k].rel)).join(' / ')).join(' | ')} |\n`;
md += `| All six | ${['dmc', 'dc', 'bui', 'fwi'].map((k) => MODELS.map(([m]) => sg(pooled[m][k].rel)).join(' / ')).join(' | ')} |\n`;
md += '\n**Table 4.4-3.** Rain in the weather data, mm\n\n| Place | ICON | ECMWF | GFS |\n|---|---:|---:|---:|\n';
for (const p of NAMES) md += `| ${p} | ${MODELS.map(([m]) => Math.round(rainTot[p][m])).join(' | ')} |\n`;
md += '\n**Table 4.4-4.** Mean difference at 12 and 15 UTC\n\n| Weather model | FFMC 12 UTC | FFMC 15 UTC | ISI 12 UTC | ISI 15 UTC | FWI 12 UTC | FWI 15 UTC |\n|---|---:|---:|---:|---:|---:|---:|\n';
for (const [m, n] of MODELS) md += `| ${n} | ${['ffmc', 'isi', 'fwi'].map((k) => [12, 15].map((h) => sg(hour[m][k][h].bias, 1)).join(' | ')).join(' | ')} |\n`;
fs.writeFileSync(path.join(dataDir, 'tables.md'), md);

// ---------- figures (plain SVG, no libraries) ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const FONT = 'font-family="Helvetica, Arial, sans-serif"';
const frame = (w, h, pad) => ({ w, h, x0: pad.l, x1: w - pad.r, y0: pad.t, y1: h - pad.b });
function niceStep(span, target = 4) {
  const p = 10 ** Math.floor(Math.log10(span / target)), m = span / target / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}
const niceMax = (hi) => { const p = 10 ** Math.floor(Math.log10(hi)), m = hi / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };
function gridY(F, lo, hi, n = 4) {
  let s = '';
  for (let i = 0; i <= n; i++) {
    const v = lo + (hi - lo) * i / n, y = F.y1 - (F.y1 - F.y0) * i / n;
    s += `<line x1="${F.x0}" x2="${F.x1}" y1="${y}" y2="${y}" stroke="#e3e3e3"/><text x="${F.x0 - 4}" y="${y + 3}" font-size="9" text-anchor="end" fill="#555">${+v.toFixed(2)}</text>`;
  }
  return s;
}
function timeChart(place, key, w = 330, h = 170) {
  const F = frame(w, h, { l: 36, r: 8, t: 16, b: 18 }), days = DATA[place].days;
  const t = days.map((r) => Date.parse(`${r.d}T00:00:00Z`)), t0 = t[0], t1 = t[t.length - 1];
  const get = (r, m) => (m === 'ipma' ? r.ipma?.[key] : r[m]?.[12]?.[key]);
  let hi = 0;
  for (const r of days) for (const m of ['ipma', 'icon', 'ecmwf', 'gfs']) { const v = get(r, m); if (has(v)) hi = Math.max(hi, v); }
  hi = niceMax(hi * 1.05);
  const X = (ms) => F.x0 + (ms - t0) / (t1 - t0) * (F.x1 - F.x0), Y = (v) => F.y1 - v / hi * (F.y1 - F.y0);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(place)} ${key}"><text x="${F.x0}" y="11" font-size="11" font-weight="bold">${esc(place)}</text>${gridY(F, 0, hi)}`;
  for (let mo = 0; mo < 12; mo += 2) { const x = X(Date.UTC(2026, mo, 1)); if (x >= F.x0) s += `<text x="${x}" y="${h - 5}" font-size="9" fill="#555">${'JFMAMJJASOND'[mo]}</text>`; }
  const path1 = (m, col, wd) => {
    let d = '', pen = false;
    days.forEach((r, i) => { const v = get(r, m); if (!has(v)) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(t[i]).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; });
    return `<path d="${d}" fill="none" stroke="${col}" stroke-width="${wd}"/>`;
  };
  for (const [m, , c] of MODELS) s += path1(m, c, 1);
  return `${s}${path1('ipma', '#111', 1.8)}</svg>`;
}
function scatter(model, key, col, name, hi, w = 330, h = 330) {
  const F = frame(w, h, { l: 40, r: 10, t: 20, b: 34 }), { x: X, y: Y } = pool(model, key);
  const px = (v) => F.x0 + v / hi * (F.x1 - F.x0), py = (v) => F.y1 - v / hi * (F.y1 - F.y0);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${name} against IPMA, ${key}"><text x="${F.x0}" y="13" font-size="12" font-weight="bold">${name}</text>${gridY(F, 0, hi)}`;
  for (let i = 0; i <= 4; i++) { const x = px(hi * i / 4); s += `<line y1="${F.y0}" y2="${F.y1}" x1="${x}" x2="${x}" stroke="#eee"/><text x="${x}" y="${F.y1 + 12}" font-size="9" text-anchor="middle" fill="#555">${+(hi * i / 4).toFixed(2)}</text>`; }
  s += `<line x1="${px(0)}" y1="${py(0)}" x2="${px(hi)}" y2="${py(hi)}" stroke="#111" stroke-dasharray="4 3"/><g fill="${col}" fill-opacity="0.3">`;
  s += X.map((x, i) => `<circle cx="${Math.round(px(x))}" cy="${Math.round(py(Y[i]))}" r="1.5"/>`).join('');
  return `${s}</g><text x="${(F.x0 + F.x1) / 2}" y="${h - 4}" font-size="10" text-anchor="middle" fill="#333">IPMA ${key.toUpperCase()}</text><text transform="translate(10 ${(F.y0 + F.y1) / 2}) rotate(-90)" font-size="10" text-anchor="middle" fill="#333">Argus (${name}) ${key.toUpperCase()}</text></svg>`;
}
function bars(groups, series, title, { w = 620, h = 240, fmt = (v) => +v.toFixed(0) } = {}) {
  const F = frame(w, h, { l: 48, r: 10, t: 22, b: 44 });
  const vals = series.flatMap((se) => se.vals.filter(has));
  const rawLo = Math.min(0, ...vals), rawHi = Math.max(0, ...vals), step = niceStep((rawHi - rawLo) || 1);
  const lo = Math.floor(rawLo / step + 1e-9) * step, hi = Math.ceil(rawHi / step - 1e-9) * step || step, nT = Math.round((hi - lo) / step);
  const Y = (v) => F.y1 - (v - lo) / (hi - lo) * (F.y1 - F.y0);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(title)}"><text x="${F.x0}" y="13" font-size="12" font-weight="bold">${esc(title)}</text>`;
  for (let i = 0; i <= nT; i++) { const v = lo + step * i, y = Y(v); s += `<line x1="${F.x0}" x2="${F.x1}" y1="${y}" y2="${y}" stroke="${Math.abs(v) < 1e-9 ? '#444' : '#e3e3e3'}"/><text x="${F.x0 - 4}" y="${y + 3}" font-size="9" text-anchor="end" fill="#555">${fmt(v)}</text>`; }
  const gw = (F.x1 - F.x0) / groups.length, bw = gw * 0.8 / series.length;
  groups.forEach((g, i) => {
    series.forEach((se, j) => {
      const v = se.vals[i];
      if (!has(v)) return;
      const y = Y(Math.max(v, 0)), y2 = Y(Math.min(v, 0));
      s += `<rect x="${(F.x0 + i * gw + gw * 0.1 + j * bw).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${Math.max(0.5, y2 - y).toFixed(1)}" fill="${se.color}"/>`;
    });
    s += `<text x="${F.x0 + i * gw + gw / 2}" y="${h - 26}" font-size="10" text-anchor="middle" fill="#333">${esc(g)}</text>`;
  });
  series.forEach((se, j) => { s += `<rect x="${F.x0 + j * 90}" y="${h - 14}" width="10" height="10" fill="${se.color}"/><text x="${F.x0 + j * 90 + 14}" y="${h - 5}" font-size="10" fill="#333">${esc(se.name)}</text>`; });
  return `${s}</svg>`;
}
const inject = (svg, x, y) => svg.replace(/^<svg /, `<svg x="${x}" y="${y}" `);
function compose(panels, cols, pw, ph, title, legend) {
  const rows = Math.ceil(panels.length / cols), top = 44, W = cols * pw, H = top + rows * ph;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" ${FONT}><rect width="${W}" height="${H}" fill="#fff"/><text x="8" y="16" font-size="13" font-weight="bold">${esc(title)}</text>`;
  legend.forEach(([n, c], i) => { s += `<rect x="${8 + i * 90}" y="26" width="18" height="4" fill="${c}"/><text x="${30 + i * 90}" y="31" font-size="11">${n}</text>`; });
  panels.forEach((p, i) => { s += inject(p, (i % cols) * pw, top + Math.floor(i / cols) * ph); });
  return `${s}</svg>\n`;
}
fs.mkdirSync(figDir, { recursive: true });
const write = (name, svg) => { fs.writeFileSync(path.join(figDir, name), svg); console.log(name, svg.length, 'bytes'); };
const LEG = [['IPMA', '#111'], ...MODELS.map(([, n, c]) => [n, c])];
const series = (fn) => MODELS.map(([m, n, c]) => ({ name: n, color: c, vals: fn(m) }));
for (const [key, title] of [['dc', 'Drought Code (DC)'], ['dmc', 'Duff Moisture Code (DMC)'], ['bui', 'Buildup Index (BUI)']]) {
  write(`fire-ipma-${key}.svg`, compose(NAMES.map((p) => timeChart(p, key)), 3, 330, 170, `${title}, daily, 2026: IPMA and Argus driven by three weather models`, LEG));
}
const season = (k, t) => bars(['Dec–Feb', 'Mar–May', 'Jun–Aug', 'Sep–Nov'], series((m) => SEASONS.map((s) => seas[m][k][s])), t, { w: 520, h: 230 });
write('fire-ipma-season.svg', compose([season('dmc', 'DMC'), season('bui', 'BUI'), season('fwi', 'FWI')], 1, 520, 230, 'Mean difference from IPMA (Argus − IPMA) by season, six places pooled', []));
write('fire-ipma-rain.svg', compose([bars(NAMES, series((m) => NAMES.map((p) => rainTot[p][m])), 'Rain 1 Jan – 22 Dec 2026 in the weather data, mm', { w: 640, h: 240 })], 1, 640, 240, 'Rain in the weather data given to the FWI, 1 Jan to 22 Dec 2026', []));
let top = 0;
for (const [m] of MODELS) { const q = pool(m, 'bui'); top = Math.max(top, ...q.x, ...q.y); }
write('fire-ipma-bui-scatter.svg', compose(MODELS.map(([m, n, c]) => scatter(m, 'bui', c, n, niceMax(top * 1.03))), 3, 330, 330, 'BUI: Argus against IPMA, six places, every day (dashed: 1:1)', []));
const hourSeries = MODELS.flatMap(([m, n, c]) => [{ name: `${n} 12 UTC`, color: c, vals: ['ffmc', 'isi', 'fwi'].map((k) => hour[m][k][12].bias) }, { name: `${n} 15 UTC`, color: `${c}88`, vals: ['ffmc', 'isi', 'fwi'].map((k) => hour[m][k][15].bias) }]);
write('fire-ipma-hour.svg', compose([bars(['FFMC', 'ISI', 'FWI'], hourSeries, 'Mean difference from IPMA by hour of the Argus value (all six places)', { w: 640, h: 250, fmt: (v) => +v.toFixed(1) })], 1, 640, 250, 'Mean difference from IPMA by hour of the Argus value (six places pooled)', []));
console.log(`statistics: ${path.join(dataDir, 'stats.json')}; tables: ${path.join(dataDir, 'tables.md')}`);
