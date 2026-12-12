// Irrigated farmland does not burn. The land cover map puts irrigated and rainfed crops in one class, so a second map
// that draws only permanently irrigated land is laid over the grid, and only classes marked "irrigable" change.

/**
 * The class list with a "does not burn" twin added for every irrigable class.
 * Returns { classes, twin }: twin maps the position of an irrigable class to the position of its twin.
 */
export function withIrrigated(classes) {
  const out = [...classes], twin = new Map();
  classes.forEach((c, k) => {
    if (c.irrigable !== true) return;
    twin.set(k, out.length);
    out.push({ code: c.code, name: c.name, colour: c.colour, fuel: null, irrigated: true });
  });
  return { classes: out, twin };
}

/**
 * The grid's classes with irrigable ones replaced by their twin where the irrigation picture is drawn.
 * rgba: one pixel per cell, see-through where the land is not irrigated. cls is not changed.
 */
export function maskIrrigated(cls, rgba, twin) {
  if (rgba.length !== cls.length * 4) throw new RangeError('the irrigation picture does not match the grid');
  const out = cls.slice();
  for (let k = 0; k < cls.length; k++) {
    const t = rgba[k * 4 + 3] > 127 ? twin.get(cls[k]) : undefined;
    if (t !== undefined) out[k] = t;
  }
  return out;
}
