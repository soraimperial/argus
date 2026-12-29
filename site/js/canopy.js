// Forest stand from a measured tree height and crown cover (SPREAD_MODEL.md section 2.8). Experimental. Pure.
import { CrownError } from './crown.js';

const invalid = (detail) => { throw new CrownError(detail); };
const inRange = (v, min, max) => typeof v === 'number' && v >= min && v <= max;

/** Crown base height (m) of trees of this height, in a forest class of the stands file. */
export function crownBaseAt(stand, heightM) {
  if (!inRange(heightM, 0, 100)) invalid('tree height must be from 0 to 100 m');
  // Maritime pine: Gómez-Vázquez et al. (2012), from the height alone. Other species: Nunes et al. (2022).
  if (stand.crownBaseFromHeight) return stand.crownBaseFromHeight[0] * heightM ** stand.crownBaseFromHeight[1];
  // Without published coefficients the crown base keeps the share of the height it has in the typical stand.
  if (!stand.coefficients) return (heightM * stand.crownBase) / stand.height;
  const [a0, a1] = stand.coefficients.length;
  const distance = 100 / Math.sqrt(stand.trees); // m between trees
  return heightM * (1 - 1 / (1 + a0 * Math.exp(-a1 * distance)));
}

/**
 * The stand of one place: the forest class gives the species, the maps give height and cover.
 * Returns what the engine takes for a stand, plus cover; null where there are no trees.
 */
export function measuredStand(stand, { heightM, coverPercent }) {
  if (!inRange(coverPercent, 0, 100)) invalid('crown cover must be from 0 to 100 %');
  const crownBase = crownBaseAt(stand, heightM);
  if (heightM === 0 || coverPercent === 0) return null;
  // Density of the canopy layer = density of a single crown x share of the ground under crowns.
  return { height: heightM, crownBase, canopyDensity: (stand.canopyDensity * coverPercent) / stand.cover, conifer: stand.conifer, cover: coverPercent };
}
