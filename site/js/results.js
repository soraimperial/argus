// The results view: the whole of a run on one screen, with bars. It only draws; the numbers come from simulation.js.
// Text goes in through textContent, sizes and colours through the style object (no HTML from data).
import {
  burntAreaPerHour, perimeterMetres, edgeSummary, fireShape, highPerHour, deadMoistureMet, summarise, classAreas, intensityClass,
  INTENSITY_LIMITS, PARTS,
} from './simulation.js';
import { SEMAPHORE } from './render.js';
import { compass, formatLocale } from './i18n.js';
import { fwiClassRange } from './fwi-class.js';
import { modelDetails } from './model-details.js';
import { resultSummary } from './results-summary.js';

// Colours of the five intensity classes, low to extreme, as in the Portuguese table.
export const CLASS_COLOURS = SEMAPHORE;
// The same table: the flame length that goes with each class, shown for comparison.
// Colours of the seven fire danger classes by FWI, low to exceptional.
export const FWI_COLOURS = ['#2e9e4f', '#e6c619', '#f28c28', '#d62828', '#8c1c13', '#6a1b9a', '#222222'];
const FLAME_RANGES = [[0, 1.3], [1.4, 2.5], [2.6, 3.5], [3.6, null], null];

export function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

export const row = (cells, tag = 'td') => {
  const tr = el('tr');
  tr.append(...cells.map((c) => (c instanceof Node ? c : el(tag, c))));
  return tr;
};

export function table(head, rows) {
  const node = el('table', undefined, 'compact');
  const thead = el('thead'), tbody = el('tbody');
  thead.append(row(head, 'th'));
  tbody.append(...rows);
  node.append(thead, tbody);
  return node;
}

export function card(title, ...children) {
  const node = el('section', undefined, 'card');
  node.append(el('h3', title), ...children);
  return node;
}

export function bar(share) {
  const cell = el('td', undefined, 'bar-cell');
  const fill = el('span', undefined, 'bar');
  fill.style.width = `${Math.round(100 * share)}%`;
  cell.append(fill);
  return cell;
}

export function swatch(c) {
  const sw = el('span', undefined, 'sw');
  sw.style.background = CLASS_COLOURS[c];
  return sw;
}

function classCell(c, text) {
  const cell = el('td');
  cell.append(swatch(c), text);
  return cell;
}

export function figure(label, ...value) {
  const node = el('div', undefined, 'figure');
  const strong = el('strong');
  strong.append(...value);
  node.append(el('span', label), strong);
  return node;
}

// Which cards the reader has opened. They stay as they were when the page redraws (the weather arrives later).
const openCards = new Set();

/** A card that folds: its title and one line with the answer show while folded; a click opens the rest. */
export function fold(id, title, line, hint, ...children) {
  const node = el('details', undefined, 'card fold');
  node.open = openCards.has(id);
  node.addEventListener('toggle', () => { if (node.open) openCards.add(id); else openCards.delete(id); });
  const summary = el('summary');
  summary.append(el('span', title, 'fold-title'), el('span', line, 'fold-line'));
  if (hint) summary.title = hint;
  node.append(summary, ...children);
  return node;
}

