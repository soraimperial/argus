// What the map shows of a run (arrival hour or a behaviour), its colour key, and the values written on the hour
// contours. Text goes in through textContent, colours through the style object.
import { formatLocale } from './i18n.js';
import { arrivalPixels, hourColours, valuePixels, quarterSteps, semaphoreColours } from './render.js';
import { MODE_COLOURS, finalEdge, joinSegments } from './compare.js';
import { burntAreaPerHour, growingHours, hourContours, highPerHour, majorPaths, INTENSITY_LIMITS } from './simulation.js';

// Flame length (m): the lower limits of the moderate, high and very high classes of the Portuguese table.
export const FLAME_LIMITS = Object.freeze([1.4, 2.6, 3.6]);
// Rate of spread (m/min): the lower limits of the second to sixth colour.
export const SPEED_LIMITS = Object.freeze([5, 15, 20, 50, 100]);
const SIXTH_COLOUR = [77, 0, 0]; // beyond the five semaphore colours, for the fastest speeds
export const MAP_LAYERS = Object.freeze(['hour', 'class', 'rate', 'flame', 'heat']);
const DIGITS = { rate: 1, flame: 1, heat: 0, class: 0 };
const UNITS = { rate: 'm/min', flame: 'm', heat: 'kJ/m\u00b2', class: 'kW/m' };

const format = (lang, digits) => new Intl.NumberFormat(formatLocale(lang), { maximumFractionDigits: digits });

/** The picture of a layer and its key: { px, key: [[rgb, label]] }. */
export function layerPicture(r, layer, { t, lang }) {
  const { T, nx, ny, hours } = r;
  if (layer === 'hour') {
    // From red to green over the hours until the fire last reached new ground: it can wait or stop before the run ends.
    const grew = growingHours(T, hours), last = grew[grew.length - 1] + 1, cols = hourColours(last);
    // Only hours with ground of their colour; five entries when there are many.
    const steps = grew.length <= 6 ? grew : [...new Set([0, 1, 2, 3, 4].map((k) => grew[Math.round(k * (grew.length - 1) / 4)]))];
    return { px: arrivalPixels(T, nx, ny, last), key: steps.map((h) => [cols[h], t('sim.hours_mark', { n: h + 1 })]) };
  }
  if (layer === 'class') {
    const colours = semaphoreColours();
    return { px: valuePixels(r.intensity, nx, ny, INTENSITY_LIMITS, colours), key: colours.map((c, n) => [c, t('sim.class_' + n)]) };
  }
  if (!MAP_LAYERS.includes(layer)) throw new RangeError('unknown map layer');
  const colours = layer === 'rate' ? [...semaphoreColours(), SIXTH_COLOUR] : semaphoreColours();
  const values = r[layer];
  // Speed and flame length have fixed classes; heat has none, so its colours are quarters of this run.
  const fixed = { rate: SPEED_LIMITS, flame: FLAME_LIMITS }[layer];
  const steps = fixed ? { limits: fixed } : quarterSteps(values);
  if (!steps) return { px: new Uint8ClampedArray(nx * ny * 4), key: [] };
  const nf = format(lang, DIGITS[layer]);
  const { limits } = steps;
  const labels = !limits.length ? [nf.format(steps.min)]
    : [`<${nf.format(limits[0])}`, ...limits.slice(1).map((to, n) => `${nf.format(limits[n])}\u2013${nf.format(to)}`), `\u2265${nf.format(limits[limits.length - 1])}`];
  return { px: valuePixels(values, nx, ny, limits, colours), key: labels.map((label, n) => [colours[n], label]) };
}

export const PATH_COLOUR = [255, 255, 0];
const PATH_SHARE = 0.05; // a route is drawn where it goes on to reach at least this part of the burnt cells

/** Fills a key with one swatch and label per entry. */
export function fillKey(into, key) {
  into.replaceChildren(...key.map(([rgb, label, line]) => {
    const sw = document.createElement('span'), text = document.createElement('span');
    sw.className = line ? 'sw line' : 'sw';
    sw.style.background = `rgb(${rgb.join(',')})`;
    text.className = 'lab';
    text.textContent = label;
    const entry = document.createElement('span'); // swatch and label wrap to a new line together
    entry.className = 'entry';
    entry.append(sw, text);
    return entry;
  }));
}

/**
 * One label per hour contour: { at: [x, y] in cells, text }. Arrival hour: total area burnt by then. Other layers:
 * the high value among the cells first reached in that hour. The label sits where the contour is farthest from the start.
 */
export function contourLabels(r, layer, contours, { t, lang }) {
  const values = layer === 'hour' ? burntAreaPerHour(r.T, r.hours, r.cs)
    : highPerHour(r.T, layer === 'class' ? r.intensity : r[layer], r.hours);
  const nf = format(lang, layer === 'hour' ? 1 : DIGITS[layer]);
  const unit = layer === 'hour' ? t('sim.area_unit') : UNITS[layer];
  const [x0, y0] = r.grid.centreCell.map((v) => v + 0.5);
  const far = ([x, y]) => Math.hypot(x - x0, y - y0);
  return contours.flatMap((lines, h) => {
    if (!lines.length || values[h] === null) return [];
    let at = lines[0][0];
    for (const [p] of lines) if (far(p) > far(at)) at = p;
    return [{ at, text: `${t('sim.hours_after', { n: h + 1 })} \u00b7 ${nf.format(values[h])} ${unit}` }];
  });
}

