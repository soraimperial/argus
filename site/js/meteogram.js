// Ensemble meteogram: one chart holds one or more groups (for example temperature and dew point).
// A single-line group ({ values: [hourly numbers or null], colour? }) draws one plain line (a calculated series, not an ensemble);
// a null hour is a gap: the line stops there and starts again at the next number.
// A line group draws every member thin, bands for the spread and the median on top; a bar group draws median and 90th percentile bars.
// `chartShape` is pure (numbers and strings only); `drawChart` turns it into SVG nodes with createElementNS and textContent.
import { spread } from './ensemble.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DAY = 86400000;

/** Round tick values covering [lo, hi], about `target` of them. */
export function niceTicks(lo, hi, target = 5) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) throw new RangeError('bad tick range');
  if (hi === lo) { lo -= 1; hi += 1; }
  const raw = (hi - lo) / Math.max(1, target);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) ticks.push(Number((Math.round(v / step) * step).toPrecision(12)));
  return ticks;
}

const f1 = (x) => (Math.round(x * 10) / 10).toString();
const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Geometry of a meteogram.
 * time: ms array. groups: [{ members: [hourly arrays, at least 2; null after the variable's last hour], bars?: true, axis?: 'right' (second scale at the right edge), colour?: index for the g0/g1 colour classes (default: position) }]. opts: { width, height, zero, now (ms) }.
 * Returns { width, height, plot, range, groups, xTicks, yTicks, nowX|null }. A line group is { members:[d], bands:[{cls,d}], median:d },
 * a bar group is { bars:[{cls,x,y,w,h}] } (cls 'p90' behind 'p50'). Bar groups always start the axis at zero.
 */
export function chartShape(time, groups, { width = 380, height = 150, zero = false, now = null } = {}) {
  if (!Array.isArray(time) || time.length < 2) throw new RangeError('need at least 2 hours');
  if (!Array.isArray(groups) || groups.length < 1) throw new RangeError('need at least 1 group');
  const sp = groups.map((g) => {
    if (g && g.values !== undefined) {
      if (!Array.isArray(g.values) || g.values.length !== time.length || !g.values.every((v) => v === null || Number.isFinite(v)) || !g.values.some(Number.isFinite)) throw new RangeError('values must be one number (or null) per hour, at least one number');
      return { min: g.values, p10: g.values, p50: g.values, p90: g.values, max: g.values };
    }
    if (!g || !Array.isArray(g.members) || g.members.length < 2) throw new RangeError('need at least 2 members');
    for (const m of g.members) if (!Array.isArray(m) || m.length !== time.length) throw new RangeError('member length differs from time');
    return spread(g.members);
  });
  // One scale per side: groups with axis: 'right' share a second scale drawn at the right edge.
  const sideOf = (g) => (g.axis === 'right' ? 1 : 0);
  const scaleOf = (side) => {
    let lo = Infinity, hi = -Infinity, anyBars = false, any = false;
    groups.forEach((g, i) => {
      if (sideOf(g) !== side) return;
      any = true;
      if (g.bars) { anyBars = true; hi = Math.max(hi, ...sp[i].p90, ...sp[i].p50); lo = Math.min(lo, 0); }
      else { lo = Math.min(lo, ...sp[i].min.filter(Number.isFinite)); hi = Math.max(hi, ...sp[i].max.filter(Number.isFinite)); }
    });
    if (!any) return null;
    if (zero || anyBars) lo = Math.min(0, lo);
    if (hi <= lo) hi = lo + 1;
    const room = (hi - lo) * 0.05;
    hi += room; if (!(zero || anyBars) || lo < 0) lo -= room;
    const ticks = niceTicks(lo, hi);
    return { lo: Math.min(lo, ticks[0]), hi: Math.max(hi, ticks[ticks.length - 1]), ticks };
  };
  const left = scaleOf(0), right = scaleOf(1);
  if (!left) throw new RangeError('need at least 1 group on the left axis');
  // The plot has the same width with or without a right axis, so the hours line up in every chart; the right-axis numbers are drawn over the plot edge.
  const plot = { x0: 36, y0: 6, x1: width - 6, y1: height - 18 };
  const t0 = time[0], t1 = time[time.length - 1];
  const X = (t) => plot.x0 + (t - t0) / (t1 - t0) * (plot.x1 - plot.x0);
  const yFor = (sc) => (v) => plot.y1 - (v - sc.lo) / (sc.hi - sc.lo) * (plot.y1 - plot.y0);
  const Yl = yFor(left), Yr = right ? yFor(right) : null;
  const line = (vals, Y) => {
    let pen = false; // true while the line is running; a null lifts it
    return vals.map((v, i) => {
      if (v === null) { pen = false; return ''; }
      const s = `${pen ? 'L' : 'M'}${f1(X(time[i]))},${f1(Y(v))}`;
      pen = true;
      return s;
    }).join('');
  };
  // The hours without a value (a variable that ends before the others) are left out of the band.
  const band = (a, b, Y) => `${line(a, Y)}${b.map((_, i) => { const j = b.length - 1 - i; return b[j] === null ? '' : `L${f1(X(time[j]))},${f1(Y(b[j]))}`; }).join('')}Z`;
  const barW = Math.max(1, (plot.x1 - plot.x0) / time.length * 0.8);
  const bar = (vals, cls, Y) => vals.map((v, i) => {
    if (v === null) return { h: 0 };
    const y = Math.max(plot.y0, Y(v));
    return { cls, x: Number(f1(X(time[i]) - barW / 2)), y: Number(f1(y)), w: Number(f1(barW)), h: Number(f1(plot.y1 - y)) };
  }).filter((b) => b.h > 0.05);
  const shapes = groups.map((g, i) => {
    const Y = sideOf(g) ? Yr : Yl;
    const colour = g.colour ?? i;
    if (g.values) return { colour, line: line(g.values, Y), dashed: g.dashed === true };
    if (g.bars) return { colour, bars: [...bar(sp[i].p90, 'p90', Y), ...bar(sp[i].p50, 'p50', Y)] };
    return { colour, members: g.members.map((m) => line(m, Y)), bands: [{ cls: 'range', d: band(sp[i].min, sp[i].max, Y) }, { cls: 'inner', d: band(sp[i].p10, sp[i].p90, Y) }], median: line(sp[i].p50, Y) };
  });
  const tickList = (sc, Y) => sc.ticks.map((v) => ({ y: Number(f1(Y(v))), label: String(Math.round(v * 100) / 100) }));
  const xTicks = [];
  for (let t = Math.ceil(t0 / DAY) * DAY; t <= t1; t += DAY) {
    const d = new Date(t);
    xTicks.push({ x: Number(f1(X(t))), label: `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}`, day: true });
  }
  return {
    width, height, plot, range: [left.lo, left.hi], groups: shapes, xTicks, time, stats: sp,
    yTicks: tickList(left, Yl), yTicksRight: right ? tickList(right, Yr) : [],
    nowX: now !== null && now >= t0 && now <= t1 ? Number(f1(X(now))) : null,
  };
}

function el(doc, name, attrs = {}) {
  const e = doc.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Builds the SVG element for a shape. `title` becomes the aria-label read aloud by screen readers (no <title> element: it would pop up as a tooltip); no data goes into markup. */
export function drawChart(doc, shape, title) {
  const { plot } = shape;
  const svg = el(doc, 'svg', { viewBox: `0 0 ${shape.width} ${shape.height}`, class: 'meteogram', role: 'img', 'aria-label': title });
  for (const y of shape.yTicks) {
    svg.append(el(doc, 'line', { class: 'grid', x1: plot.x0, x2: plot.x1, y1: y.y, y2: y.y }));
    const tx = el(doc, 'text', { class: 'tick', x: plot.x0 - 4, y: y.y + 3, 'text-anchor': 'end' }); tx.textContent = y.label; svg.append(tx);
  }
  for (const y of shape.yTicksRight) {
    const tx = el(doc, 'text', { class: 'tick right', x: plot.x1 - 3, y: y.y + 3, 'text-anchor': 'end' }); tx.textContent = y.label; svg.append(tx);
  }
  for (const x of shape.xTicks) {
    svg.append(el(doc, 'line', { class: 'grid day', x1: x.x, x2: x.x, y1: plot.y0, y2: plot.y1 }));
    const tx = el(doc, 'text', { class: 'tick', x: x.x + 3, y: plot.y1 + 12 }); tx.textContent = x.label; svg.append(tx);
  }
  shape.groups.forEach((g) => {
    const i = g.colour;
    if (g.line) {
      svg.append(el(doc, 'path', { class: `median g${i}${g.dashed ? ' dashed' : ''}`, d: g.line }));
      return;
    }
    if (g.bars) {
      for (const b of g.bars) svg.append(el(doc, 'rect', { class: `bar ${b.cls} g${i}`, x: b.x, y: b.y, width: b.w, height: b.h }));
      return;
    }
    for (const b of g.bands) svg.append(el(doc, 'path', { class: `band ${b.cls} g${i}`, d: b.d }));
    for (const d of g.members) svg.append(el(doc, 'path', { class: `member g${i}`, d }));
    svg.append(el(doc, 'path', { class: `median g${i}`, d: g.median }));
  });
  if (shape.nowX !== null) svg.append(el(doc, 'line', { class: 'now', x1: shape.nowX, x2: shape.nowX, y1: plot.y0, y2: plot.y1 }));
  svg.append(el(doc, 'line', { class: 'cursor', visibility: 'hidden', x1: 0, x2: 0, y1: plot.y0, y2: plot.y1 }));
  return svg;
}

// ---------- reading values at an hour (hover or touch) ----------

/** Index of the hour nearest to x (in the chart's own units, the viewBox), clamped to the plot. */
export function hourAt(shape, x) {
  const { plot, time } = shape;
  const f = Math.min(1, Math.max(0, (x - plot.x0) / (plot.x1 - plot.x0)));
  const t = time[0] + f * (time[time.length - 1] - time[0]);
  let best = 0;
  for (let i = 1; i < time.length; i++) if (Math.abs(time[i] - t) < Math.abs(time[best] - t)) best = i;
  return best;
}

/** x of an hour in the chart's own units. */
export function xOfHour(shape, i) {
  if (!Number.isInteger(i) || i < 0 || i >= shape.time.length) throw new RangeError('hour outside the forecast');
  const { plot, time } = shape;
  return plot.x0 + (time[i] - time[0]) / (time[time.length - 1] - time[0]) * (plot.x1 - plot.x0);
}

/** Values of every group at one hour: [{ min, p10, p50, p90, max }] (null where a single-line series has a gap). */
export function readAt(shape, i) {
  if (!Number.isInteger(i) || i < 0 || i >= shape.time.length) throw new RangeError('hour outside the forecast');
  return shape.stats.map((s) => ({ min: s.min[i], p10: s.p10[i], p50: s.p50[i], p90: s.p90[i], max: s.max[i] }));
}

/** Moves the cursor line of a drawn chart to hour i, or hides it (i = null). */
export function setCursor(svg, shape, i) {
  const line = svg.querySelector('.cursor');
  if (!line) return;
  if (i === null) { line.setAttribute('visibility', 'hidden'); return; }
  const x = xOfHour(shape, i);
  line.setAttribute('x1', x); line.setAttribute('x2', x); line.setAttribute('visibility', 'visible');
}

/** Legend row: items [{ group (0, 1, ...), label }]. Plain HTML elements, text only. */
export function drawLegend(doc, items) {
  const row = doc.createElement('div');
  row.className = 'chart-legend';
  for (const it of items) {
    const sw = doc.createElement('span'); sw.className = `swatch g${it.group}`;
    const item = doc.createElement('span'); item.className = 'chart-legend-item';
    const text = doc.createElement('span'); text.textContent = it.label;
    item.append(sw, text);
    if (typeof it.onToggle === 'function') { // a click or Enter/Space switches the line on or off
      item.className += it.off ? ' toggle off' : ' toggle';
      item.setAttribute('role', 'button');
      item.setAttribute('tabindex', '0');
      item.setAttribute('aria-pressed', String(!it.off));
      item.addEventListener('click', it.onToggle);
      item.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); it.onToggle(); } });
    }
    row.append(item);
  }
  return row;
}
