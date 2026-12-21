// The results view: the whole of a run on one screen, with bars. It only draws; the numbers come from simulation.js.
// Text goes in through textContent, sizes and colours through the style object (no HTML from data).
import {
  burntAreaPerHour, perimeterMetres, edgeSummary, fireShape, highPerHour, summarise, classAreas, intensityClass,
  INTENSITY_LIMITS, PARTS,
} from './simulation.js';
import { SEMAPHORE } from './render.js';
import { compass, formatLocale } from './i18n.js';
import { fwiClassRange } from './fwi-class.js';

// Colours of the five intensity classes, low to extreme, as in the Portuguese table.
export const CLASS_COLOURS = SEMAPHORE;
// The same table: the flame length that goes with each class, shown for comparison.
// Colours of the seven fire danger classes by FWI, low to exceptional.
export const FWI_COLOURS = ['#2e9e4f', '#e6c619', '#f28c28', '#d62828', '#8c1c13', '#6a1b9a', '#222222'];
const FLAME_RANGES = [[0, 1.3], [1.4, 2.5], [2.6, 3.5], [3.6, null], null];

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

const row = (cells, tag = 'td') => {
  const tr = el('tr');
  tr.append(...cells.map((c) => (c instanceof Node ? c : el(tag, c))));
  return tr;
};

function table(head, rows) {
  const node = el('table', undefined, 'compact');
  const thead = el('thead'), tbody = el('tbody');
  thead.append(row(head, 'th'));
  tbody.append(...rows);
  node.append(thead, tbody);
  return node;
}

function card(title, ...children) {
  const node = el('section', undefined, 'card');
  node.append(el('h3', title), ...children);
  return node;
}

function bar(share) {
  const cell = el('td', undefined, 'bar-cell');
  const fill = el('span', undefined, 'bar');
  fill.style.width = `${Math.round(100 * share)}%`;
  cell.append(fill);
  return cell;
}

function swatch(c) {
  const sw = el('span', undefined, 'sw');
  sw.style.background = CLASS_COLOURS[c];
  return sw;
}

function classCell(c, text) {
  const cell = el('td');
  cell.append(swatch(c), text);
  return cell;
}

function figure(label, value) {
  const node = el('div', undefined, 'figure');
  node.append(el('span', label), el('strong', value));
  return node;
}

// The forecast gives where the wind comes from; the arrow points where it blows to, as in the weather table.
function windCell(fromDeg, points) {
  const cell = el('td', `${Math.round(fromDeg)}° ${compass(fromDeg, points)}`);
  const arrow = el('span', '↑', 'wind-arrow');
  arrow.style.transform = `rotate(${(fromDeg + 180) % 360}deg)`;
  arrow.setAttribute('aria-hidden', 'true');
  cell.append(arrow);
  return cell;
}

const IPMA_URL = 'https://www.ipma.pt';

/**
 * Table B: the run's Fire Weather Index in the agency's classes. fwi: { classes (checked class file), status
 * ('loading' | 'failed' | 'ok'), run (from fwiOfRun, or null) }.
 */
function fwiCard({ classes, status, run }, { t, lang }) {
  const one = new Intl.NumberFormat(formatLocale(lang), { maximumFractionDigits: 1 });
  const when = new Intl.DateTimeFormat(formatLocale(lang), {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC',
  });
  const body = [];
  const line = (key) => body.push(el('p', t(key), 'muted'));
  if (status === 'loading') line('results.fwi_loading');
  else if (status === 'failed') line('results.fwi_failed');
  else if (!run) line('results.fwi_none');
  else {
    body.push(el('p', t('results.fwi_how'), 'muted small'),
      el('p', t('results.fwi_peak', { fwi: one.format(run.peak.fwi), when: when.format(run.peak.time) })));
    body.push(el('p', run.noon ? t('results.fwi_noon', { fwi: one.format(run.noon.fwi) }) : t('results.fwi_noon_missing'), 'muted'));
  }
  const list = el('div', undefined, 'classes');
  classes.forEach((c, i) => {
    const item = el('div', undefined, 'class-item');
    item.style.borderLeftColor = FWI_COLOURS[i] || FWI_COLOURS[FWI_COLOURS.length - 1];
    const head = el('p');
    head.append(el('strong', c.name[lang]));
    if (run?.peak.cls === i) head.append(el('span', t('results.tag_peak'), 'tag tag-cyan'));
    if (run?.noon?.cls === i) head.append(el('span', t('results.tag_noon'), 'tag tag-noon'));
    const [from, to] = fwiClassRange(classes, i);
    item.append(head,
      el('p', `FWI ${to === null ? '≥ ' + one.format(from) : one.format(from) + '–' + one.format(to)}`, 'muted'),
      el('p', c.behaviour[lang]));
    list.append(item);
  });
  const link = el('a', t('results.fwi_credit_link'));
  link.href = IPMA_URL;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const credit = el('p', `${t('results.fwi_credit')} `, 'muted small');
  credit.append(link);
  return card(t('results.fwi_title'), ...body, list,
    el('p', t('results.fwi_note'), 'muted small'), el('p', t('results.fwi_translation'), 'muted small'), credit);
}

