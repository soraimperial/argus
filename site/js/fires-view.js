// The real fires of Vigil: their marks on the map, the box of a chosen one, and the list in the left panel.
// What is shown comes from occurrences.js; this file only draws it and asks for a new list every few minutes.
import { boxContent } from './building-box.js';
import { condition, describeFire, getOccurrences, natureWord, placeName, stateWord, toPoints, when } from './occurrences.js';
import { formatLocale } from './i18n.js';

export const FIRES = 'fires';
export const RENEW_MS = 2 * 60_000;
const REACH = 5; // pixels around the pointer
const CLOSE_ZOOM = 11; // how near the map goes to a fire chosen in the list
// Threat red for wildfires, grey for burns and mop-up; as the page's own colours, for the map underneath.
const COLOURS = Object.freeze({ dark: { fire: '#ff4d4d', quiet: '#9aa7ac', edge: '#07090a' }, light: { fire: '#c80000', quiet: '#555555', edge: '#ffffff' } });

/** Full mark: still spreading. Ring: being resolved, finished or watched. */
export function paintOf(scheme) {
  const c = COLOURS[scheme] ?? COLOURS.dark, colour = ['case', ['get', 'fire'], c.fire, c.quiet];
  return {
    'circle-radius': ['case', ['get', 'fire'], 7, 5], 'circle-color': ['case', ['get', 'calm'], c.edge, colour],
    'circle-stroke-width': ['case', ['get', 'calm'], 2.5, 1.5], 'circle-stroke-color': ['case', ['get', 'calm'], colour, c.edge],
  };
}

/**
 * map, ml: the map and its library; dom: { status, list, quiet, quietTitle, quietList, credit }; t: () => texts; lang: () => language;
 * scheme: () => 'dark' or 'light', the map underneath; bbox: of the region; onShow: called before a box opens; onState: called after the words of the panel change; onList: called after each try for a new list; source: gets the list (for tests).
 */
