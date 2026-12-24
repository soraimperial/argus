// The tabs of the page and their subtabs: which exist, which are built, and what a click on the map does in each.
// Names are in the locale files (tabs.*). Parts of the page that belong to one tab carry data-in="<tab>" in index.html.

/** Every tab in the order of the bar, with its subtabs. */
export const TABS = Object.freeze({
  vigil: Object.freeze([]),
  ignis: Object.freeze(['ignition', 'suppression', 'evacuation', 'burn']),
  panorama: Object.freeze(['hazard', 'treatment']),
  indicia: Object.freeze(['origin', 'reconstruction']),
  probatio: Object.freeze([]),
  eyes: Object.freeze(['read', 'treat', 'suppress']),
});

const BUILT = new Set(['vigil', 'ignis/ignition']);
export const DEFAULT_TAB = 'vigil';

/**
 * What a click on the map does in a tab: 'thing' (says what is under the pointer), 'weather', 'thing-or-weather', 'ignition' or null.
 * In Vigil the left button chooses things and the right button asks for the weather of a point; a finger has no right button, so a tap
 * asks for the thing, or for the weather where there is none. In Ignis the left button sets the ignition, so things are on the right button.
 */
export function toolFor(tab, { right = false, touch = false } = {}) {
  if (tab === 'vigil') return right ? 'weather' : touch ? 'thing-or-weather' : 'thing';
  if (tab === 'ignis') return right ? 'thing' : 'ignition';
  return null;
}

/** Is the tab, or the subtab when one is given, ready to use? A tab with subtabs is built when one of them is. */
export function isBuilt(tab, sub = null) {
  if (sub) return BUILT.has(`${tab}/${sub}`);
  return BUILT.has(tab) || (TABS[tab] ?? []).some((s) => BUILT.has(`${tab}/${s}`));
}

/** The place to show for a wish that may come from storage: unknown names fall back to the default tab or its first subtab. */
export function placeOf(tab, sub = null) {
  const known = typeof tab === 'string' && Object.hasOwn(TABS, tab) ? tab : DEFAULT_TAB;
  const subs = TABS[known];
  const place = { tab: known, sub: subs.includes(sub) ? sub : subs[0] ?? null };
  return { ...place, built: isBuilt(place.tab, place.sub) };
}
