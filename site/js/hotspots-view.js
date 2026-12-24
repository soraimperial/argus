// The satellite hotspots of Vigil: yellow dots on the map, the box of a chosen one, and their lines in the left panel.
// What is shown comes from hotspots.js; this file only draws it and asks for the file again from time to time.
import { boxContent } from './building-box.js';
import { FIRES } from './fires-view.js';
import { condition, describeHotspot, getHotspots, recent, toPoints } from './hotspots.js';
import { formatLocale } from './i18n.js';
import { when } from './occurrences.js';

export const HOTSPOTS = 'hotspots';
export const RENEW_MS = 10 * 60_000;
const REACH = 4; // pixels around the pointer
const YELLOW = '#ffd23f'; // satellite detections, on both maps; only the edge changes
const EDGE = Object.freeze({ dark: '#07090a', light: '#5c4300' });
const FADE = ['match', ['get', 'age'], 0, 1, 1, 0.65, 0.35]; // as the legend in app.css

export const paintOf = (scheme) => ({
  'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3.5, 12, 6], 'circle-color': YELLOW, 'circle-opacity': FADE,
  'circle-stroke-width': 1, 'circle-stroke-color': EDGE[scheme] ?? EDGE.dark, 'circle-stroke-opacity': FADE,
});

/**
 * map, ml: the map and its library; dom: { on, status, legend, credit }; t: () => texts; lang: () => language; scheme: () => 'dark' or
 * 'light'; bbox: of the region; shown: is the switch on at first; onSwitch(on): to remember it; source: gets the file (for tests).
 */
export function createHotspots({ map, ml, dom, t, lang, scheme, bbox, shown = true, onSwitch = () => {}, source = getHotspots, clock = Date.now, doc = document }) {
  const s = { active: false, on: shown, styled: false, file: null, error: null, asked: -Infinity, busy: false, timer: null, popup: null };
  const visible = () => s.active && s.on;

  function draw() {
    if (!s.styled) return;
    const now = clock(), data = toPoints(recent(s.file, now), now), have = map.getSource(HOTSPOTS);
    if (have) have.setData(data);
    else {
      map.addSource(HOTSPOTS, { type: 'geojson', data });
      map.addLayer({ id: HOTSPOTS, type: 'circle', source: HOTSPOTS, layout: { 'circle-sort-key': ['get', 'rank'], visibility: visible() ? 'visible' : 'none' }, paint: paintOf(scheme()) });
    }
  }

  /** Hotspots stay just under the fires, above every other layer. */
  function raise() {
    if (!map.getLayer(HOTSPOTS)) return;
    const order = map.getLayersOrder(), fires = order.indexOf(FIRES), place = fires < 0 ? order.length - 1 : fires - 1;
    if (order[place] !== HOTSPOTS) map.moveLayer(HOTSPOTS, fires < 0 ? undefined : FIRES);
  }

  function restyle() {
    if (map.getLayer(HOTSPOTS)) map.setPaintProperty(HOTSPOTS, 'circle-stroke-color', paintOf(scheme())['circle-stroke-color']);
  }

  function find(point) {
    if (!visible() || !map.getLayer(HOTSPOTS)) return null;
    const [hit] = map.queryRenderedFeatures([[point.x - REACH, point.y - REACH], [point.x + REACH, point.y + REACH]], { layers: [HOTSPOTS] });
    return (hit && s.file?.spots.find((h) => h.id === hit.properties.id)) ?? null;
  }

  function close() {
    if (!s.popup) return false;
    s.popup.remove();
    s.popup = null;
    return true;
  }

  /** Opens the box of the hotspot at this place of the screen. False when there is none. */
  function open({ point }) {
    close();
    const h = find(point);
    if (!h) return false;
    const lngLat = { lng: h.lon, lat: h.lat }, lines = describeHotspot(h, { t: t(), locale: formatLocale(lang()), now: clock() });
    s.popup = new ml.Popup({ closeButton: false, closeOnClick: false, focusAfterOpen: false, maxWidth: '260px', offset: 6, className: 'building-popup' })
      .setLngLat(lngLat).setDOMContent(boxContent({ lines, lngLat, closeText: t()('hotspots.close'), close, doc })).addTo(map);
    s.popup.getElement().style.setProperty('--pick', YELLOW);
    return true;
  }

  function render() {
    dom.on.checked = s.on;
    for (const part of [dom.status, dom.legend, dom.credit]) part.hidden = !s.on;
    const now = clock(), is = condition(s, now), n = recent(s.file, now).length, time = s.file ? when(s.file.made, now, formatLocale(lang())) : '';
    const say = [];
    if (is !== 'ok') say.push(t()(`hotspots.${is}`, { time }));
    if (n) say.push(t()(n === 1 ? 'hotspots.one' : 'hotspots.many', { n }));
    // "No hotspots" is said only of a file that is whole and new.
    else if (is === 'ok' && !s.file.missing.length) say.push(t()('hotspots.none'));
    if (s.file?.missing.length) say.push(t()('hotspots.missing', { names: s.file.missing.join(', ') }));
    const words = say.join(' ');
    if (dom.status.textContent !== words) dom.status.textContent = words; // it is read aloud when it changes
    dom.status.classList.toggle('error', is === 'failed' || is === 'stale');
    dom.credit.textContent = s.file ? t()('hotspots.credit', { time }) : '';
  }

  async function renew() {
    if (s.busy) return;
    s.busy = true;
    s.asked = clock();
    try {
      const file = await source({ bbox });
      if (file.made !== s.file?.made) close(); // the numbers of the hotspots are those of one file
      s.file = file;
      s.error = null;
    } catch (err) {
      console.warn('Hotspots:', err && err.message);
      s.error = err;
    }
    s.busy = false;
    render();
    draw(); // after a failure too: the hotspots grow older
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
    if (map.getLayer(HOTSPOTS)) map.setLayoutProperty(HOTSPOTS, 'visibility', visible() ? 'visible' : 'none');
    render();
    plan();
  }

  dom.on.addEventListener('change', () => { s.on = dom.on.checked; onSwitch(s.on); update(); });
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) { render(); draw(); } plan(); });

  return {
    open, close, render, restyle, over: (point) => find(point) !== null,
    setActive(on) { s.active = on; update(); },
    styled() { s.styled = true; draw(); map.on('styledata', raise); },
  };
}
