// Rothermel (1972) surface fire spread with the Albini (1976a) corrections, for one point.
// Equations and their sources: SPREAD_MODEL.md, sections 3, 5.3, 6, 7 and 8 (numbers below refer to them).
// US customary units throughout: ft, lb, Btu, min. Models come from fuels.js.

export class RothermelError extends Error {
  constructor(detail) { super(`INVALID_INPUT: ${detail}`); this.name = 'RothermelError'; this.code = 'INVALID_INPUT'; this.detail = detail; }
}
const invalid = (msg) => { throw new RothermelError(msg); };

const SUBCLASS = [1200, 192, 96, 48, 16]; // 3.2: SAV boundaries (1/ft) of the size subclasses
const subclass = (sav) => { for (let i = 0; i < SUBCLASS.length; i++) if (sav >= SUBCLASS[i]) return i; return -1; };

function checkMoisture(m) {
  if (m === null || typeof m !== 'object') invalid('moisture must be an object');
  for (const k of ['h1', 'h10', 'h100', 'herb', 'woody']) {
    const v = m[k];
    if (typeof v !== 'number' || !(v >= 0.01 && v <= 3)) invalid(`moisture ${k} must be a fraction from 0.01 to 3 (1% to 300%)`);
  }
}

/** Fuel particles by category after dynamic load transfer (2.3). Classes with no load are left out. */
function particles(model, m) {
  const { load, sav } = model;
  let T = 0;
  if (model.type === 'dynamic' && load.herb > 0) T = Math.min(1, Math.max(0, (1.2 - m.herb) / 0.9));
  const dead = [
    { w: load.h1, s: sav.h1, M: m.h1 },
    { w: load.h10, s: model.sav10, M: m.h10 },
    { w: load.h100, s: model.sav100, M: m.h100 },
    { w: load.herb * T, s: sav.herb, M: m.h1 },
  ].filter((p) => p.w > 0);
  const live = [
    { w: load.herb * (1 - T), s: sav.herb, M: m.herb },
    { w: load.woody, s: sav.woody, M: m.woody },
  ].filter((p) => p.w > 0);
  return { dead, live, transferred: T };
}

/** Weights and characteristic values of one category (3.2, 3.4). */
function category(ps, model) {
  for (const p of ps) p.a = p.s * p.w / model.rhop;
  const A = ps.reduce((s, p) => s + p.a, 0);
  for (const p of ps) p.f = p.a / A;
  const g = new Map();
  for (const p of ps) { const c = subclass(p.s); if (c >= 0) g.set(c, (g.get(c) || 0) + p.f); }
  let wn = 0, h = 0, se = 0, M = 0, s = 0;
  for (const p of ps) {
    const c = subclass(p.s);
    wn += (c >= 0 ? g.get(c) : 0) * p.w * (1 - model.st);
    h += p.f * p.h; se += p.f * model.se; M += p.f * p.M; s += p.f * p.s;
  }
  return { A, wn, h, se, M, s };
}

// 3.4; exactly 0 at or above extinction (the polynomial is 0 at r = 1 only up to rounding)
const damping = (r) => (r >= 1 ? 0 : 1 - 2.59 * r + 5.11 * r * r - 3.52 * r * r * r);

/** Length to breadth of the fire ellipse for an effective wind at flame height in ft/min (Finney 1998, eq. 13, after Anderson 1983; capped at 8). */
export function ellipseShape(windFtMin) {
  const u = windFtMin * 0.00508; // m/s
  return Math.min(8, Math.max(1, 0.936 * Math.exp(0.2566 * u) + 0.461 * Math.exp(-0.1548 * u) - 0.397));
}

/**
 * Surface fire behaviour at one point.
 *   model: from loadFuelModels (US units); moisture: {h1,h10,h100,herb,woody} as fractions;
 *   wind: midflame wind speed, ft/min; slope: rise over run (tan); windToUpslope: angle (deg)
 *   between the direction the wind blows towards and upslope; mode: 'reference' or 'argus'.
 * Returns rates in ft/min, intensities in Btu, flame length in ft, angles in degrees.
 */
