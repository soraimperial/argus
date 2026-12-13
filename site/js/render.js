// Turns engine results into RGBA pixels for the map. Pure functions, testable without a browser.

// One ramp for every map: green (least severe) to red (most severe), the colours of the intensity classes.
export const SEMAPHORE = Object.freeze(['#00cc33', '#ffff00', '#ff9900', '#ff0000', '#990000']);
const RAMP = SEMAPHORE.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));

export function rampColour(f) {
  const x = Math.min(Math.max(f, 0), 1) * (RAMP.length - 1);
  const i = Math.min(Math.floor(x), RAMP.length - 2), w = x - i;
  return RAMP[i].map((c, k) => Math.round(c + (RAMP[i + 1][k] - c) * w));
}

/** One colour per hour: the ground reached first is red (most urgent), the last is green. */
export function hourColours(hours) {
  return Array.from({ length: hours }, (_, h) => rampColour(hours === 1 ? 1 : 1 - h / (hours - 1)));
}

/** Arrival time grid -> pixels coloured by the hour in which each cell burns. */
export function arrivalPixels(T, nx, ny, hours) {
  if (T.length !== nx * ny) throw new RangeError('grid size does not match');
  const cols = hourColours(hours), px = new Uint8ClampedArray(nx * ny * 4);
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    if (!(t < 1e8) || t > hours * 60) continue;
    const c = cols[Math.min(hours - 1, Math.max(0, Math.ceil(t / 60) - 1))];
    px[4 * i] = c[0]; px[4 * i + 1] = c[1]; px[4 * i + 2] = c[2]; px[4 * i + 3] = 200;
  }
  return px;
}

/**
 * Limits that split the values into quarters: { min, max, limits }. A value equal to a limit belongs above it; limits
 * that would leave an empty step are dropped, so values that repeat give fewer steps. Null if there is no value.
 */
export function quarterSteps(values) {
  if (!values || typeof values.length !== 'number') throw new RangeError('behaviour values missing');
  const v = Float64Array.from(values).filter((x) => x >= 0 && Number.isFinite(x)).sort();
  if (!v.length) return null;
  const min = v[0], max = v[v.length - 1];
  const limits = [...new Set([1, 2, 3].map((k) => v[Math.floor((v.length * k) / 4)]))].filter((x) => x > min);
  return { min, max, limits };
}

/** The five semaphore colours as [r, g, b], low to high. */
export const semaphoreColours = () => RAMP.map((c) => [...c]);

/** One behaviour value per cell -> pixels: colours[n] where n limits are at or below the value; no value, no colour. */
export function valuePixels(values, nx, ny, limits, colours) {
  if (!values || values.length !== nx * ny) throw new RangeError('grid size does not match');
  if (colours.length <= limits.length) throw new RangeError('not enough colours');
  const px = new Uint8ClampedArray(nx * ny * 4);
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!(v >= 0 && Number.isFinite(v))) continue;
    let n = 0;
    while (n < limits.length && v >= limits[n]) n++;
    const c = colours[n];
    px[4 * i] = c[0]; px[4 * i + 1] = c[1]; px[4 * i + 2] = c[2]; px[4 * i + 3] = 200;
  }
  return px;
}

/** Burn probability (0..1) -> pixels; cells below `min` stay transparent. */
export function probabilityPixels(prob, nx, ny, min = 0.05) {
  if (prob.length !== nx * ny) throw new RangeError('grid size does not match');
  const px = new Uint8ClampedArray(nx * ny * 4);
  for (let i = 0; i < prob.length; i++) {
    const p = prob[i];
    if (!(p >= min)) continue;
    const c = rampColour(p);
    px[4 * i] = c[0]; px[4 * i + 1] = c[1]; px[4 * i + 2] = c[2]; px[4 * i + 3] = Math.round(60 + 160 * p);
  }
  return px;
}
