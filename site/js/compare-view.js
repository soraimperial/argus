// Draws the comparison of an Argus and a Reference run: the table of the box on the map and the results page.
// Text goes in through textContent, sizes and colours through the style object (no HTML from data).
import { burntAreaPerHour, deadMoistureMet } from './simulation.js';
import { formatLocale } from './i18n.js';
import { modelDetails } from './model-details.js';
import { COMPARED, MODE_COLOURS, BOTH_COLOUR, compareRows, sameGround } from './compare.js';
import { el, row, table, card, fold, figure, bar, swatch, methodList, fwiCard } from './results.js';

/** The colour of a mode on the map (or of the ground both burnt), as a small square. */
export function modeMark(mode) {
  const mark = el('span', undefined, 'mode-mark');
  mark.style.background = `rgb(${(mode === 'both' ? BOTH_COLOUR : MODE_COLOURS[mode]).join(',')})`;
  return mark;
}

function modeHead(mode, t) {
  const head = el('th');
  head.append(modeMark(mode), t('sim.mode_' + mode));
  return head;
}

const formats = (lang) => {
  const of = (options) => new Intl.NumberFormat(formatLocale(lang), options);
  return { digits: [of({ maximumFractionDigits: 0 }), of({ maximumFractionDigits: 1 })], percent: of({ maximumFractionDigits: 0, signDisplay: 'exceptZero' }) };
};

const NAMES = Object.freeze({ full: (r, t) => r.label.map((key) => t(key)).join(' · '), short: (r, t) => (r.short ? t(r.short) : NAMES.full(r, t)) });

function numberRow(r, name, nf, t) {
  const cell = el('td');
  if (r.cls !== undefined) cell.append(swatch(r.cls));
  cell.append(name(r, t));
  if (r.short) cell.title = NAMES.full(r, t);
  const show = (mode) => (r[mode] === null ? '–' : nf.digits[r.digits].format(r[mode]));
  return row([cell, ...COMPARED.map(show), r.percent === null ? '–' : `${nf.percent.format(r.percent)}%`]);
}

function differenceHead(t) {
  const head = el('th', t('compare.difference'));
  head.title = t('compare.difference_note');
  return head;
}

/** One table: a row per number, a column per mode, and how far Argus is from Reference. */
export function comparisonTable(rows, { t, lang }) {
  const nf = formats(lang);
  return table(['', ...COMPARED.map((mode) => modeHead(mode, t)), differenceHead(t)], rows.map((r) => numberRow(r, NAMES.full, nf, t)));
}

/** Fills the box on the map with the short comparison: one table, one line per number, one header. */
export function renderCompareBox(into, runs, { t, lang }) {
  const nf = formats(lang), rows = compareRows(runs);
  const brief = (list) => list.filter((r) => r.brief).map((r) => numberRow(r, NAMES.short, nf, t));
  const section = (key, note, unit = '') => {
    const cell = el('td', t(key) + unit, 'section');
    cell.colSpan = 2 + COMPARED.length;
    cell.title = t(note);
    return row([cell]);
  };
  const reference = modeHead('reference', t);
  reference.lastChild.textContent = t('compare.short_reference');
  reference.title = t('sim.mode_reference');
  into.replaceChildren(table(['', modeHead('argus', t), reference, differenceHead(t)], [...brief([...rows.size, ...rows.behaviour]),
    section('sim.sectors_title', 'sim.sectors_note'), ...brief(rows.edge), section('sim.classes_title', 'sim.classes_note', ` (${t('sim.area_unit')})`), ...brief(rows.classes)]));
}

