// The weather maps on screen: the picker, the bar with the time and the colour key, and the drawing on the map.
// Calculation: synoptic.js. Downloads: synoptic-load.js. Nothing is asked for until a map is picked.
import { formatLocale } from './i18n.js';
import { arrows, centres, drawnArea, GROUPS, isolines, LAST_STEP, MAPS, modelOf, numbers, prepare, shadePicture, STEP_HOURS, windowOf } from './synoptic.js';
import { createSource } from './synoptic-load.js';

const HOUR_MS = 3600000;
const FRAME_MS = 700; // shortest time a picture stays when the maps play
const OPACITY = 0.72; // lets the basemap through
const LABEL_EVERY = 70; // one label for so many points of a line
const MAX_LABELS = 60;
const CENTRES_FROM = 15; // highs and lows are marked when at least so many degrees are on screen
const CREDIT = '© 2026 <a href="https://www.ecmwf.int" target="_blank" rel="noopener noreferrer">ECMWF</a> open data, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>, modified, without liability of ECMWF; GFS: NOAA/NCEP'; // in the credits of the map, beside the others
const PICTURE = 'weather-map', LINES = 'weather-map-lines', ARROWS = 'weather-map-arrows';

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
 * Returns { render } to be called when the language changes.
 */
export function createWeatherMaps({ map, ml, dom, t, lang, source = createSource() }) {
  const s = { id: null, run: null, step: 0, drawn: null, playing: false, ctrl: null, status: '', url: null, picture: 0, markers: [] };
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const when = (ms) => `${new Intl.DateTimeFormat(formatLocale(lang()), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' }).format(new Date(ms))} UTC`;

  function renderPicker() {
    dom.picker.replaceChildren(...Object.entries(GROUPS).flatMap(([group, ids]) => {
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
    const shown = s.drawn ?? { id: s.id };
    dom.title.textContent = dom.title.title = t(`syn.title_${shown.id}`);
    dom.time.textContent = s.run === null ? '' : `${when(s.run + s.step * HOUR_MS)} (+${s.step} h)`;
    dom.slider.value = String(s.step);
    dom.slider.disabled = dom.play.disabled = s.run === null;
    dom.back.disabled = s.run === null || s.step <= 0;
    dom.next.disabled = s.run === null || s.step >= LAST_STEP;
    dom.play.textContent = s.playing ? '❚❚' : '▶';
    dom.play.title = t(s.playing ? 'syn.pause' : 'syn.play');
    dom.play.setAttribute('aria-label', dom.play.title);
    const { shade } = MAPS[shown.id];
    dom.key.replaceChildren(...keyOf(shade).map(({ colour, label }) => {
      const band = el('span', undefined, 'syn-band'), swatch = el('span', undefined, 'syn-swatch');
      if (colour) swatch.style.background = `rgb(${colour.join(',')})`;
      band.append(swatch, el('span', label));
      return band;
    }), el('span', shade.unit || shade.top, 'syn-unit'));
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

  function draw() {
    if (!s.drawn) return;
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
    for (const id of [PICTURE, ...[LINES, ARROWS].flatMap((x) => [`${x}-0`, `${x}-1`])]) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of [PICTURE, LINES, ARROWS]) if (map.getSource(id)) map.removeSource(id);
    if (s.url) { URL.revokeObjectURL(s.url); s.url = null; }
  }

  // ---------- choosing a map and an hour ----------

  /** Loads and draws the chosen map and hour. True when it is on the map; false when it failed or something else was chosen meanwhile. */
  async function show() {
    if (s.ctrl) s.ctrl.abort();
    const ctrl = new AbortController(), { id } = s;
    s.ctrl = ctrl;
    s.status = 'syn.loading';
    s.reason = '';
    renderBar();
    try {
      const run = await source.newestRun(modelOf(id), ctrl.signal);
      if (ctrl.signal.aborted) return false;
      // Another run (a newer one, or of the other model) keeps the time that was on screen.
      if (s.run !== run) { s.step = stepNow(run, s.run === null ? Date.now() : s.run + s.step * HOUR_MS); s.run = run; renderBar(); }
      const { step } = s, fields = await source.load(id, run, step, ctrl.signal);
      if (ctrl.signal.aborted) return false;
      s.drawn = { id, run, step, parts: prepare(id, fields) };
      s.status = '';
      draw();
      renderBar();
      return true;
    } catch (err) {
      if (ctrl.signal.aborted) return false;
      console.warn('weather map:', err);
      s.status = 'syn.error';
      s.reason = err.status || err.code || '';
      s.playing = false;
      if (s.drawn) { s.id = s.drawn.id; s.run = s.drawn.run; s.step = s.drawn.step; renderPicker(); } // the bar goes back to what is still on the map
      renderBar();
      return false;
    }
  }

  function pick(id) {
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
    s.step = Math.min(LAST_STEP, Math.max(0, step));
    show();
  }

  async function play() {
    if (s.playing) { s.playing = false; renderBar(); return; }
    s.playing = true;
    if (s.step >= LAST_STEP) s.step = -STEP_HOURS; // at the end: again from the start
    while (s.playing && s.step < LAST_STEP) {
      s.step += STEP_HOURS;
      const [ok] = await Promise.all([show(), new Promise((resolve) => setTimeout(resolve, FRAME_MS))]);
      if (!ok) return; // stopped by another choice, or by an error, which show() has written
    }
    s.playing = false;
    renderBar();
  }

  dom.slider.min = '0'; dom.slider.max = String(LAST_STEP); dom.slider.step = String(STEP_HOURS);
  dom.button.addEventListener('click', () => {
    dom.picker.hidden = !dom.picker.hidden;
    dom.button.setAttribute('aria-expanded', String(!dom.picker.hidden));
  });
  dom.slider.addEventListener('input', () => { s.playing = false; s.step = Number(dom.slider.value); renderBar(); }); // while it is dragged only the time changes
  dom.slider.addEventListener('change', () => goTo(Number(dom.slider.value)));
  dom.back.addEventListener('click', () => goTo(s.step - STEP_HOURS));
  dom.next.addEventListener('click', () => goTo(s.step + STEP_HOURS));
  dom.play.addEventListener('click', play);
  dom.close.addEventListener('click', () => pick(null));
  map.on('moveend', draw); // the picture is made for the area on screen, so it stays sharp when zoomed

  function render() { renderPicker(); renderBar(); if (s.drawn) draw(); }
  return { render };
}
