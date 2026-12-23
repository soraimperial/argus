// The weather maps and the rain radar on screen: the picker, the bar with the time and the colour key, and the drawing on the map.
// Calculation: synoptic.js. Downloads: synoptic-load.js. Radar pictures: radar.js. Nothing is asked for until a map is picked.
import { formatLocale } from './i18n.js';
import { arrows, centres, drawnArea, GROUPS, isolines, LAST_STEP, MAPS, modelOf, numbers, prepare, shadePicture, STEP_HOURS, windowOf } from './synoptic.js';
import { createSource } from './synoptic-load.js';
import { createRadar, CREDIT as RADAR_CREDIT, EVERY, isOld, KEY, placement, WINDOW } from './radar.js';

const HOUR_MS = 3600000;
const MINUTE_MS = 60000;
const RADAR = 'radar', RADAR_CHECK_MS = MINUTE_MS;
const FRAME_MS = 700, RADAR_FRAME_MS = 300; // shortest time a picture stays when the maps play
const OPACITY = 0.72; // lets the basemap through
const LABEL_EVERY = 70; // one label for so many points of a line
const MAX_LABELS = 60;
const CENTRES_FROM = 15; // highs and lows are marked when at least so many degrees are on screen
const CREDIT = '© 2026 <a href="https://www.ecmwf.int" target="_blank" rel="noopener noreferrer">ECMWF</a> open data, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>, modified, without liability of ECMWF; GFS: NOAA/NCEP'; // in the credits of the map, beside the others
const PICTURE = 'weather-map', LINES = 'weather-map-lines', ARROWS = 'weather-map-arrows';

// The steps of the slider: forecast hours of a run, or minutes of the radar's last 3 hours.
const HOURS = { unit: HOUR_MS, every: STEP_HOURS, last: LAST_STEP }, MINUTES = { unit: MINUTE_MS, every: EVERY, last: WINDOW };
const timesOf = (id) => (id === RADAR ? MINUTES : HOURS);

/** The forecast hour whose time is nearest to now, on the steps of the maps. */
export function stepNow(run, now) {
  return Math.min(LAST_STEP, Math.max(0, Math.round((now - run) / HOUR_MS / STEP_HOURS) * STEP_HOURS));
}

/** The colour key: [{ colour (null = see-through), label ('' = none) }], the label is the band's lower limit. */
export function keyOf({ limits, colours, every }) {
  return colours.map((colour, i) => ({ colour, label: i > 0 && (i - 1) % every === 0 ? String(limits[i - 1]) : '' }));
}

const lineFeature = (coordinates, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'MultiLineString', coordinates } });

/**
 * dom: { button, picker, bar, title, time, slider, play, back, next, key, status, close }. t(key, values) and lang() give the words.
 * Returns { render, setActive }: render is called when the language changes, setActive(false) takes the weather off the map until setActive(true).
 */