export function createFires({ map, ml, dom, t, lang, scheme, bbox, onShow = () => {}, onState = () => {}, onList = () => {}, source = getOccurrences, clock = Date.now, doc = document }) {
  const s = { active: false, styled: false, list: null, error: null, asked: -Infinity, busy: false, timer: null, popup: null, shown: null };
  const locale = () => formatLocale(lang());

  // ---------- map ----------

  function draw() {
    if (!s.styled) return;
    const data = toPoints(s.list?.fires ?? []), have = map.getSource(FIRES);
    if (have) have.setData(data);
    else {
      map.addSource(FIRES, { type: 'geojson', data });
      map.addLayer({ id: FIRES, type: 'circle', source: FIRES, layout: { 'circle-sort-key': ['get', 'rank'], visibility: s.active ? 'visible' : 'none' }, paint: paintOf(scheme()) });
    }
  }

  /** Fires stay above every other layer, whatever is added later. */
  function raise() {
    if (map.getLayer(FIRES) && map.getLayersOrder().at(-1) !== FIRES) map.moveLayer(FIRES);
  }

  function restyle() {
    if (map.getLayer(FIRES)) for (const [key, value] of Object.entries(paintOf(scheme()))) map.setPaintProperty(FIRES, key, value);
  }

  function find(point) {
    if (!s.active || !map.getLayer(FIRES)) return null;
    const [hit] = map.queryRenderedFeatures([[point.x - REACH, point.y - REACH], [point.x + REACH, point.y + REACH]], { layers: [FIRES] });
    return (hit && s.list?.fires.find((f) => f.id === hit.properties.id)) ?? null;
  }

  // ---------- box ----------

  function close() {
    if (!s.popup) return false;
    s.popup.remove();
    s.popup = s.shown = null;
    return true;
  }

  function show(fire) {
    close();
    onShow();
    const lngLat = { lng: fire.lon, lat: fire.lat };
    const lines = describeFire(fire, { t: t(), locale: locale(), now: clock() });
    s.popup = new ml.Popup({ closeButton: false, closeOnClick: false, focusAfterOpen: false, maxWidth: '260px', offset: 6, className: 'building-popup fire-popup' })
      .setLngLat(lngLat).setDOMContent(boxContent({ lines, lngLat, closeText: t()('fires.close'), close, doc })).addTo(map);
    s.popup.getElement().style.setProperty('--pick', (COLOURS[scheme()] ?? COLOURS.dark)[fire.kind === 'fire' ? 'fire' : 'quiet']);
    s.shown = fire;
  }

  /** Opens the box of the fire at this place of the screen. False when there is none. */
  function open({ point }) {
    close();
    const fire = find(point);
    if (fire) show(fire);
    return fire !== null;
  }

  /** After a new list: the open box says what is known now, or goes away with its fire. */
  function refreshBox() {
    if (!s.shown) return;
    const now = s.list.fires.find((f) => f.id === s.shown.id);
    if (!now || now.lon === null) close();
    else if (JSON.stringify(now) !== JSON.stringify(s.shown)) show(now);
  }

  // ---------- panel ----------

  const make = (tag, text, cls) => { const e = doc.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };

  function row(fire) {
    const item = make('li'), press = make('button', undefined, `fire-row ${fire.kind === 'fire' ? 'wild' : 'quiet'}${fire.calm ? ' calm' : ''}`);
    press.type = 'button';
    press.dataset.fire = fire.id;
    const people = fire.people === null ? '' : ` · ${t()('fires.people', { n: new Intl.NumberFormat(locale()).format(fire.people) })}`;
    press.append(make('strong', placeName(fire) || t()('fires.unknown')), make('span', `${natureWord(fire, t())} · ${stateWord(fire, t())}${people}`));
    if (fire.lon === null) { press.disabled = true; press.title = t()('fires.no_place'); }
    press.addEventListener('click', () => {
      map.flyTo({ center: [fire.lon, fire.lat], zoom: Math.max(map.getZoom(), CLOSE_ZOOM) });
      show(fire);
    });
    item.append(press);
    return item;
  }

  /** Is there something wrong with what is shown, that the page must say even with the panel closed? */
  const trouble = () => ['failed', 'kept', 'clock', 'stale'].includes(condition(s, clock())) || Boolean(s.list?.unread || s.list?.partial);

  function render() {
    const now = clock(), is = condition(s, now), fires = s.list?.fires ?? [];
    // A rural fire of a kind that Argus does not know stays in the open list, and is never passed over by "no active wildfires".
    const wild = fires.filter((f) => f.kind === 'fire'), other = fires.filter((f) => f.kind === 'other'), quiet = fires.filter((f) => f.kind !== 'fire' && f.kind !== 'other');
    const age = s.list ? when(s.list.updated, now, locale()) : '';
    const say = [];
    if (is !== 'ok') say.push(t()(`fires.${is}`, { time: age }));
    // "No active fires" is said only of a list that is whole and new.
    if (wild.length) say.push(t()(wild.length === 1 ? 'fires.one' : 'fires.many', { n: wild.length }));
    else if (is === 'ok' && !s.list.unread && !s.list.partial && !other.length) say.push(t()('fires.none'));
    if (other.length) say.push(t()('fires.other', { n: other.length }));
    if (s.list?.unread) say.push(t()('fires.unread', { n: s.list.unread }));
    if (s.list?.partial) say.push(t()('fires.partial'));
    const words = say.join(' ');
    if (dom.status.textContent !== words) dom.status.textContent = words; // it is read aloud when it changes
    dom.status.classList.toggle('error', ['failed', 'clock', 'stale'].includes(is));
    const focus = doc.activeElement?.dataset?.fire; // the rows are made anew: the keyboard stays where it was
    dom.list.replaceChildren(...wild.map(row), ...other.map(row));
    dom.quiet.hidden = !quiet.length;
    dom.quietTitle.textContent = t()('fires.quiet', { n: quiet.length });
    dom.quietList.replaceChildren(...quiet.map(row));
    if (focus) [...dom.list.children, ...dom.quietList.children].map((li) => li.children[0]).find((b) => b.dataset.fire === focus)?.focus();
    dom.credit.textContent = s.list ? t()('fires.credit', { time: age }) : '';
    onState();
  }

  // ---------- the list ----------

  async function renew() {
    if (s.busy) return;
    s.busy = true;
    s.asked = clock();
    try {
      s.list = await source({ bbox });
      s.error = null;
    } catch (err) {
      console.warn('Fires:', err && err.message);
      s.error = err;
    }
    s.busy = false;
    render();
    if (!s.error) {
      draw();
      refreshBox();
    }
    onList();
  }

  /** Only while Vigil is open and the page is seen: a page left behind asks for nothing. */
  function plan() {
    clearTimeout(s.timer);
    s.timer = null;
    if (!s.active || doc.hidden) return;
    const wait = Math.max(0, s.asked + RENEW_MS - clock());
    s.timer = setTimeout(async () => { await renew(); plan(); }, wait);
  }

  function setActive(on) {
    s.active = on;
    if (!on) close();
    if (map.getLayer(FIRES)) map.setLayoutProperty(FIRES, 'visibility', on ? 'visible' : 'none');
    plan();
  }

  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) render(); plan(); });

  /** The last list and what it can tell: 'whole' (all that is open), 'waiting' (no answer yet) or 'unsure' (failed, old or not complete). */
  function current() {
    const known = ['ok', 'kept'].includes(condition(s, clock())) && !s.list.unread && !s.list.partial;
    return { fires: s.list?.fires ?? [], state: known ? 'whole' : s.list || s.error ? 'unsure' : 'waiting' };
  }

  return {
    current, open, close, setActive, render, restyle, trouble, over: (point) => find(point) !== null,
    styled() { s.styled = true; draw(); map.on('styledata', raise); },
  };
}
