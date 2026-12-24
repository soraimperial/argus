// The experimental perimeters of Vigil: red outlines on the map, thicker where the newest hotspots are. The file and the words: perimeters.js;
// the switch, the panel and the box: live-view.js.
import { FIRES } from './fires-view.js';
import { HOTSPOTS } from './hotspots-view.js';
import { createLive } from './live-view.js';
import { active, describeLeftOut, describePerimeter, getPerimeters, toShapes } from './perimeters.js';

export const PERIMETERS = 'perimeters';
// Red: edge of a real fire. A thin edge in the colour of the ground keeps the line readable on aerial photos.
const COLOURS = Object.freeze({ dark: { red: '#ff4d4d', edge: '#07090a' }, light: { red: '#c80000', edge: '#ffffff' } });
const colours = (scheme) => COLOURS[scheme] ?? COLOURS.dark;

export function layersOf(scheme) {
  const c = colours(scheme), part = (name) => ['==', ['get', 'part'], name], line = (id, name, paint) => ({ id: `${PERIMETERS}-${id}`, type: 'line', filter: part(name), layout: { 'line-join': 'round' }, paint });
  return [
    { id: PERIMETERS, type: 'fill', filter: part('outline'), layout: {}, paint: { 'fill-color': c.red, 'fill-opacity': 0.12 } },
    line('edge', 'outline', { 'line-color': c.edge, 'line-width': 3.5, 'line-opacity': 0.7 }),
    line('line', 'outline', { 'line-color': c.red, 'line-width': 1.5 }),
    line('front', 'front', { 'line-color': c.red, 'line-width': 4 }),
  ];
}

const KIND = Object.freeze({
  words: 'perimeters', source: PERIMETERS, under: [HOTSPOTS, FIRES], reach: 1, pick: (scheme) => colours(scheme).red, get: getPerimeters, items: active,
  toMap: toShapes, describe: describePerimeter, notes: describeLeftOut, layers: layersOf, place: (_f, clicked) => clicked,
});

/** page: see createLive in live-view.js. */
export const createPerimeters = (page) => createLive(KIND, page);
