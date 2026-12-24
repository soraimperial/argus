// What is known about a building of the map, ready to be shown: from the values of one shape of the published tiles
// (DATA.md) to texts of the locale files. Nothing here touches the page. The tiles come from another server, so every value is checked.

const USES = Object.freeze(['care home', 'hospital', 'kindergarten', 'school', 'health centre', 'camp site', 'lodging', 'fire station', 'police', 'social facility',
  'community', 'worship', 'fuel', 'power', 'pharmacy', 'food', 'shop', 'industry', 'farm', 'dwelling', 'garage', 'parking', 'ruin']);
// These come only from the land use map: they say what the area is, not what the building is.
const AREAS = Object.freeze(['trade and services', 'sport', 'other facilities', 'mine or quarry', 'culture', 'education', 'military', 'transport', 'water and sewage',
  'waste', 'leisure', 'health']);
// These come from both. The tiles do not say which, unless the shape has a name or a number of guests, which the land use map never gives.
const MIXED = Object.freeze(['industry', 'farm', 'lodging', 'camp site', 'power']);
const SOURCES = Object.freeze(['osm', 'microsoft', 'lidar']);
const DOUBTS = Object.freeze(['road', 'green', 'cemetery', 'parking', 'water']);
export const WORDS = Object.freeze({ use: USES, area: AREAS, src: SOURCES, doubt: DOUBTS });
export const MIN_ZOOM = 13; // the tiles start here

const LONGEST_NAME = 140;
const key = (word) => word.replaceAll(' ', '_');
const number = (v, low, high) => (typeof v === 'number' && v >= low && v <= high ? v : null);

// Portuguese schools by their usual short forms. The first that fits the start of the name is taken, with or without accents.
const END = String.raw`(?=[\s,/]|$)`;
const KINDERGARTEN = String.raw`(?:\s+(?:e|com)\s+|/)Jardim(?: de |-de-)Infância`;
const CYCLES = String.raw`Escola (?:Básica|do Ensino Básico)(?: d[eo]s?)? ((?:[123] ?[.]?[º°ªo](?:, | e |,)?)+) Ciclos?`;
const SHORT = Object.freeze([
  [`${CYCLES}${KINDERGARTEN}`, (n) => `EB${n}/JI`],
  [`${CYCLES} e Secundária`, (n) => `EB${n}/S`],
  [CYCLES, (n) => `EB${n}`],
  ['Escola (?:Básica(?: e |/)Secundária|Secundária(?: e |/)Básica)', () => 'EBS'],
  [`Escola Básica Integrada${KINDERGARTEN}`, () => 'EBI/JI'],
  ['Escola Básica Integrada', () => 'EBI'],
  [`Escola Básica${KINDERGARTEN}`, () => 'EB/JI'],
  ['Escola Básica', () => 'EB'],
  ['Escola Secundária com 3 ?[.]?[º°] Ciclo(?: do Ensino Básico)?', () => 'ES/3'],
  ['Escola Secundária', () => 'ES'],
  ['Escola (?=EB)', () => ''],
  ['Jardim de Infância', () => 'JI'],
].map(([start, to]) => Object.freeze([new RegExp(`^${start.replace(/[áâ]/g, '[$&a]')}${start.endsWith('(?=EB)') ? '' : END}`, 'iu'), to])));

/** A long school name with its usual short form: "Escola Básica do 2º e 3º Ciclo de Pataias" is "EB2,3 de Pataias". Other names stay as they are. */
export function shortName(name) {
  for (const [start, to] of SHORT) {
    const found = start.exec(name);
    if (!found) continue;
    const rest = name.slice(found[0].length);
    return rest.trim() ? to(found[1]?.match(/[123]/g).join(',')) + rest : name; // a name that is only the kind of school stays whole
  }
  return name;
}

/** Of the shapes under the pointer, topmost first: one that says something, else the first. */
export function choose(features) {
  return features.find((f) => f.properties?.use || f.properties?.name) ?? features[0] ?? null;
}

/**
 * Lines [{ label, value, hint? }] for the properties of a shape: short words in capitals, with the full sentence as the hint of a line
 * that needs one. t: texts of the page; format: writes a number.
 */
export function describe(properties, { t, format }) {
  const p = properties && typeof properties === 'object' ? properties : {};
  const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, LONGEST_NAME) : null;
  const guests = number(p.capacity, 1, 100000), height = number(p.height, 1, 400), floors = number(p.floors, 1, 100);
  const known = USES.includes(p.use), area = AREAS.includes(p.use);
  const perhaps = MIXED.includes(p.use) && !name && !guests;
  const lines = [];
  const add = (label, value, hint) => lines.push({ label: t(`building.label.${label}`), value, ...(hint && { hint: t(`building.hint.${hint}`) }) });
  const word = (path) => t(`building.${path}`).toUpperCase();
  if (name) {
    add('name', shortName(name).toUpperCase());
    if (shortName(name) !== name) lines[0].hint = name; // the whole name, on hover
  }
  if (known) add('type', word(`use.${key(p.use)}`) + (perhaps ? ' ?' : ''), perhaps && 'perhaps');
  else add('type', word('unknown'), area ? 'only_area' : 'unknown');
  if (area) add('area', word(`area.${key(p.use)}`), 'only_area');
  if (guests) add('guests', format(guests));
  if (height) add('height', `${format(height)} m`);
  if (floors) add('floors', format(floors));
  if (SOURCES.includes(p.src)) add('src', word(`src.${p.src}`));
  if (DOUBTS.includes(p.doubt)) add('note', `${word('doubtful')} ${word(`doubt.${p.doubt}`)}`, 'doubtful');
  if (p.part) add('note', word('part'), 'part');
  return lines;
}
