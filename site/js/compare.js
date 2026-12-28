// Argus and Reference runs of the same fire, side by side: the ground each one burnt and their numbers. Pure functions.
import { burntAreaPerHour, perimeterMetres, summarise, classAreas, edgeSummary, fireShape, hourContours, burntBounds, PARTS } from './simulation.js';

export const COMPARED = Object.freeze(['argus', 'reference']); // the order they run in and are shown in
// Not among the hour or class colours, the roads or the marker. Reference is also drawn as a dashed line.
export const MODE_COLOURS = Object.freeze({ argus: Object.freeze([255, 79, 216]), reference: Object.freeze([255, 255, 255]) });
export const BOTH_COLOUR = Object.freeze([0, 150, 255]);
const FILL = 150; // see-through, so that the map stays readable
const FAR = 1e8;

const burnt = (t) => t >= 0 && t < FAR;

function check(runs) {
  const [a, b] = COMPARED.map((mode) => runs?.[mode]);
  if (!a?.T || !b?.T) throw new TypeError('two runs are needed');
  if (a.nx !== b.nx || a.ny !== b.ny || a.cs !== b.cs || a.hours !== b.hours || a.T.length !== b.T.length || a.T.length !== a.nx * a.ny) {
    throw new RangeError('the runs do not have the same grid and hours');
  }
  return [a, b];
}

/** Ground burnt in both runs and in only one, in ha. share: the part of all the burnt ground that both burnt, 0 to 1. */
export function sameGround(runs) {
  const [a, b] = check(runs);
  let both = 0, argus = 0, reference = 0;
  for (let i = 0; i < a.T.length; i++) {
    const inA = burnt(a.T[i]), inB = burnt(b.T[i]);
    if (inA && inB) both++;
    else if (inA) argus++;
    else if (inB) reference++;
  }
  const ha = a.cs * a.cs / 1e4, all = both + argus + reference;
  return { both: both * ha, argus: argus * ha, reference: reference * ha, share: all ? both / all : null };
}

/** Pixels of the two burnt areas: a colour for each mode alone and one for both. */
export function groundPixels(runs) {
  const [a, b] = check(runs);
  const px = new Uint8ClampedArray(a.T.length * 4);
  for (let i = 0; i < a.T.length; i++) {
    const inA = burnt(a.T[i]), inB = burnt(b.T[i]);
    if (!inA && !inB) continue;
    px.set(inA && inB ? BOTH_COLOUR : MODE_COLOURS[inA ? 'argus' : 'reference'], 4 * i);
    px[4 * i + 3] = FILL;
  }
  return px;
}

/** The edge of a run at its end, as line segments in cell units (see hourContours). */
export const finalEdge = (r) => hourContours(r.T, r.nx, r.ny, r.hours)[r.hours - 1];

/**
 * Line segments joined end to end into whole lines, so that a dashed line keeps its pattern along them (on separate
 * segments it starts again at each one, and looks solid once they are shorter than a dash).
 */
export function joinSegments(segments) {
  const key = ([x, y]) => `${x},${y}`;
  const at = new Map();
  segments.forEach((ends, i) => { for (const p of ends) at.set(key(p), [...(at.get(key(p)) ?? []), i]); });
  const used = new Set(), lines = [];
  const extend = (line) => {
    for (;;) {
      const end = key(line[line.length - 1]);
      const next = at.get(end).find((i) => !used.has(i));
      if (next === undefined) return line;
      used.add(next);
      const [p, q] = segments[next];
      line.push(key(p) === end ? q : p);
    }
  };
  segments.forEach((ends, i) => {
    if (used.has(i)) return;
    used.add(i);
    lines.push(extend(extend([...ends]).reverse()));
  });
  return lines;
}

/** The smallest box of cells that holds both fires, or null. */
export function boundsOfBoth(runs) {
  const boxes = check(runs).map((r) => burntBounds(r.T, r.nx, r.ny)).filter(Boolean);
  if (!boxes.length) return null;
  const of = (key, pick) => pick(...boxes.map((box) => box[key]));
  return { x0: of('x0', Math.min), x1: of('x1', Math.max), y0: of('y0', Math.min), y1: of('y1', Math.max) };
}

function numbers(r) {
  const edge = edgeSummary(r, r.nx, r.ny, r.cs);
  return {
    area: burntAreaPerHour(r.T, r.hours, r.cs)[r.hours - 1],
    edgeKm: perimeterMetres(r.T, r.nx, r.ny, r.cs) / 1000,
    run: fireShape(r.T, r.nx, r.ny, r.cs, r.grid.centreCell)?.run ?? null,
    behaviour: Object.fromEntries(['rate', 'flame', 'intensity', 'heat'].map((k) => [k, summarise(r[k])])),
    parts: edge.parts,
    classes: classAreas(r.intensity, r.cs),
  };
}

/**
 * The numbers of both runs: { size, behaviour, edge, classes }, each a list of rows { label: text keys, digits, argus,
 * reference, percent, brief, cls }. percent: how far Argus is above (+) or below (-) Reference, null where that has no
 * meaning. brief: also in the box on the map, there with the text key `short` if it has one, to stay on one line. cls: the intensity class of the row.
 */
export function compareRows(runs) {
  const [a, b] = check(runs).map(numbers);
  const row = (label, digits, pick, more = {}) => {
    const argus = pick(a) ?? null, reference = pick(b) ?? null;
    const percent = argus !== null && reference > 0 ? 100 * (argus - reference) / reference : null;
    return { label, digits, argus, reference, percent, brief: true, ...more };
  };
  const digits = { rate: 1, flame: 1, intensity: 0, heat: 0 };
  return {
    size: [
      row(['sim.area_title'], 1, (n) => n.area, { short: 'compare.short_area' }),
      row(['results.edge_km'], 1, (n) => n.edgeKm, { short: 'compare.short_edge' }),
      row(['compare.run_km'], 1, (n) => (n.run === null ? null : n.run / 1000), { short: 'compare.short_run' }),
    ],
    behaviour: Object.keys(digits).flatMap((key) => [['mean', 'sim.mean'], ['high', 'sim.high'], ['max', 'sim.max']]
      .map(([k, name]) => row([`sim.behaviour_${key}`, name], digits[key], (n) => n.behaviour[key]?.[k], { brief: key !== 'heat' && k !== 'max', short: `compare.short_${key}_${k}` }))),
    edge: PARTS.flatMap((part) => [
      row([`sim.sector_${part}`, 'results.edge_km'], 1, (n) => (n.parts[part] ? n.parts[part].metres / 1000 : null), { brief: false }),
      ...['rate', 'flame', 'intensity'].map((key) => row([`sim.sector_${part}`, `sim.behaviour_${key}`], digits[key], (n) => n.parts[part]?.[key], { brief: key === 'rate', short: `compare.short_${part}` })),
    ]),
    classes: [0, 1, 2, 3, 4].map((c) => row([`sim.class_${c}`], 1, (n) => n.classes?.[c].ha, { cls: c })),
  };
}

/** The notes of two runs as one list: a note of only one of them carries the name of its mode. notes: { argus, reference }. */
export function joinNotes(notes, name) {
  const shared = notes.argus.filter((text) => notes.reference.includes(text));
  return [...shared, ...COMPARED.flatMap((mode) => notes[mode].filter((text) => !shared.includes(text)).map((text) => `${name(mode)}: ${text}`))];
}
