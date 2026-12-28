// What the satellite hotspots and the perimeters have in common on the page: a file asked for again from time to time, map layers with
// a switch in the left panel, the lines under it, and the box of a chosen one. What is particular to each is in `kind`.
import { boxContent } from './building-box.js';
import { condition } from './hotspots.js';
import { formatLocale } from './i18n.js';
import { when } from './occurrences.js';

export const RENEW_MS = 10 * 60_000;

/**
 * kind: { words: their part of the texts; source: id of the map source; layers(scheme): the map layers, the first one is clicked; pictures() (optional): [name, picture] the layers use; under: layers that
 *   stay above them, the lowest first; reach: pixels around the pointer; pick(scheme, item): colour of the box; get({ bbox }): asks for the file;
 *   items(file, now): what is shown now, each with an id; toMap(items, now): GeoJSON; describe(item, { t, locale, now }): lines of the box;
 *   place(item, lngLat): where the box points to; notes(file, t) (optional): more sentences for the panel }.
 * page: { map, ml: the map and its library; dom: { on, status, legend (optional), credit }; t: () => texts; lang: () => language; scheme: () => 'dark'
 *   or 'light'; bbox: of the region; shown: is the switch on at first; onSwitch(on): to remember it; onState(): called after the words of the panel change; source: gets the file (for tests) }.
 */
export function createLive(kind, { map, ml, dom, t, lang, scheme, bbox, shown = true, onSwitch = () => {}, onState = () => {}, source = kind.get, clock = Date.now, doc = document }) {
  const s = { active: false, on: shown, styled: false, file: null, error: null, asked: -Infinity, busy: false, timer: null, popup: null, chosen: null };
  const visible = () => s.active && s.on, ids = kind.layers('dark').map((l) => l.id), there = () => Boolean(map.getLayer(ids[0]));
  const items = () => (s.file ? kind.items(s.file, clock()) : []);
  const say = (key, values) => t()(`${kind.words}.${key}`, values);

  function draw() {
    if (!s.styled) return;
    const data = kind.toMap(items(), clock()), have = map.getSource(kind.source);
    if (have) { have.setData(data); return; }
    for (const [name, picture] of kind.pictures?.() ?? []) if (!map.hasImage(name)) map.addImage(name, picture, { pixelRatio: 2 });
    map.addSource(kind.source, { type: 'geojson', data });
    for (const l of kind.layers(scheme())) map.addLayer({ ...l, source: kind.source, layout: { ...l.layout, visibility: visible() ? 'visible' : 'none' } });
  }

  /** The layers stay together just under those of `under`, above every other layer. */
  function raise() {
    if (!there()) return;
    const order = map.getLayersOrder(), above = kind.under.find((id) => order.includes(id)), end = above ? order.indexOf(above) : order.length;
    if (ids.every((id, i) => order[end - ids.length + i] === id)) return;
    for (const id of ids) map.moveLayer(id, above);
  }

  function restyle() {
    if (!there()) return;
    for (const l of kind.layers(scheme())) {
      for (const [key, value] of Object.entries(l.paint)) map.setPaintProperty(l.id, key, value);
      for (const [key, value] of Object.entries(l.layout)) map.setLayoutProperty(l.id, key, value);
    }
  }

  function find(point) {
    if (!visible() || !there()) return null;
    const r = kind.reach, [hit] = map.queryRenderedFeatures([[point.x - r, point.y - r], [point.x + r, point.y + r]], { layers: [ids[0]] });
    return (hit && items().find((x) => x.id === hit.properties.id)) ?? null;
  }

  function close() {
    if (!s.popup) return false;
    s.popup.remove();
    s.popup = null;
    return true;
  }

  /** Opens the box of what is at this place of the screen. False when there is nothing. */
  function open({ point, lngLat: clicked }) {
    close();
    const item = find(point);
    if (!item) return false;
    const lngLat = kind.place(item, clicked), lines = kind.describe(item, { t: t(), locale: formatLocale(lang()), now: clock() });
    s.popup = new ml.Popup({ closeButton: false, closeOnClick: false, focusAfterOpen: false, maxWidth: '260px', offset: 6, className: 'building-popup' })
      .setLngLat(lngLat).setDOMContent(boxContent({ lines, lngLat, closeText: say('close'), close, doc })).addTo(map);
    s.popup.getElement().style.setProperty('--pick', kind.pick(scheme(), item));
    s.chosen = item.id;
    return true;
  }

  /** Is there something wrong with what is shown, that the page must say even with the panel closed? */
  const trouble = () => s.on && (['failed', 'kept', 'stale'].includes(condition(s, clock())) || Boolean(s.file?.missing.length || s.file?.unread));

  function render() {
    dom.on.checked = s.on;
    for (const part of [dom.status, dom.legend, dom.credit]) if (part) part.hidden = !s.on;
    const now = clock(), is = condition(s, now), n = items().length, time = s.file ? when(s.file.made, now, formatLocale(lang())) : '', words = [], notes = s.file && kind.notes ? kind.notes(s.file, t()) : [];
    if (is !== 'ok') words.push(say(is, { time }));
    if (n) words.push(say(n === 1 ? 'one' : 'many', { n }));
    // "None" is said only of a file that is whole and new.
    else if (is === 'ok' && !s.file.missing.length && !s.file.unread && !notes.length) words.push(say('none'));
    if (s.file?.missing.length) words.push(say('missing', { names: s.file.missing.join(', ') }));
    if (s.file?.unread) words.push(say('unread', { n: s.file.unread }));
    words.push(...notes);
    const text = words.join(' ');
    if (dom.status.textContent !== text) dom.status.textContent = text; // it is read aloud when it changes
    dom.status.classList.toggle('error', is === 'failed' || is === 'stale');
    dom.credit.textContent = s.file ? say('credit', { time }) : '';
    onState();
  }

  async function renew() {
    if (s.busy) return;
    s.busy = true;
    s.asked = clock();
    try {
      const file = await source({ bbox });
      if (file.made !== s.file?.made) close(); // the numbers of its items are those of one file
      s.file = file;
      s.error = null;
    } catch (err) {
      console.warn(`${kind.source}:`, err && err.message);
      s.error = err;
    }
    s.busy = false;
    render();
    draw(); // after a failure too: what is shown grows older
  }

  /** Only while Vigil is open, the switch is on and the page is seen. */
  function plan() {
    clearTimeout(s.timer);
    s.timer = null;
    if (!visible() || doc.hidden) return;
    s.timer = setTimeout(async () => { await renew(); plan(); }, Math.max(0, s.asked + RENEW_MS - clock()));
  }

  function update() {
    if (!visible()) close();
    if (there()) for (const id of ids) map.setLayoutProperty(id, 'visibility', visible() ? 'visible' : 'none');
    render();
    plan();
  }

  dom.on.addEventListener('change', () => { s.on = dom.on.checked; onSwitch(s.on); update(); });
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) { render(); draw(); } plan(); });

  return {
    /** What the items depend on has changed: an open box goes away with its item. */
    refresh() {
      if (s.popup && !items().some((x) => x.id === s.chosen)) close();
      render();
      draw();
    },
    open, close, render, restyle, trouble, over: (point) => find(point) !== null,
    setActive(on) { s.active = on; update(); },
    styled() { s.styled = true; draw(); map.on('styledata', raise); },
  };
}
