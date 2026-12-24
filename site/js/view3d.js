// Tilting the map over the real relief, and laying it flat again.

const WAIT_MS = 6000; // without the ground by then, the map tilts anyway

/**
 * map: a MapLibre map; source: the id of its height tiles; pitch: the tilt in degrees. Returns { toggle, isOn }.
 * The ground comes first and the tilt after it. MapLibre holds the height of the camera while it tilts and does not look at
 * the ground again: tilted before the heights arrive, a camera close to a hill stays at sea level, inside the hill.
 */
export function createView3d(map, { source, pitch, wait = WAIT_MS }) {
  let on = false, stop = () => {};

  function groundReady(then) {
    let timer = null;
    const done = () => { stop(); map.once('render', () => { if (on) then(); }); map.triggerRepaint(); }; // one drawing sets the camera on the ground
    const heard = (e) => { if (e.sourceId === source && e.tile && map.isSourceLoaded(source)) done(); };
    stop = () => { clearTimeout(timer); map.off('sourcedata', heard); stop = () => {}; };
    timer = setTimeout(done, wait);
    map.on('sourcedata', heard);
  }

  function toggle() {
    stop();
    on = !on;
    if (on) {
      groundReady(() => map.easeTo({ pitch, freezeElevation: true }));
      map.setTerrain({ source });
    } else {
      map.setTerrain(null);
      map.easeTo({ pitch: 0, bearing: 0 });
    }
    return on;
  }

  return { toggle, isOn: () => on };
}