export function surfaceFire({ model, moisture, wind = 0, slope = 0, windToUpslope = 0, mode = 'reference' }) {
  if (!model || typeof model !== 'object' || !model.load || !model.sav) invalid('fuel model missing');
  checkMoisture(moisture);
  if (typeof wind !== 'number' || !(wind >= 0 && wind <= 10000)) invalid('wind must be 0 to 10000 ft/min');
  if (typeof slope !== 'number' || !(slope >= 0 && Number.isFinite(slope))) invalid('slope must be a finite number from 0 (rise over run, no upper limit: cliffs are allowed)');
  if (typeof windToUpslope !== 'number' || !Number.isFinite(windToUpslope)) invalid('windToUpslope must be a number');
  if (mode !== 'reference' && mode !== 'argus') invalid('mode must be "reference" or "argus"');

  const { dead, live, transferred } = particles(model, moisture);
  for (const p of dead) p.h = model.heat.dead;
  for (const p of live) p.h = model.heat.live;
  const cats = [dead, live].filter((c) => c.length);
  const C = cats.map((c) => category(c, model));
  const AT = C.reduce((s, c) => s + c.A, 0);
  const fi = C.map((c) => c.A / AT);

  // 3.3 moisture of extinction
  const mx = [model.mx];
  if (live.length) {
    const fine = (ps, k) => ps.reduce((s, p) => s + p.w * Math.exp(-k / p.s), 0);
    const W = fine(dead, 138) / fine(live, 500);
    const mfDead = dead.reduce((s, p) => s + p.M * p.w * Math.exp(-138 / p.s), 0) / fine(dead, 138);
    mx.push(Math.max(2.9 * W * (1 - mfDead / model.mx) - 0.226, model.mx));
  }

  // 3.5 fuel bed
  const all = [...dead, ...live];
  const sigma = C.reduce((s, c, i) => s + fi[i] * c.s, 0);
  const rhob = all.reduce((s, p) => s + p.w, 0) / model.depth;
  const beta = all.reduce((s, p) => s + p.w / model.rhop, 0) / model.depth;
  const betaOp = 3.348 * Math.pow(sigma, -0.8189);
  const ratio = beta / betaOp;

  // 3.6 reaction intensity
  const gMax = Math.pow(sigma, 1.5) / (495 + 0.0594 * Math.pow(sigma, 1.5));
  const A = 133 * Math.pow(sigma, -0.7913);
  const gamma = gMax * Math.pow(ratio, A) * Math.exp(A * (1 - ratio));
  let IR = 0;
  C.forEach((c, i) => {
    const etaS = Math.min(0.174 * Math.pow(c.se, -0.19), 1);
    const etaM = damping(Math.min(c.M / mx[i], 1));
    IR += c.wn * c.h * etaM * etaS;
  });
  IR *= gamma;

  // 3.7 propagating flux and heat sink
  const xi = Math.exp((0.792 + 0.681 * Math.sqrt(sigma)) * (beta + 0.1)) / (192 + 0.2595 * sigma);
  let sink = 0;
  cats.forEach((ps, i) => { for (const p of ps) sink += fi[i] * p.f * Math.exp(-138 / p.s) * (250 + 1116 * p.M); });
  sink *= rhob;
  const R0 = IR * xi / sink;

  // 3.8 wind and slope factors
  const Cw = 7.47 * Math.exp(-0.133 * Math.pow(sigma, 0.55));
  const B = 0.02526 * Math.pow(sigma, 0.54);
  const E = 0.715 * Math.exp(-3.59e-4 * sigma);
  const phiW = wind > 0 ? Cw * Math.pow(wind, B) * Math.pow(ratio, -E) : 0;
  const phiS = 5.275 * Math.pow(beta, -0.3) * slope * slope;
  const windFromPhi = (phi) => (phi > 0 ? Math.pow(phi * Math.pow(ratio, E) / Cw, 1 / B) : 0);

  // 6 vector addition (t = 1 min)
  const w = windToUpslope * Math.PI / 180;
  const X = R0 * phiS + R0 * phiW * Math.cos(w), Y = R0 * phiW * Math.sin(w);
  const DH = Math.hypot(X, Y);
  let RH = R0 + DH;
  // Full angle of the resultant (-180 to 180): beyond 90 when the wind blows downslope and wins (X < 0).
  // Andrews (2018, Fig. 47) prints asin(|Y|/DH), which cannot pass 90; FARSITE uses the full vector angle (Finney 1998, eq. 10).
  const alpha = DH > 1e-9 * R0 ? Math.atan2(Y, X) * 180 / Math.PI : 0;
  const UE = R0 > 0 ? windFromPhi(RH / R0 - 1) : 0;

  // 5.3 no wind limit in either mode; argus mode caps the head rate at the effective wind
  let capped = false;
  if (mode === 'argus' && RH > UE && RH > R0) {
    capped = true;
    RH = Math.max(R0, UE);
  }

  // 7.1 shape: Finney (1998) for growth (U in m/s, capped at 8); BehavePlus form for point comparison
  const LB = ellipseShape(UE);
  const LWbehave = 1 + 0.25 * UE / 88;
  const e = Math.sqrt(LB * LB - 1) / LB;
  const back = RH * (1 - e) / (1 + e);
  const flank = (RH + back) / (2 * LB);

  // 8 outputs
  const tr = 384 / sigma;
  const HA = IR * tr;
  const IB = HA * RH / 60;
  const FB = IB > 0 ? 0.45 * Math.pow(IB, 0.46) : 0;

  return {
    mode, rate0: R0, rateHead: RH, rateBack: back, rateFlank: flank, direction: alpha,
    effectiveWind: UE, rateCapped: capped,
    reactionIntensity: IR, heatPerArea: HA, firelineIntensity: IB, flameLength: FB,
    lengthToBreadth: LB, lengthToWidthBehave: LWbehave,
    sigma, bulkDensity: rhob, packingRatio: beta, relativePacking: ratio,
    phiW, phiS, slopeWind: windFromPhi(phiS), liveExtinction: live.length ? mx[1] : null, herbTransferred: transferred,
  };
}
