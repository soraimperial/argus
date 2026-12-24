// The satellite hotspots of Vigil: yellow dots on the map. The file and the words: hotspots.js; the switch, the panel and the box: live-view.js.
import { FIRES } from './fires-view.js';
import { describeHotspot, getHotspots, recent, toPoints } from './hotspots.js';
import { createLive } from './live-view.js';

export { RENEW_MS } from './live-view.js';
export const HOTSPOTS = 'hotspots';
const YELLOW = '#ffd23f'; // satellite detections, on both maps; only the edge changes
const EDGE = Object.freeze({ dark: '#07090a', light: '#5c4300' });
const FADE = ['match', ['get', 'age'], 0, 1, 1, 0.65, 0.35]; // as the legend in app.css

export const paintOf = (scheme) => ({
  'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3.5, 12, 6], 'circle-color': YELLOW, 'circle-opacity': FADE,
  'circle-stroke-width': 1, 'circle-stroke-color': EDGE[scheme] ?? EDGE.dark, 'circle-stroke-opacity': FADE,
});

const KIND = Object.freeze({
  words: 'hotspots', source: HOTSPOTS, under: [FIRES], reach: 4, pick: () => YELLOW, get: getHotspots, items: recent, toMap: toPoints, describe: describeHotspot,
  layers: (scheme) => [{ id: HOTSPOTS, type: 'circle', layout: { 'circle-sort-key': ['get', 'rank'] }, paint: paintOf(scheme) }],
  place: (h) => ({ lng: h.lon, lat: h.lat }),
});

/** page: see createLive in live-view.js. */
export const createHotspots = (page) => createLive(KIND, page);
