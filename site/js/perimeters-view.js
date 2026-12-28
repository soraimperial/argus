// The experimental perimeters of Vigil: red outlines on the map, thicker where the newest hotspots are. The file and the words: perimeters.js;
// the switch, the panel and the box: live-view.js.
import { FIRES } from './fires-view.js';
import { HOTSPOTS } from './hotspots-view.js';
import { createLive } from './live-view.js';
import { shownPerimeters } from './fire-match.js';
import { describeLeftOut, describePerimeter, getPerimeters, toShapes } from './perimeters.js';

export const PERIMETERS = 'perimeters';
// Red: edge of a real fire; violet: of a burn; grey: no hotspot in the last 24 hours; dashed: no occurrence known (as the key in app.css). A thin edge in the colour of the ground keeps the line readable on aerial photos.
const COLOURS = Object.freeze({ dark: { active: '#ff4d4d', unconfirmed: '#ff4d4d', burn: '#b48cff', old: '#9aa7ac', edge: '#07090a' }, light: { active: '#c80000', unconfirmed: '#c80000', burn: '#6a3fb5', old: '#555555', edge: '#ffffff' } });
const colours = (scheme) => COLOURS[scheme] ?? COLOURS.dark;

export function layersOf(scheme) {
  const c = colours(scheme), look = ['match', ['get', 'look'], 'burn', c.burn, 'old', c.old, c.active], part = (name) => ['==', ['get', 'part'], name], line = (id, name, paint) => ({ id: `${PERIMETERS}-${id}`, type: 'line', filter: part(name), layout: { 'line-join': 'round' }, paint });
  // A dash cannot depend on the fire within one layer, so solid and dashed lines are layers of their own.
  const alone = ['==', ['get', 'look'], 'unconfirmed'], solid = (l) => ({ ...l, filter: ['all', l.filter, ['!', alone]] });
  const dashed = (l) => ({ ...l, id: `${l.id}-dashed`, filter: ['all', l.filter, alone], paint: { ...l.paint, 'line-dasharray': [2.5, 1.5] } });
  const outline = line('line', 'outline', { 'line-color': look, 'line-width': 1.5 }), front = line('front', 'front', { 'line-color': look, 'line-width': 4 });
  return [
    { id: PERIMETERS, type: 'fill', filter: part('outline'), layout: {}, paint: { 'fill-color': look, 'fill-opacity': 0.12 } },
    line('edge', 'outline', { 'line-color': c.edge, 'line-width': 3.5, 'line-opacity': 0.7 }),
    solid(outline), dashed(outline), solid(front), dashed(front),
  ];
}

const KIND = Object.freeze({
  words: 'perimeters', source: PERIMETERS, under: [HOTSPOTS, FIRES], reach: 1, pick: (scheme, { look }) => colours(scheme)[look], get: getPerimeters,
  toMap: toShapes, describe: describePerimeter, notes: describeLeftOut, layers: layersOf, place: (_f, clicked) => clicked,
});

/** page: see createLive in live-view.js; occurrences(): the list of open occurrences and its state (current() of fires-view.js). */
export const createPerimeters = ({ occurrences = () => null, ...page }) => createLive({ ...KIND, items: (file, now) => shownPerimeters(file, now, occurrences()) }, page);