/** Fills `into` with the results page of two runs. picture: the small map; fwi: as in renderResults. */
export function renderComparison(into, runs, { t, lang, picture, notes = [], fwi = null }) {
  const nf = formats(lang), whole = nf.digits[0], one = nf.digits[1];
  const both = COMPARED.map((mode) => runs[mode]);
  const [{ hours }] = both;
  const rows = compareRows(runs), ground = sameGround(runs), tools = { t, lang };
  const block = (name, ...children) => {
    const node = el('div', undefined, name);
    node.append(...children);
    return node;
  };

  const areas = both.map((r) => burntAreaPerHour(r.T, r.hours, r.cs));
  const largest = Math.max(...areas.map((list) => list[hours - 1])) || 1;
  const growth = table([t('sim.hour'), '', ...COMPARED.map((mode) => modeHead(mode, t))], Array.from({ length: hours }, (_, h) => {
    const cell = el('td', undefined, 'bar-cell pair');
    areas.forEach((list, k) => {
      const fill = bar(list[h] / largest).firstChild;
      fill.style.background = `rgb(${MODE_COLOURS[COMPARED[k]].join(',')})`;
      cell.append(fill);
    });
    return row([t('sim.hours_after', { n: h + 1 }), cell, ...areas.map((list) => one.format(list[h]))]);
  }));

  const dead = both.map((r) => deadMoistureMet(r.T, r.moisture, r.hours));
  // Reference mode holds the first hour's wind for the whole run, so that is what drove every hour.
  const wind = (r, h) => whole.format(r.wind.wind10Kmh[r.mode === 'reference' ? 0 : h]);
  const weather = table([t('sim.hour'), ...['km/h', t('results.dead_1h')].flatMap((what) => COMPARED.map((mode) => `${t('sim.mode_' + mode)} ${what}`))],
    Array.from({ length: hours }, (_, h) => row([t('sim.hours_after', { n: h + 1 }), ...both.map((r) => wind(r, h)),
      ...dead.map((d) => (d && d.perHour[h] !== null ? `${whole.format(d.perHour[h])}%` : '–'))])));

  const details = both.map((r) => modelDetails(r.mode, Boolean(r.moistureNotes), Boolean(r.wind.own), Number.isFinite(r.liveNotes?.dc), r.fuelFrom === 'map', Boolean(r.quietHours)));
  const known = new Set(details[0].used.map((item) => item.id));
  const methods = fold('compare-methods', t('compare.methods'), '', '',
    el('h4', t('sim.mode_argus')), methodList(details[0].changes, t),
    el('h4', t('sim.mode_reference')), methodList(details[1].used.filter((item) => !known.has(item.id)), t));

  const share = ground.share === null ? '–' : `${whole.format(100 * ground.share)} %`;
  const only = (mode) => figure(t('compare.only', { mode: t('sim.mode_' + mode) }), modeMark(mode), `${one.format(ground[mode])} ha`);
  const strip = block('strip', figure(t('compare.both'), modeMark('both'), `${one.format(ground.both)} ha`), only('argus'), only('reference'), figure(t('compare.share'), share),
    figure(t('results.sum_run'), `${t('sim.compare')} · ${hours} h`));
  strip.children[3].title = t('compare.share_note');

  const left = [card(t('compare.growth'), growth)];
  if (picture) left.unshift(card(t('results.picture_title'), picture));
  const first = [card(t('results.size_title'), comparisonTable(rows.size, tools)), card(t('compare.behaviour'), comparisonTable(rows.behaviour, tools)),
    card(t('sim.classes_title'), comparisonTable(rows.classes, tools))];
  const second = [card(t('sim.sectors_title'), comparisonTable(rows.edge, tools)), methods, fold('compare-weather', t('results.wind_title'), '', '', weather, ...(both[0].wind.own ? [el('p', t('results.wind_own'), 'muted small')] : []))];
  if (fwi?.classes) second.push(fwiCard(fwi, tools));
  into.classList.toggle('has-notes', notes.length > 0);
  into.replaceChildren(block('left', ...left), strip, block('cards', block('column', ...first), block('column', ...second)));
  if (notes.length) into.prepend(block('run-notes', ...notes.map((text) => el('p', text, 'note'))));
}
