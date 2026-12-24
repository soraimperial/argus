// The small box over a clicked building, and the outline that shows which one it is. What the box says comes from buildings.js.
import { BUILDINGS } from './basemap.js';
import { MIN_ZOOM, choose, describe } from './buildings.js';
import { formatLocale } from './i18n.js';

const LAYERS = [BUILDINGS, 'base-building']; // standing and flat; a hidden layer finds nothing
const PICKED = 'picked-building';
const REACH = 3; // pixels around the pointer: some sheds are only a few pixels wide
const EMPTY = { type: 'FeatureCollection', features: [] };

/** The inside of a box over the map: coordinates, a close button, and lines [{ label, value, hint? }]. Used for buildings and for fires. */
export function boxContent({ lines, lngLat, closeText, close, doc = document }) {
  const make = (tag, text, cls) => { const e = doc.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const press = (text, title, act) => { const b = make('button', text); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.addEventListener('click', act); return b; };
  const box = make('div', undefined, 'building'), head = make('div', undefined, 'building-head'), list = make('dl');
  head.append(make('span', `${lngLat.lat.toFixed(5)} ${lngLat.lng.toFixed(5)}`), press('[x]', closeText, close));
  for (const { label, value, hint } of lines) {
    const line = make('div'), said = make('dd', value);
    if (hint) line.title = hint;
    line.append(make('dt', `<${label}>:`), said);
    list.append(line);
  }
  box.append(head, list);
  return box;
}

/**
 * map, ml: the map and its library; t: () => texts; lang: () => language; colour: () => colour of the outline.
 */
export function createBuildingBox({ map, ml, t, lang, colour, doc = document }) {
  let popup = null;

  function find(point) {
    if (map.getZoom() < MIN_ZOOM) return null;
    const layers = LAYERS.filter((id) => map.getLayer(id));
    if (!layers.length) return null;
    const near = [[point.x - REACH, point.y - REACH], [point.x + REACH, point.y + REACH]];
    return choose(map.queryRenderedFeatures([point.x, point.y], { layers })) ?? choose(map.queryRenderedFeatures(near, { layers }));
  }

  function outline(data) {
    const source = map.getSource(PICKED);
    if (source) source.setData(data);
    else if (data !== EMPTY) {
      map.addSource(PICKED, { type: 'geojson', data });
      map.addLayer({ id: PICKED, type: 'line', source: PICKED, layout: { 'line-join': 'round' }, paint: { 'line-width': 2.5, 'line-color': colour() } });
    }
    if (data !== EMPTY) map.setPaintProperty(PICKED, 'line-color', colour());
  }

  function close() {
    if (!popup) return false;
    popup.remove();
    popup = null;
    outline(EMPTY);
    return true;
  }

  /** Opens the box for the building at this place of the screen. False when there is none. */
  function open({ point, lngLat }) {
    close();
    const f = find(point);
    if (!f) return false;
    const numbers = new Intl.NumberFormat(formatLocale(lang()), { maximumFractionDigits: 1 });
    popup = new ml.Popup({ closeButton: false, closeOnClick: false, focusAfterOpen: false, maxWidth: '240px', className: 'building-popup' })
      .setLngLat(lngLat).setDOMContent(boxContent({ lines: describe(f.properties, { t: t(), format: (v) => numbers.format(v) }), lngLat, closeText: t()('building.close'), close, doc })).addTo(map);
    popup.getElement().style.setProperty('--pick', colour()); // the lines from the box to the building, as its outline
    outline({ type: 'Feature', properties: {}, geometry: f.geometry });
    return true;
  }

  return { open, close, over: (point) => find(point) !== null };
}
