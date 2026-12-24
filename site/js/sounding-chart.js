// Tephigram and skew-T log-p diagram: geometry and SVG. Calculation in sounding.js; construction in WEATHER.md 5.4.
import { dewPointOf, fromTheta, moistTo, theta } from './sounding.js';

export const KINDS = ['tephigram', 'skewt'];
export const cleanKind = (k) => (KINDS.includes(k) ? k : 'tephigram');
const WIDTH = 380, HEIGHT = 440, PLOT = { x0: 32, x1: 334, y0: 8, y1: 416 }, BARB_X = 357, BARB_SCALE = 0.85; // small enough to turn all the way round between the frame and the edge
const P_LOW = 1050, P_TOP = 100, K = 273.15;
const LEFT = { tephigram: -21, skewt: -25 }; // °C at the lower left corner
const SVG_NS = 'http://www.w3.org/2000/svg';
const range = (a, b, step) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);

/** The function (t °C, p hPa) -> [x, y] of a diagram. */
export function projection(kind) {
  const h = PLOT.y1 - PLOT.y0, left = LEFT[kind];
  if (kind === 'skewt') { // y is ln p; isotherms lean 45 degrees
    const s = 4.1, y = (p) => (h * Math.log(P_LOW / p)) / Math.log(P_LOW / P_TOP);
    return (t, p) => [PLOT.x0 + s * (t - left) + y(p), PLOT.y1 - y(p)];
  }
  // Tephigram: temperature against the logarithm of potential temperature, turned by 45 degrees. The scale of the second axis, 273.15 K for each
  // unit of the logarithm, makes the isobars level at 0 °C.
  const v = (t, p) => K * Math.log(theta(t, p)), height = (t, p) => v(t, p) - (t + K), across = (t, p) => v(t, p) + (t + K);
  const s = (h - 6) / (height(0, P_TOP) - height(0, P_LOW));
  return (t, p) => [PLOT.x0 + s * (across(t, p) - across(left, P_LOW)), PLOT.y1 - 6 - s * (height(t, p) - height(0, P_LOW))];
}