export function createWeatherMaps({ map, ml, dom, t, lang, source = createSource(), radar = createRadar() }) {
  const s = { id: null, run: null, step: 0, drawn: null, playing: false, ctrl: null, status: '', url: null, picture: 0, markers: [], timer: null, flat: true, active: true };
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const when = (ms) => `${new Intl.DateTimeFormat(formatLocale(lang()), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' }).format(new Date(ms))} UTC`;

  const timeOf = ({ id, run, step }) => run + step * timesOf(id).unit;

  function renderPicker() {
    dom.picker.replaceChildren(...Object.entries({ ...GROUPS, observed: [RADAR] }).flatMap(([group, ids]) => {
      const row = el('div', undefined, 'syn-group');
      row.append(...ids.map((id) => {
        const b = el('button', t(`syn.map_${id}`));
        b.type = 'button';
        b.setAttribute('aria-pressed', String(id === s.id));
        b.addEventListener('click', () => pick(id === s.id ? null : id));
        return b;
      }));
      return [el('h3', t(`syn.group_${group}`)), row];
    }));
  }

  function renderBar() {
    dom.bar.hidden = !s.id;
    dom.button.setAttribute('aria-pressed', String(!!s.id));
    if (!s.id) return;
    const shown = s.drawn ?? { id: s.id }, { every, last } = timesOf(s.id), say = (key) => t(`syn.${s.id === RADAR ? 'radar_' : ''}${key}`);
    dom.title.textContent = dom.title.title = t(`syn.title_${shown.id}`);
    dom.time.textContent = s.run === null ? '' : when(timeOf(s)) + (s.id === RADAR ? '' : ` (+${s.step} h)`);
    dom.slider.max = String(last); dom.slider.step = String(every); // before the value, which they limit
    dom.slider.value = String(s.step);
    dom.slider.disabled = dom.play.disabled = s.run === null;
    dom.back.disabled = s.run === null || s.step <= 0;
    dom.next.disabled = s.run === null || s.step >= last;
    for (const k of ['back', 'next']) { dom[k].title = say(k); dom[k].setAttribute('aria-label', dom[k].title); }
    dom.slider.setAttribute('aria-label', say('time'));
    dom.play.textContent = s.playing ? '❚❚' : '▶';
    dom.play.title = s.playing ? t('syn.pause') : say('play');
    dom.play.setAttribute('aria-label', dom.play.title);
    const shade = shown.id === RADAR ? KEY : MAPS[shown.id].shade;
    dom.key.replaceChildren(...keyOf(shade).map(({ colour, label }) => {
      const band = el('span', undefined, 'syn-band'), swatch = el('span', undefined, 'syn-swatch');
      if (colour) swatch.style.background = `rgb(${colour.join(',')})`;
      band.append(swatch, el('span', label));
      return band;
    }), el('span', shade.unit || shade.top, 'syn-unit'));
    if (!s.status && s.id === RADAR && s.run !== null) {
      dom.status.textContent = t(!s.flat ? 'syn.radar_flat' : isOld(s.run + WINDOW * MINUTE_MS, Date.now()) ? 'syn.radar_old' : 'syn.radar_status');
      return;
    }
    dom.status.textContent = s.status ? `${t(s.status)}${s.reason ? ` (${s.reason})` : ''}` : s.run === null ? '' : t('syn.run', { model: t(`syn.model_${modelOf(shown.id)}`), time: when(s.run) });
  }

  // ---------- on the map ----------

  function clearMarkers() { for (const m of s.markers.splice(0)) m.remove(); }

  function mark(text, lngLat, cls) {
    s.markers.push(new ml.Marker({ element: el('span', text, cls), opacityWhenCovered: '1' }).setLngLat(lngLat).addTo(map));
  }

  // The weather goes over the basemap and pictures, and under a simulated fire.
  const under = () => (map.getLayer('sim') ? 'sim' : undefined);

  function setLines(id, data, layers) {
    const src = map.getSource(id);
    if (src) { src.setData(data); return; }
    map.addSource(id, { type: 'geojson', data, ...(id === LINES && { attribution: CREDIT }) });
    layers.forEach((paint, i) => map.addLayer({ id: `${id}-${i}`, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint }, under()));
  }

  const all = (features) => ({ type: 'FeatureCollection', features });

  function drawLines(area) {
    clearMarkers();
    const m = MAPS[s.drawn.id], { line, arrows: winds } = s.drawn.parts, features = [];
    if (line) {
      const g = windowOf(line, area);
      for (const level of m.lines.levels) {
        const lines = isolines(g, level);
        if (!lines.length) continue;
        features.push(lineFeature(lines, { bold: level % m.lines.bold === 0 }));
        for (const l of lines) for (let i = LABEL_EVERY >> 1; i < l.length && s.markers.length < MAX_LABELS; i += LABEL_EVERY) mark(String(level), l[i], 'syn-label');
      }
      if (m.lines.centres && area[2] - area[0] >= CENTRES_FROM) for (const c of centres(g)) mark(`${t(c.high ? 'syn.high' : 'syn.low')} ${Math.round(c.value)}`, [c.lon, c.lat], 'syn-centre');
    }
    if (s.drawn.parts.numbers) for (const n of numbers(s.drawn.parts.numbers, area)) mark(n.text, [n.lon, n.lat], 'syn-number');
    const width = (more) => ['case', ['get', 'bold'], 2.4 + more, 1.3 + more];
    setLines(LINES, all(features), [{ 'line-color': '#222', 'line-width': width(1.6), 'line-opacity': 0.55 }, { 'line-color': '#fff', 'line-width': width(0) }]);
    const marks = winds.map((a) => lineFeature(arrows(a.u, a.v, area), { colour: a.colour, edge: a.colour === '#111' ? '#fff' : '#222' }));
    setLines(ARROWS, all(marks), [{ 'line-color': ['get', 'edge'], 'line-width': 3.4, 'line-opacity': 0.6 }, { 'line-color': ['get', 'colour'], 'line-width': 1.7 }]);
  }

  /** Lays the radar picture on the map. It cannot follow the relief or a tilted map, so it is hidden there. */
  function placeRadar() {
    if (s.drawn?.id !== RADAR) return;
    const flat = !map.getTerrain() && map.getPitch() < 0.5, { img } = s.drawn;
    img.hidden = !flat;
    if (flat) img.style.transform = placement((p) => map.project(p));
    if (flat !== s.flat) { s.flat = flat; renderBar(); }
  }

  function drawRadar() {
    const { img } = s.drawn;
    if (s.img !== img) {
      img.className = 'syn-radar';
      map.getCanvas().after(img); // over the map, under its markers
      if (s.img) s.img.remove();
      s.img = img;
    }
    if (!map.getSource(RADAR)) { // an empty layer: it carries the credit
      map.addSource(RADAR, { type: 'geojson', data: all([]), attribution: RADAR_CREDIT });
      map.addLayer({ id: RADAR, type: 'line', source: RADAR });
    }
    placeRadar();
  }

  function draw() {
    if (!s.drawn) return;
    if (s.drawn.id === RADAR) { drawRadar(); return; }
    const b = map.getBounds(), area = drawnArea([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
    const { px, width, height } = shadePicture(s.drawn.parts.shade, area, MAPS[s.drawn.id].shade);
    const canvas = document.createElement('canvas'), token = ++s.picture;
    canvas.width = width; canvas.height = height;
    canvas.getContext('2d').putImageData(new ImageData(px, width, height), 0, 0);
    canvas.toBlob((blob) => {
      if (!blob || token !== s.picture || !s.drawn) return; // a newer picture is on its way, or the map was closed
      const url = URL.createObjectURL(blob), old = s.url, [w, so, e, n] = area;
      const coordinates = [[w, n], [e, n], [e, so], [w, so]];
      s.url = url;
      const src = map.getSource(PICTURE);
      if (src) src.updateImage({ url, coordinates });
      else {
        map.addSource(PICTURE, { type: 'image', url, coordinates });
        map.addLayer({ id: PICTURE, type: 'raster', source: PICTURE, paint: { 'raster-opacity': OPACITY, 'raster-fade-duration': 0 } }, map.getLayer(`${LINES}-0`) ? `${LINES}-0` : under());
      }
      if (old) setTimeout(() => URL.revokeObjectURL(old), 2000);
    });
    drawLines(area);
  }

  function clear() {
    s.picture++;
    s.drawn = null;
    clearMarkers();
    if (s.img) { s.img.remove(); s.img = null; }
    for (const id of [PICTURE, RADAR, ...[LINES, ARROWS].flatMap((x) => [`${x}-0`, `${x}-1`])]) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of [PICTURE, RADAR, LINES, ARROWS]) if (map.getSource(id)) map.removeSource(id);
    if (s.url) { URL.revokeObjectURL(s.url); s.url = null; }
  }

  // ---------- choosing a map and an hour ----------

  /** The newest run or the start of the radar's 3 hours, set in s with the step that keeps the time on screen. False when given up. */
  async function findTimes(id, signal) {
    const run = id === RADAR ? await radar.newest(signal) - WINDOW * MINUTE_MS : await source.newestRun(modelOf(id), signal);
    if (signal.aborted) return false;
    if (s.run === run) return true;
    const time = s.run === null ? Date.now() : timeOf(s);
    if (id !== RADAR) s.step = stepNow(run, time);
    // At the newest picture it stays at the newest.
    else if (s.run === null || s.step >= WINDOW) s.step = WINDOW;
    else s.step = Math.min(WINDOW, Math.max(0, (time - run) / MINUTE_MS));
    s.run = run;
    renderBar();
    return true;
  }

  /** Loads and draws the chosen map and hour. True when it is on the map; false when it failed or something else was chosen meanwhile; null when the radar has no picture of that time. */
  async function show() {
    if (s.ctrl) s.ctrl.abort();
    const ctrl = new AbortController(), { id } = s;
    s.ctrl = ctrl;
    s.status = 'syn.loading';
    s.reason = '';
    renderBar();
    try {
      if (!await findTimes(id, ctrl.signal)) return false;
      const { run, step } = s;
      const got = id === RADAR ? { img: await radar.picture(timeOf(s), ctrl.signal) } : { parts: prepare(id, await source.load(id, run, step, ctrl.signal)) };
      if (ctrl.signal.aborted) return false;
      if (s.drawn && (s.drawn.id === RADAR) !== (id === RADAR)) clear();
      s.drawn = { id, run, step, ...got };
      s.status = '';
      draw();
      renderBar();
      return true;
    } catch (err) {
      if (ctrl.signal.aborted) return false;
      if (id === RADAR && s.run !== null && err.code === 'MISSING') { // no picture is better than one of another time
        clear();
        s.status = 'syn.radar_missing';
        renderBar();
        return null;
      }
      console.warn('weather map:', err);
      s.status = id === RADAR ? 'syn.radar_error' : 'syn.error';
      s.reason = err.status || err.code || '';
      s.playing = false;
      if (s.drawn) { s.id = s.drawn.id; s.run = s.drawn.run; s.step = s.drawn.step; watch(s.id); renderPicker(); } // the bar goes back to what is still on the map
      renderBar();
      return false;
    }
  }

  /** The check for newer pictures runs only while the radar is chosen. */
  function watch(id) {
    clearInterval(s.timer);
    s.timer = id === RADAR ? setInterval(refreshRadar, RADAR_CHECK_MS) : null;
  }

  /** While the newest radar picture is on screen, looks for a newer one. */
  async function refreshRadar() {
    const idle = () => s.active && s.id === RADAR && !s.playing && s.status !== 'syn.loading' && (s.run === null || s.step >= WINDOW);
    if (!idle() || document.hidden) return;
    const time = await radar.newest().catch(() => null);
    if (!idle()) return;
    if (time !== null && (!s.drawn || time - WINDOW * MINUTE_MS !== s.run)) show(); else renderBar();
  }

  function pick(id) {
    if (id === RADAR || s.id === RADAR) s.run = null; // the two have no times in common
    watch(id);
    s.id = id;
    s.playing = false;
    dom.picker.hidden = true;
    dom.button.setAttribute('aria-expanded', 'false');
    if (id) show();
    else { if (s.ctrl) s.ctrl.abort(); clear(); renderBar(); }
    renderPicker();
  }

  function goTo(step) {
    s.playing = false;
    s.step = Math.min(timesOf(s.id).last, Math.max(0, step));
    show();
  }

  async function play() {
    if (s.playing) { s.playing = false; renderBar(); return; }
    s.playing = true;
    const { every, last } = timesOf(s.id), frame = s.id === RADAR ? RADAR_FRAME_MS : FRAME_MS;
    if (s.step >= last) s.step = -every; // at the end: again from the start
    while (s.playing && s.step < last) {
      s.step += every;
      const [ok] = await Promise.all([show(), new Promise((resolve) => setTimeout(resolve, frame))]);
      if (ok === false) return; // stopped by another choice, or by an error, which show() has written
    }
    s.playing = false;
    renderBar();
  }

  dom.slider.min = '0';
  dom.button.addEventListener('click', () => {
    dom.picker.hidden = !dom.picker.hidden;
    dom.button.setAttribute('aria-expanded', String(!dom.picker.hidden));
  });
  dom.slider.addEventListener('input', () => { s.playing = false; s.step = Number(dom.slider.value); renderBar(); }); // while it is dragged only the time changes
  dom.slider.addEventListener('change', () => goTo(Number(dom.slider.value)));
  dom.back.addEventListener('click', () => goTo(s.step - timesOf(s.id).every));
  dom.next.addEventListener('click', () => goTo(s.step + timesOf(s.id).every));
  dom.play.addEventListener('click', play);
  dom.close.addEventListener('click', () => pick(null));
  map.on('move', placeRadar);
  map.on('moveend', draw); // the picture is made for the area on screen, so it stays sharp when zoomed

  function render() { renderPicker(); renderBar(); if (s.drawn) draw(); }

  /** Another tab opened or closed over the weather: the chosen map and hour are kept and come back. */
  function setActive(on) {
    if (on === s.active) return;
    s.active = on;
    if (on) { if (s.id) { watch(s.id); show(); } return; }
    s.playing = false;
    if (s.ctrl) s.ctrl.abort();
    clearInterval(s.timer);
    clear();
    dom.picker.hidden = true;
    dom.button.setAttribute('aria-expanded', 'false');
  }

  return { render, setActive };
}
