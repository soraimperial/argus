// The satellite hotspots of Vigil: yellow squares on the map. The file and the words: hotspots.js; the switch, the panel and the box: live-view.js.
import { FIRES } from './fires-view.js';
import { describeHotspot, getHotspots, recent, toPoints } from './hotspots.js';
import { createLive } from './live-view.js';

export { RENEW_MS } from './live-view.js';
export const HOTSPOTS = 'hotspots';
const YELLOW = '#ffd23f'; // satellite detections, on both maps; only the edge changes
const EDGE = Object.freeze({ dark: '#07090a', light: '#5c4300' });
const FADE = ['match', ['get', 'age'], 0, 1, 1, 0.65, 0.35]; // as the legend in app.css

/** A yellow square with a thin edge, as the picture the map library takes (28 pixels wide, drawn at half that size on screen). */
export function square(scheme) {
  const width = 28, border = 3, data = new Uint8Array(width * width * 4), rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const inside = rgb(YELLOW), edge = rgb(EDGE[scheme] ?? EDGE.dark), rim = (v) => v < border || v >= width - border;
  for (let i = 0; i < width * width; i++) data.set([...(rim(i % width) || rim(Math.floor(i / width)) ? edge : inside), 255], i * 4);
  return { width, height: width, data };
}
const pictureOf = (scheme) => `${HOTSPOTS}-${scheme === 'light' ? 'light' : 'dark'}`;

export const layerOf = (scheme) => ({
  id: HOTSPOTS, type: 'symbol', paint: { 'icon-opacity': FADE },
  layout: { 'icon-image': pictureOf(scheme), 'icon-size': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 12, 0.85], 'symbol-sort-key': ['get', 'rank'],
    'icon-allow-overlap': true, 'icon-ignore-placement': true }, // every hotspot is drawn, and none hides a place name
});

const KIND = Object.freeze({
  words: 'hotspots', source: HOTSPOTS, under: [FIRES], reach: 4, pick: () => YELLOW, get: getHotspots, items: recent, toMap: toPoints, describe: describeHotspot,
  layers: (scheme) => [layerOf(scheme)], pictures: () => ['dark', 'light'].map((scheme) => [pictureOf(scheme), square(scheme)]),
  place: (h) => ({ lng: h.lon, lat: h.lat }),
});

/** page: see createLive in live-view.js. */
export const createHotspots = (page) => createLive(KIND, page);
