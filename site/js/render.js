// Turns engine results into RGBA pixels for the map. Pure functions, testable without a browser.

// Sequential ramp for arrival hour: pale yellow (first hour) to dark red (last hour).
const RAMP = [[255, 237, 160], [254, 178, 76], [240, 59, 32], [189, 0, 38], [103, 0, 13]];

export function rampColour(f) {
  const x = Math.min(Math.max(f, 0), 1) * (RAMP.length - 1);
  const i = Math.min(Math.floor(x), RAMP.length - 2), w = x - i;
  return RAMP[i].map((c, k) => Math.round(c + (RAMP[i + 1][k] - c) * w));
}

export function hourColours(hours) {
  return Array.from({ length: hours }, (_, h) => rampColour(hours === 1 ? 0 : h / (hours - 1)));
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
