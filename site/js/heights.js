// Weather at several heights for one run (SPREAD_MODEL.md, 4.5 and 4.8): which real places to ask for, and the weather at a height between them.
const invalid = (msg) => { throw new RangeError(msg); };

// At most MAX places besides the fire's own point, about STEP_M apart in height. Less than MIN_M of difference asks for nothing.
export const HEIGHTS = Object.freeze({ STEP_M: 300, MIN_M: 100, MAX: 5, CLOSE_M: 50 });

/**
 * Places at other heights inside the simulated square: [{ latitude, longitude, height }], lowest first, none if the ground is almost level.
 * Every place is ground that can burn, within CLOSE_M of the height wanted, and the nearest such cell to the fire.
 * Z: heights (m); fuel: 0 = cannot burn; corners: of the grid (geo.js); pointM: height of the fire's own forecast (m).
 */
export function placesAtHeights({ Z, fuel, nx, ny, centreCell, corners, pointM }) {
  if (!Z || !fuel || Z.length !== nx * ny || fuel.length !== nx * ny) invalid('heights and fuel must have one value per cell');
  if (!Number.isFinite(pointM)) invalid('the height of the weather point is missing');
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < Z.length; i++) if (fuel[i] > 0) { if (Z[i] < low) low = Z[i]; if (Z[i] > high) high = Z[i]; }
  if (!(high >= low)) return [];
  const up = high - pointM, down = pointM - low;
  let step = HEIGHTS.STEP_M;
  const count = (d) => (d < HEIGHTS.MIN_M ? 0 : Math.ceil(d / step));
  while (count(up) + count(down) > HEIGHTS.MAX) step += 25;
  const wanted = [];
  for (let k = count(down); k >= 1; k--) wanted.push(pointM - down * k / count(down));
  for (let k = 1; k <= count(up); k++) wanted.push(pointM + up * k / count(up));
  const best = wanted.map(() => ({ d: Infinity, i: -1 }));
  for (let i = 0; i < Z.length; i++) {
    if (!(fuel[i] > 0)) continue;
    for (let k = 0; k < wanted.length; k++) {
      if (Math.abs(Z[i] - wanted[k]) > HEIGHTS.CLOSE_M) continue;
      const d = (i % nx - centreCell[0]) ** 2 + (Math.floor(i / nx) - centreCell[1]) ** 2;
      if (d < best[k].d) best[k] = { d, i };
    }
  }
  const [[west, north], [east], [, south]] = corners;
  return best.filter((b) => b.i >= 0).map(({ i }) => ({
    latitude: north - (Math.floor(i / nx) + 0.5) / ny * (north - south),
    longitude: west + (i % nx + 0.5) / nx * (east - west),
    height: Z[i],
  }));
}

/** Forecasts ordered by height, without those of unknown height and those less than CLOSE_M from one before them in the list (the fire's own comes first). */
export function orderByHeight(forecasts) {
  const kept = [];
  for (const f of forecasts) {
    if (Number.isFinite(f?.elevation) && kept.every((k) => Math.abs(k.elevation - f.elevation) >= HEIGHTS.CLOSE_M)) kept.push(f);
  }
  return kept.sort((a, b) => a.elevation - b.elevation);
}

/**
 * Hourly temperature, humidity, rain and wind speed at a height, in a straight line between the forecasts just below and just above it; beyond the lowest or
 * highest, that forecast as it is. list: from orderByHeight, all with the same hours. An hour of rain missing in either stays missing.
 */
export function weatherAtHeight(list, metres) {
  if (!Array.isArray(list) || !list.length || !Number.isFinite(metres)) invalid('forecasts by height are missing');
  let k = list.findIndex((f) => f.elevation >= metres);
  if (k === -1) k = list.length - 1;
  const b = list[k], a = k > 0 && b.elevation > metres ? list[k - 1] : b;
  if (a === b) return b;
  const share = (metres - a.elevation) / (b.elevation - a.elevation);
  const mix = (x, y) => (Array.isArray(x) && Array.isArray(y) ? x.map((v, i) => (typeof v === 'number' && typeof y[i] === 'number' ? v + share * (y[i] - v) : null)) : undefined);
  return { time: a.time, temp: mix(a.temp, b.temp), rh: mix(a.rh, b.rh), rain: mix(a.rain, b.rain), speed: mix(a.speed, b.speed), elevation: metres };
}