/** The hour contours of a run. An hour in which the fire reached no new ground has none: its edge is that of the hour before. */
export function contoursOf(r) {
  const grew = new Set(growingHours(r.T, r.hours));
  return hourContours(r.T, r.nx, r.ny, r.hours).map((lines, h) => (grew.has(h) ? lines : []));
}

// Grid coordinates (cells from the north west corner) to longitude and latitude.
function placer(r) {
  const [[west, north], [east], [, south]] = r.grid.corners;
  return ([x, y]) => [west + (x / r.nx) * (east - west), north - (y / r.ny) * (north - south)];
}

const asLines = (lines) => ({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines } });

/**
 * A small still map of the run in `into`: the main map's layers, framed on the fire, flat and north up. The contour
 * values are not copied, only the lines. url: the picture of the fire now on the main map.
 */
export function fireThumbnail({ map, ml, into, bounds, start, url, corners }) {
  const style = { ...map.getStyle() };
  for (const key of ['terrain', 'sky', 'center', 'zoom', 'bearing', 'pitch']) delete style[key];
  if (url) style.sources = { ...style.sources, sim: { type: 'image', url, coordinates: corners } };
  const small = new ml.Map({
    container: into, style, bounds, fitBoundsOptions: { padding: 24, maxZoom: 16 },
    interactive: false, attributionControl: { compact: true },
  });
  new ml.Marker({ color: '#2563eb', scale: 0.7, opacityWhenCovered: '1' }).setLngLat(start).addTo(small);
  return small;
}

/** Draws the major travel paths, yellow with a dark edge so they show over every colour, or removes them. */
export function drawPaths(map, r, show) {
  const place = placer(r);
  const data = asLines(show ? majorPaths(r.T, r.from, r.nx, PATH_SHARE).map((line) => line.map(place)) : []);
  const source = map.getSource('sim-paths');
  if (source) source.setData(data);
  else if (show) {
    map.addSource('sim-paths', { type: 'geojson', data });
    for (const [id, colour, width] of [['sim-paths-edge', '#111', 5], ['sim-paths', `rgb(${PATH_COLOUR.join(',')})`, 2.5]]) {
      map.addLayer({ id, type: 'line', source: 'sim-paths', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': colour, 'line-width': width } });
    }
  }
}

/** Draws the hour contours and their labels, or removes them. markers: the list kept by the caller. */
export function drawContours({ map, ml, markers }, r, layer, show, tools) {
  for (const marker of markers.splice(0)) marker.remove();
  const contours = show ? contoursOf(r) : [];
  const place = placer(r);
  const data = asLines(contours.flatMap((lines) => lines.map((line) => line.map(place))));
  const source = map.getSource('sim-contours');
  if (source) source.setData(data);
  else if (show) {
    map.addSource('sim-contours', { type: 'geojson', data });
    map.addLayer({ id: 'sim-contours', type: 'line', source: 'sim-contours', paint: { 'line-color': '#111', 'line-width': 1.5 } });
  }
  if (!show) return;
  for (const { at, text } of contourLabels(r, layer, contours, tools)) {
    const node = document.createElement('span');
    node.className = 'contour-label';
    node.textContent = text;
    markers.push(new ml.Marker({ element: node, opacityWhenCovered: '1' }).setLngLat(place(at)).addTo(map));
  }
}

/**
 * Draws the final edge of an Argus and a Reference run in the colour of each mode, or removes them (runs null). Reference
 * goes on top as a dashed line, so that both show where they run together.
 */
export function drawEdges(map, runs) {
  const feature = ([mode, r]) => {
    const place = placer(r);
    return { ...asLines(joinSegments(finalEdge(r)).map((line) => line.map(place))), properties: { mode } };
  };
  const data = { type: 'FeatureCollection', features: runs ? Object.entries(runs).map(feature) : [] };
  const source = map.getSource('sim-edges');
  if (source) { source.setData(data); return; }
  if (!runs) return;
  map.addSource('sim-edges', { type: 'geojson', data });
  const colour = (mode) => `rgb(${MODE_COLOURS[mode].join(',')})`;
  for (const [id, filter, paint] of [
    ['sim-edges-dark', null, { 'line-color': '#111', 'line-width': 5.5 }],
    ['sim-edges-argus', 'argus', { 'line-color': colour('argus'), 'line-width': 3 }],
    ['sim-edges-reference', 'reference', { 'line-color': colour('reference'), 'line-width': 3, 'line-dasharray': [2, 1.5] }],
  ]) map.addLayer({ id, type: 'line', source: 'sim-edges', ...(filter && { filter: ['==', ['get', 'mode'], filter] }), paint });
}

/** The map layers a simulated fire is made of. */
export const FIRE_LAYERS = Object.freeze(['sim', 'sim-contours', 'sim-paths-edge', 'sim-paths', 'sim-edges-dark', 'sim-edges-argus', 'sim-edges-reference']);
