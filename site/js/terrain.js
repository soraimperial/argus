// Slope and aspect of every cell of an elevation grid (SPREAD_MODEL.md, section 6 and the terrain notes).
// Method: weighted 3x3 finite difference with weights 1-2-1 (Horn 1981, section IX, p_w and q_w; as documented by Esri):
//   dz/dx = ((c + 2f + i) - (a + 2d + g)) / (8 csx),  dz/dy = ((g + 2h + i) - (a + 2b + c)) / (8 csy)
// with a b c the row above (north), d e f the row of the cell, g h i the row below (south).
// Edge cells: the missing neighbours are replaced by the cell's own row or column and the difference is divided
// by the real distance (one cell, not two), so a tilted plane gives the same slope everywhere, edges included.

export class TerrainError extends Error {
  constructor(detail) { super(`INVALID_INPUT: ${detail}`); this.name = 'TerrainError'; this.code = 'INVALID_INPUT'; this.detail = detail; }
}
const invalid = (msg) => { throw new TerrainError(msg); };

/**
 * Z: nx*ny elevations in metres, row 0 at the top (north), as the engine. csx, csy: cell width (east-west) and height
 * (north-south) in metres. A grid in degrees must be converted to metres by the caller first.
 * Returns { slope, aspect }: slope as rise over run (tan, for rothermel.js); aspect as the compass bearing the slope
 * faces, i.e. the downhill direction, degrees clockwise from north, 0 to under 360 (0 on flat cells).
 */
export function slopeAspect({ Z, nx, ny, csx, csy }) {
  if (!Number.isInteger(nx) || !Number.isInteger(ny) || nx < 1 || ny < 1) invalid('nx and ny must be whole numbers from 1');
  if (nx * ny > 50e6) invalid('grid too large');
  for (const [v, name] of [[csx, 'csx'], [csy, 'csy']]) if (!(typeof v === 'number' && v > 0 && v <= 10000)) invalid(`${name} must be between 0 and 10,000 m`);
  if (!(Array.isArray(Z) || ArrayBuffer.isView(Z)) || Z.length !== nx * ny) invalid('Z must have nx*ny values');
  for (let k = 0; k < Z.length; k++) if (typeof Z[k] !== 'number' || !Number.isFinite(Z[k])) invalid(`Z[${k}] is not a finite number`);

  const slope = new Float32Array(nx * ny), aspect = new Float32Array(nx * ny);
  const at = (i, j) => Z[j * nx + i];
  for (let j = 0; j < ny; j++) {
    const jn = Math.max(j - 1, 0), js = Math.min(j + 1, ny - 1);
    for (let i = 0; i < nx; i++) {
      const iw = Math.max(i - 1, 0), ie = Math.min(i + 1, nx - 1);
      const west = (at(iw, jn) + 2 * at(iw, j) + at(iw, js)) / 4;
      const east = (at(ie, jn) + 2 * at(ie, j) + at(ie, js)) / 4;
      const north = (at(iw, jn) + 2 * at(i, jn) + at(ie, jn)) / 4;
      const south = (at(iw, js) + 2 * at(i, js) + at(ie, js)) / 4;
      const dzdx = ie > iw ? (east - west) / ((ie - iw) * csx) : 0;
      const dzdy = js > jn ? (south - north) / ((js - jn) * csy) : 0;
      const k = j * nx + i;
      slope[k] = Math.hypot(dzdx, dzdy);
      if (dzdx !== 0 || dzdy !== 0) {
        // downhill vector: east component -dzdx, north component +dzdy (rows run southwards)
        aspect[k] = (Math.atan2(-dzdx, dzdy) * 180 / Math.PI + 360) % 360;
      }
    }
  }
  return { slope, aspect };
}