/** Fills `into` with the results of a run. r: the page's result; t and lang: the translator and its language. */
export function renderResults(into, r, { t, lang, picture, notes = [], fwi = null }) {
  const number = (digits) => new Intl.NumberFormat(formatLocale(lang), { maximumFractionDigits: digits });
  const whole = number(0), one = number(1);
  const show = (format, v) => (v === null || v === undefined ? '–' : format.format(v));
  const hours = Array.from({ length: r.hours }, (_, h) => h);
  const area = burntAreaPerHour(r.T, r.hours, r.cs);
  const edge = hours.map((h) => perimeterMetres(r.T, r.nx, r.ny, r.cs, (h + 1) * 60));
  const summary = edgeSummary(r, r.nx, r.ny, r.cs);
  const shape = fireShape(r.T, r.nx, r.ny, r.cs, r.grid.centreCell);

  const figures = el('div', undefined, 'figures');
  figures.append(
    figure(t('sim.area_title'), one.format(area[r.hours - 1])),
    figure(t('results.run'), shape ? `${one.format(shape.run / 1000)} km` : '–'),
    figure(t('results.ratio'), shape ? one.format(shape.ratio) : '–'),
  );

  const largest = area[r.hours - 1] || 1;
  const growth = table([t('sim.hour'), '', t('sim.area_unit'), t('results.edge_km')],
    hours.map((h) => row([t('sim.hours_after', { n: h + 1 }), bar(area[h] / largest), one.format(area[h]), one.format(edge[h] / 1000)])));

  // Reference mode holds the first hour's wind for the whole run, so that is what drove every hour.
  const windAt = (list, h) => list[r.mode === 'reference' ? 0 : h];
  const speeds = highPerHour(r.T, r.rate, r.hours);
  const points = t('weather.compass');
  const wind = table([t('sim.hour'), t('results.wind_from'), 'km/h', t('weather.rh'), t('weather.temp'), 'm/min'],
    hours.map((h) => row([t('sim.hours_after', { n: h + 1 }), windCell(windAt(r.wind.windFromDeg, h), points),
      whole.format(windAt(r.wind.wind10Kmh, h)), `${whole.format(r.rh[h])}%`, `${whole.format(r.temp[h])}°`, show(one, speeds[h])])));
  wind.title = t('results.wind_note');
  const windNote = el('p', t('results.weather_only_wind'), 'muted small');

  const behaviour = table(['', t('sim.mean'), t('sim.high'), t('sim.max')],
    [['rate', one], ['flame', one], ['intensity', whole], ['heat', whole]].map(([key, format]) => {
      const s = summarise(r[key]);
      return row([t('sim.behaviour_' + key), ...['mean', 'high', 'max'].map((k) => show(format, s?.[k]))]);
    }));
  behaviour.title = t('sim.behaviour_note');

  const stack = el('div', undefined, 'stack');
  const keys = el('div', undefined, 'legend');
  summary.byClass.forEach((metres, c) => {
    if (!metres) return;
    const piece = el('span');
    piece.style.width = `${100 * metres / summary.metres}%`;
    piece.style.background = CLASS_COLOURS[c];
    stack.append(piece);
    keys.append(swatch(c), el('span', `${t('sim.class_' + c)} ${one.format(metres / 1000)} km`, 'lab'));
  });

  const parts = table([t('results.part'), 'km', 'kW/m', t('sim.behaviour_flame'), t('sim.class')],
    PARTS.map((key) => {
      const p = summary.parts[key];
      const name = t('sim.sector_' + key);
      if (!p) return row([name, '–', '–', '–', '–']);
      const c = intensityClass(p.intensity);
      return row([name, one.format(p.metres / 1000), whole.format(p.intensity), one.format(p.flame), classCell(c, t('sim.class_' + c))]);
    }));
  parts.title = t('sim.sectors_note');

  const areas = classAreas(r.intensity, r.cs);
  const s = summarise(r.intensity);
  const here = s ? { average: intensityClass(s.mean), high: intensityClass(s.high) } : {};
  const range = (pair, format) => (!pair ? '–' : pair[1] === null ? `≥ ${format.format(pair[0])}` : `${format.format(pair[0])}–${format.format(pair[1])}`);
  const limits = [0, ...INTENSITY_LIMITS];
  const classes = el('div', undefined, 'classes');
  limits.forEach((from, c) => {
    const item = el('div', undefined, 'class-item');
    item.style.borderLeftColor = CLASS_COLOURS[c];
    const head = el('p');
    head.append(el('strong', t('sim.class_' + c)));
    for (const [key, value] of Object.entries(here)) if (value === c) head.append(el('span', t('results.here_' + key), 'tag'));
    const kw = c === INTENSITY_LIMITS.length ? `≥ ${whole.format(from)}` : `${whole.format(from)}–${whole.format(limits[c + 1])}`;
    const limitsText = [`${t('results.intensity')} ${kw} kW/m`,
      FLAME_RANGES[c] && `${t('results.flame')} ${range(FLAME_RANGES[c], one)} m`].filter(Boolean).join(' · ');
    item.append(head,
      el('p', limitsText, 'muted'),
      el('p', t('results.difficulty_' + c)),
      el('p', `${t('results.this_run')}: ${areas ? `${one.format(areas[c].ha)} ha (${whole.format(areas[c].percent)} %)` : '–'}`, 'muted'));
    classes.append(item);
  });
  classes.title = t('sim.classes_note');

  const columns = [
    [card(t('results.size_title'), figures, growth), card(t('results.wind_title'), wind, windNote)],
    [card(t('sim.behaviour_title', { mode: t('sim.mode_' + r.mode) }), behaviour),
      card(t('results.edge_title', { km: one.format(summary.metres / 1000) }), stack, keys, parts)],
    [card(t('results.classes_title'), el('h4', t('results.table_behaviour')), el('p', t('results.classes_how'), 'muted small'), classes)],
  ];
  if (fwi?.classes) columns[2].push(fwiCard(fwi, { t, lang }));
  if (picture) columns[0].unshift(card(t('results.picture_title'), picture));
  into.replaceChildren(...columns.map((cards) => {
    const column = el('div', undefined, 'column');
    column.append(...cards);
    return column;
  }));
  into.prepend(...notes.map((text) => el('p', text, 'note run-note')));
}
