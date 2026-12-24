// The Sounding tab: diagram, hour slider, numbers and plain reading of one profile. Calculation: sounding.js; drawing: sounding-chart.js.
import { analyse, relativeHumidity } from './sounding.js';
import { drawSounding, KINDS, VIEW } from './sounding-chart.js';
import { convClass } from './convection.js';
import { formatLocale } from './i18n.js';

/** Index of the hour nearest to `now` that has a profile. */
export function nearestHour(data, now) {
  let best = -1;
  data.time.forEach((t, i) => { if (data.profiles[i] && (best < 0 || Math.abs(t - now) < Math.abs(data.time[best] - now))) best = i; });
  return best;
}

const tens = (m) => Math.round(m / 10) * 10; // heights to 10 m: the levels are hundreds of metres apart

/** The reading: [[key, values]] for the locale group "snd". Rules only, each with a definition in WEATHER.md 5.4. */
export function reading(a, elevation) {
  const out = [], base = tens(a.ground.lcl.z - elevation);
  out.push(a.mixing > 0 ? ['say_mixing', { m: tens(a.mixing) }] : ['say_no_mixing', {}]);
  if (!a.inversions.length) out.push(['say_no_inversion', { n: a.levels }]);
  for (const v of a.inversions.slice(0, 3)) out.push([v.from === 0 ? 'say_inversion_ground' : 'say_inversion', { from: tens(v.from), to: tens(v.to), rise: v.rise }]);
  if (a.dry) out.push(['say_dry', { rh: Math.round(a.dry.rh), m: tens(a.dry.z) }]);
  if (a.wind) out.push([a.wind.jet ? 'say_jet' : 'say_wind', { speed: Math.round(a.wind.speed), m: tens(a.wind.z) }]);
  if (a.low) out.push([`say_lapse_${a.low.cls}`, { layer: '850–700 hPa', rate: a.low.rate }]);
  if (a.mid) out.push([`say_lapse_${a.mid.cls}`, { layer: '700–500 hPa', rate: a.mid.rate }]);
  out.push(a.ground.lfc === null ? ['say_no_free', { m: base }] : ['say_free', { m: base, cape: Math.round(a.ground.cape) }]);
  return out;
}

/**
 * dom: { charts, readout, caption }. t, lang: words. kind() and setKind(kind): the chosen diagram.
 * Returns { render(data, south) }; the hour stays when the model or the diagram changes.
 */
export function createSounding({ dom, t, lang, kind, setKind }) {
  let when = null; // time on screen, ms
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const nf = (v, dp = 0) => new Intl.NumberFormat(formatLocale(lang()), { minimumFractionDigits: dp, maximumFractionDigits: dp }).format(v);
  const clock = (ms) => `${new Intl.DateTimeFormat(formatLocale(lang()), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' }).format(new Date(ms))} UTC`;
  const button = (text, label, onClick) => { const b = el('button', text); b.type = 'button'; if (label) { b.title = label; b.setAttribute('aria-label', label); } b.addEventListener('click', onClick); return b; };

  function item(name, value, word) {
    const e = el('div', undefined, 'item');
    e.append(el('span', name, 'muted'), el('strong', value));
    if (word) e.append(el('span', `(${word})`, 'muted'));
    return e;
  }

  function render(data, south = false) {
    const fixed = nearestHour(data, when ?? Date.now());
    const controls = el('div', undefined, 'snd-controls'), body = el('div'), slider = el('input'), kinds = el('div', undefined, 'snd-kinds');
    slider.type = 'range'; slider.min = '0'; slider.max = String(data.time.length - 1); slider.step = '1'; slider.value = String(fixed);
    slider.setAttribute('aria-label', t('snd.time'));
    const go = (i) => { const k = Math.min(data.time.length - 1, Math.max(0, i)); slider.value = String(k); when = data.time[k]; show(k); };
    slider.addEventListener('input', () => go(Number(slider.value)));
    controls.append(button('‹', t('snd.back'), () => go(Number(slider.value) - 1)), slider, button('›', t('snd.next'), () => go(Number(slider.value) + 1)));
    kinds.append(...KINDS.map((k) => {
      const b = button(t(`snd.kind_${k}`), '', () => { setKind(k); when = data.time[Number(slider.value)]; render(data, south); });
      b.setAttribute('aria-pressed', String(k === kind()));
      return b;
    }));
    dom.charts.replaceChildren(kinds, controls, body);
    dom.caption.textContent = t('snd.caption', { model: t(`cmp.model_${data.model}`) });

    function show(i) {
      const time = clock(data.time[i]), profile = data.profiles[i];
      if (!profile) {
        dom.readout.replaceChildren(el('div', time, 'when'), el('div', t('snd.no_hour')));
        body.replaceChildren();
        return;
      }
      const a = analyse(profile), z0 = profile[0].z, title = `${t(`snd.kind_${kind()}`)} · ${t(`cmp.model_${data.model}`)} · ${time}`;
      const grid = el('div', undefined, 'grid'), level = el('div', undefined, 'snd-level');
      const word = (v) => t(`cnv.cls_short_${convClass('cape', v)}`);
      const metres = (v) => (Number.isFinite(v) ? `${nf(tens(v))} m` : '–');
      grid.append(item(t('snd.cape_ground'), nf(a.ground.cape), word(a.ground.cape)), item(t('snd.cape_unstable'), nf(a.unstable.cape), word(a.unstable.cape)),
        item(t('snd.cin'), a.ground.cin === null ? '–' : nf(Math.round(a.ground.cin) || 0)), item(t('snd.base'), metres(a.ground.lcl.z - z0)),
        item(t('snd.mixing'), metres(a.mixing)));
      dom.readout.replaceChildren(el('div', time, 'when'), grid, level);
      const chart = drawSounding(document, profile, a.ground, { kind: kind(), title, south });
      const point = (k) => {
        const n = profile[k];
        chart.mark(k);
        level.textContent = t('snd.level', { p: nf(n.p), z: nf(tens(n.z - z0)), temp: nf(n.t, 1), dew: nf(n.td, 1), rh: nf(relativeHumidity(n.t, n.td)), wind: n.speed === null ? '–' : nf(n.speed) });
      };
      const move = (ev) => { const r = chart.svg.getBoundingClientRect(); if (r.height > 0) point(chart.nearest(((ev.clientY - r.top) / r.height) * VIEW.height)); };
      chart.svg.addEventListener('pointermove', move);
      chart.svg.addEventListener('pointerdown', move);
      chart.svg.addEventListener('pointerleave', () => point(0));
      const box = el('section', undefined, 'wx-chart'), legend = el('div', undefined, 'chart-legend'), list = el('ul', undefined, 'snd-reading');
      for (const c of ['temp', 'dew', 'parcel', 'dry', 'moist', 'mixing']) {
        const one = el('span', undefined, 'chart-legend-item');
        one.append(el('span', undefined, `snd-swatch ${c}`), el('span', t(`snd.leg_${c}`)));
        legend.append(one);
      }
      list.append(...reading(a, z0).map(([key, v]) => el('li', t(`snd.${key}`, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'number' ? nf(x, k === 'rate' || k === 'rise' ? 1 : 0) : x]))))));
      box.append(el('h3', title), chart.svg, legend, el('h3', t('snd.reading')), list);
      body.replaceChildren(box);
      point(0);
    }
    show(fixed);
  }
  return { render };
}
