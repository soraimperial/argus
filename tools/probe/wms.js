// The map request the access check sends to a WMS layer.
const PT_BBOX = [-9.6, 36.9, -6.1, 42.2];
// About 6 km in central mainland Portugal. The simulator asks for small areas; a whole country can take a server
// longer than the check waits.
const SMALL_BBOX = [-8.14, 39.77, -8.07, 39.83];

function to3857(lon, lat) {
  const R = 6378137;
  return [R * lon * Math.PI / 180, R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))];
}

export function wmsGetMap(layer) {
  const small = layer.role === 'simulator';
  const box = small ? SMALL_BBOX : PT_BBOX;
  const size = small ? '200' : '256';
  const [w, s] = to3857(box[0], box[1]), [e, n] = to3857(box[2], box[3]);
  const u = new URL(layer.url);
  Object.entries({ SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: layer.params.layers, STYLES: '',
    CRS: 'EPSG:3857', BBOX: [w, s, e, n].join(','), WIDTH: size, HEIGHT: size, FORMAT: 'image/png', TRANSPARENT: 'true' })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  return u.href;
}