/** The class(es) that apply to this run, then the whole list folded below them. */
function classesWithAll(shown, all, t) {
  const box = el('details', undefined, 'all-classes');
  box.append(el('summary', t('results.all_classes')), ...all);
  return [...shown, box];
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

/** A list of methods with their sources. */
export function methodList(items, t) {
  const ul = el('ul');
  for (const item of items) {
    const li = el('li', t('details.item_' + item.id));
    if (item.source) li.append(el('span', ` (${t('details.source')}: ${item.source})`, 'muted'));
    ul.append(li);
  }
  return ul;
}

/** The methods the run used and, in Argus mode, its changes from Reference mode with their sources. Shown on hover. */
function detailsPopover(r, t) {
  const { used, changes } = modelDetails(r.mode, Boolean(r.moistureNotes), Boolean(r.wind.own), Number.isFinite(r.liveNotes?.dc), r.fuelFrom === 'map', Boolean(r.quietHours));
  const pop = el('div', undefined, 'pop');
  pop.append(el('h4', t('details.title')), el('h4', t('details.used')), methodList(used, t));
  if (changes.length) pop.append(el('h4', t('details.changes')), methodList(changes, t));
  return pop;
}

const IPMA_URL = 'https://www.ipma.pt';

/**
 * Table B: the run's Fire Weather Index in the agency's classes. fwi: { classes (checked class file), status
 * ('loading' | 'failed' | 'ok'), run (from fwiOfRun, or null) }.
 */
export function fwiCard({ classes, status, run }, { t, lang }) {
  const one = new Intl.NumberFormat(formatLocale(lang), { maximumFractionDigits: 1 });
  const when = new Intl.DateTimeFormat(formatLocale(lang), {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC',
  });
  const body = [];
  const line = (key) => body.push(el('p', t(key), 'muted'));
  let oneLine;
  if (status === 'loading') { line('results.fwi_loading'); oneLine = '…'; }
  else if (status === 'failed') { line('results.fwi_failed'); oneLine = '–'; }
  else if (!run) { line('results.fwi_none'); oneLine = '–'; }
  else {
    body.push(el('p', t('results.fwi_peak', { fwi: one.format(run.peak.fwi), when: when.format(run.peak.time) })));
    body.push(el('p', run.noon ? t('results.fwi_noon', { fwi: one.format(run.noon.fwi) }) : t('results.fwi_noon_missing'), 'muted'));
    oneLine = `${one.format(run.peak.fwi)} · ${classes[run.peak.cls].name[lang]}`;
  }
  const item = (i) => {
    const c = classes[i];
    const node = el('div', undefined, 'class-item');
    node.style.borderLeftColor = FWI_COLOURS[i] || FWI_COLOURS[FWI_COLOURS.length - 1];
    const head = el('p');
    head.append(el('strong', c.name[lang]));
    if (run?.peak.cls === i) head.append(el('span', t('results.tag_peak'), 'tag tag-cyan'));
    if (run?.noon?.cls === i) head.append(el('span', t('results.tag_noon'), 'tag tag-noon'));
    const [from, to] = fwiClassRange(classes, i);
    node.append(head,
      el('p', `FWI ${to === null ? '≥ ' + one.format(from) : one.format(from) + '–' + one.format(to)}`, 'muted'),
      el('p', c.behaviour[lang]));
    return node;
  };
  const shown = run ? [...new Set([run.peak.cls, run.noon?.cls].filter((x) => x !== undefined))].sort((a, b) => a - b) : [];
  const link = el('a', t('results.fwi_credit_link'));
  link.href = IPMA_URL;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const credit = el('p', `${t('results.fwi_credit')} `, 'muted small');
  credit.append(link);
  return fold('fwi', t('results.fwi_title'), oneLine, t('results.fwi_hint'), ...body,
    ...classesWithAll(shown.map(item), classes.map((_, i) => item(i)), t),
    credit);
}

/** The strip at the top: the few figures that say how bad the run is. */
function strip(sum, fwi, r, { t, lang }) {
  const one = new Intl.NumberFormat(formatLocale(lang), { maximumFractionDigits: 1 });
  const node = el('div', undefined, 'strip');
  const high = sum.intensityClass?.high;
  node.append(
    figure(t('results.sum_area'), `${one.format(sum.areaHa)} ha`),
    figure(t('results.sum_edge'), `${one.format(sum.edgeKm)} km`),
    figure(t('results.sum_speed'), sum.rate ? `${one.format(sum.rate.high)} m/min` : '–'),
    figure(t('results.sum_class'), ...(high === undefined ? ['–'] : [swatch(high), t('sim.class_' + high)])),
  );
  if (fwi?.classes) {
    const f = sum.fwi;
    node.append(figure(t('results.sum_fwi'), ...(f?.peak
      ? [one.format(f.peak.fwi), el('span', fwi.classes[f.peak.cls].name[lang], 'tag tag-cyan')] : [f?.status === 'loading' ? '…' : '–'])));
  }
  const run = figure(t('results.sum_run'), `${t('sim.mode_' + sum.mode)} · ${sum.hours} h`);
  run.classList.add('has-pop');
  run.tabIndex = 0; // a tap or the keyboard shows the model details where there is no hover
  run.append(detailsPopover(r, t));
  node.append(run);
  return node;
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
  const sum = resultSummary(r, fwi && { status: fwi.status, run: fwi.run });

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
  const dead = deadMoistureMet(r.T, r.moisture, r.hours);
  const wind = table([t('sim.hour'), t('results.wind_from'), 'km/h', t('weather.rh'), t('weather.temp'), t('results.dead_1h'), 'm/min'],
    hours.map((h) => row([t('sim.hours_after', { n: h + 1 }), windCell(windAt(r.wind.windFromDeg, h), points),
      whole.format(windAt(r.wind.wind10Kmh, h)), `${whole.format(r.rh[h])}%`, `${whole.format(r.temp[h])}°`,
      dead && dead.perHour[h] !== null ? `${whole.format(dead.perHour[h])}%` : '–', show(one, speeds[h])])));
  wind.title = t('results.wind_note');
  const at = r.moistureNotes?.heights;
  const heightNote = at && el('p', t('results.heights_used', { n: at.count, low: whole.format(at.low), high: whole.format(at.high) }), 'muted small');
  const noteKeys = r.wind.own
    ? ['wind_own', !r.moistureNotes ? 'moisture_own' : r.mode === 'argus' ? 'dead_hourly' : 'dead_first']
    : [!r.moistureNotes ? 'moisture_own' : r.mode === 'argus' ? 'moisture_hourly' : 'moisture_first'];
  const live = r.liveNotes;
  const liveNote = live && live.dc !== null && el('p', t('results.live_used', { woody: whole.format(live.woody), low: whole.format(live.low), high: whole.format(live.high), dc: whole.format(live.dc) }), 'muted small');
  const windNote = el('p', noteKeys.map((key) => t('results.' + key)).join(' '), 'muted small');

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
  const here = sum.intensityClass || {};
  const range = (pair, format) => (!pair ? '–' : pair[1] === null ? `≥ ${format.format(pair[0])}` : `${format.format(pair[0])}–${format.format(pair[1])}`);
  const limits = [0, ...INTENSITY_LIMITS];
  const classItem = (c) => {
    const from = limits[c];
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
    return item;
  };
  const hereClasses = [...new Set(Object.values(here))].sort((a, b) => a - b);

  const head = summary.parts.head;
  const headClass = head ? t('sim.class_' + intensityClass(head.intensity)) : '–';
  const span = (a, b) => (whole.format(a) === whole.format(b) ? whole.format(a) : `${whole.format(a)}–${whole.format(b)}`);
  const weatherLine = `${span(sum.wind.min, sum.wind.max)} km/h${dead ? ` · ${t('results.dead_1h')} ${span(dead.min, dead.max)} %` : ''}`;
  const left = [fold('size', t('results.size_title'), `${one.format(sum.areaHa)} ha · ${one.format(sum.edgeKm)} km`, '', figures, growth),
    fold('wind', t('results.wind_title'), weatherLine, '', wind, windNote, ...(heightNote ? [heightNote] : []), ...(liveNote ? [liveNote] : []))];
  if (picture) left.unshift(card(t('results.picture_title'), picture));
  const cardsA = [
    fold('behaviour', t('sim.behaviour_title', { mode: t('sim.mode_' + r.mode) }),
      sum.rate ? `${t('sim.mean')}: ${one.format(sum.rate.mean)} m/min · ${one.format(sum.flame.mean)} m` : '–', '', behaviour),
    fold('edge', t('results.edge_title', { km: one.format(summary.metres / 1000) }), `${t('sim.sector_head')}: ${headClass}`, '', stack, keys, parts),
  ];
  // Two stacks side by side, so that an open card never leaves a gap under its neighbour.
  const cardsB = [fold('classes', t('results.classes_title'), here.high === undefined ? '–' : `${t('results.here_high')}: ${t('sim.class_' + here.high)}`,
    t('results.classes_how'), el('h4', t('results.table_behaviour')),
    ...classesWithAll(hereClasses.map(classItem), limits.map((_, c) => classItem(c)), t))];
  if (fwi?.classes) cardsB.push(fwiCard(fwi, { t, lang }));
  const area_ = (name, ...children) => {
    const node = el('div', undefined, name);
    node.append(...children);
    return node;
  };
  into.classList.toggle('has-notes', notes.length > 0);
  into.replaceChildren(area_('left', ...left), strip(sum, fwi, r, { t, lang }), area_('cards', area_('column', ...cardsA), area_('column', ...cardsB)));
  if (notes.length) into.prepend(area_('run-notes', ...notes.map((text) => el('p', text, 'note'))));
}