const round = (v) => Math.round(v * 10) / 10;
const pathOf = (points) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${round(x)} ${round(y)}`).join('');

/** The printed lines of a diagram: [{ cls, d }], and the labels [{ x, y, text, anchor }]. */
export function background(kind) {
  const xy = projection(kind), lines = [], labels = [], ps = [...range(100, 1000, 25), P_LOW].reverse();
  const add = (cls, points) => lines.push({ cls, d: pathOf(points) });
  for (const th of range(240, 480, 20)) add('dry', ps.map((p) => xy(fromTheta(th, p), p)));
  for (const t0 of range(-16, 32, 8)) {
    let t = moistTo(t0, 1000, P_LOW), q = P_LOW;
    add('moist', ps.filter((p) => p >= 200).map((p) => { t = moistTo(t, q, p); q = p; return xy(t, p); }));
  }
  for (const g of [1, 2, 4, 8, 16, 28]) add('mixing', ps.filter((p) => p >= 500).map((p) => xy(dewPointOf(p, g / 1000), p)));
  for (const t of range(-120, 50, 10)) {
    add(t === 0 ? 'isotherm zero' : 'isotherm', ps.map((p) => xy(t, p)));
    const [x] = xy(t, P_LOW);
    if (x >= PLOT.x0 && x <= PLOT.x1) labels.push({ x: round(x), y: PLOT.y1 + 12, text: String(t), anchor: 'middle' });
  }
  for (const p of [1000, 850, 700, 500, 400, 300, 200, 150, 100]) {
    const points = range(-140, 60, 5).map((t) => xy(t, p)), i = points.findIndex(([x]) => x >= PLOT.x0);
    add('isobar', points);
    const [a, b] = [points[Math.max(0, i - 1)], points[i]], f = b[0] === a[0] ? 0 : (PLOT.x0 - a[0]) / (b[0] - a[0]);
    labels.push({ x: PLOT.x0 - 4, y: round(a[1] + f * (b[1] - a[1]) + 3), text: String(p), anchor: 'end' });
  }
  return { lines, labels };
}

/**
 * A wind barb around 0,0, its staff pointing to where the wind comes from: a short feather is 5 kt, a long one 10 kt, a triangle 50 kt.
 * Feathers are on the right of the staff seen from its foot in the northern hemisphere, on the left in the southern. '' for under 2.5 kt (drawn as a circle).
 */
export function barb(kmh, south = false) {
  let left = Math.round(kmh / 1.852 / 5) * 5;
  if (left < 5) return '';
  const side = south ? -1 : 1, parts = ['M0 0V-20'];
  let y = -20;
  if (left === 5) y = -17; // a single short feather is set in from the end
  for (; left >= 50; left -= 50) { parts.push(`M0 ${y}L${8 * side} ${y + 2}L0 ${y + 4}Z`); y += 5; }
  for (; left >= 10; left -= 10) { parts.push(`M0 ${y}L${8 * side} ${y - 3}`); y += 3; }
  if (left === 5) parts.push(`M0 ${y}L${4 * side} ${y - 1.5}`);
  return parts.join('');
}

function el(doc, name, attrs = {}, text) {
  const e = doc.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Draws a profile. ascent: of sounding.js ascend(). Returns { svg, nearest(y) -> index of the profile's point at that height, mark(i) }. */
export function drawSounding(doc, profile, ascent, { kind, title, south = false }) {
  const xy = projection(kind), { lines, labels } = background(kind);
  const svg = el(doc, 'svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: 'meteogram sounding', role: 'img', 'aria-label': title });
  const w = PLOT.x1 - PLOT.x0, h = PLOT.y1 - PLOT.y0;
  // An inner <svg> cuts what goes over the edges.
  const plot = el(doc, 'svg', { x: PLOT.x0, y: PLOT.y0, width: w, height: h, viewBox: `${PLOT.x0} ${PLOT.y0} ${w} ${h}` });
  for (const l of lines) plot.append(el(doc, 'path', { class: l.cls, d: l.d }));
  const curve = (key) => pathOf(profile.map((n) => xy(n[key], n.p)));
  plot.append(el(doc, 'path', { class: 'parcel', d: pathOf(ascent.path.filter((_, i, a) => i % 4 === 0 || i === a.length - 1).map(([p, t]) => xy(t, p))) }));
  plot.append(el(doc, 'path', { class: 'dew', d: curve('td') }), el(doc, 'path', { class: 'temp', d: curve('t') }));
  const dots = ['temp', 'dew'].map((c) => el(doc, 'circle', { class: `dot ${c}`, r: 3.5 }));
  plot.append(...dots);
  svg.append(plot, el(doc, 'rect', { class: 'frame', x: PLOT.x0, y: PLOT.y0, width: w, height: h }));
  for (const l of labels) if (l.y > PLOT.y0) svg.append(el(doc, 'text', { class: 'tick', x: l.x, y: l.y, 'text-anchor': l.anchor }, l.text));
  const heights = profile.map((n) => xy(n.t, n.p)[1]);
  let free = Infinity;
  profile.forEach((n, i) => { // barbs that would touch are left out
    if (n.speed === null || heights[i] > free - 13 || heights[i] < PLOT.y0) return;
    free = heights[i];
    const d = barb(n.speed, south);
    svg.append(d ? el(doc, 'path', { class: 'barb', d, transform: `translate(${BARB_X} ${round(heights[i])}) rotate(${Math.round(n.dir)}) scale(${BARB_SCALE})` })
      : el(doc, 'circle', { class: 'barb', cx: BARB_X, cy: round(heights[i]), r: 3 }));
  });
  return {
    svg,
    nearest: (y) => heights.reduce((best, v, i) => (Math.abs(v - y) < Math.abs(heights[best] - y) ? i : best), 0),
    mark(i) { ['t', 'td'].forEach((key, k) => { const [x, y] = xy(profile[i][key], profile[i].p); dots[k].setAttribute('cx', round(x)); dots[k].setAttribute('cy', round(y)); }); },
  };
}
export const VIEW = Object.freeze({ width: WIDTH, height: HEIGHT });
