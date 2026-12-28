// Which methods a run used and, in Argus mode, which changes from Reference mode (SPREAD_MODEL.md, section 11).
// Each item is an id (its text is in the locale files under details.item_<id>) and the source of the choice, or null.
import { MODES } from './simulation.js';

const BASE = Object.freeze([
  { id: 'spread', source: 'Rothermel 1972; Albini 1976a' },
  { id: 'shape', source: 'Finney 1998' },
  { id: 'growth', source: 'Finney 2002' },
  { id: 'slope', source: 'Horn 1981' },
  { id: 'curing', source: 'Scott and Burgan 2005' },
]);
const REFERENCE_ONLY = Object.freeze([
  { id: 'waf_reference', source: 'Andrews 2012; trees: Nunes et al. 2022' },
  { id: 'weather_constant', source: null },
]);
const ARGUS_CHANGES = Object.freeze([
  { id: 'waf_argus', source: 'Andrews 2012; Fernandes and Loureiro 2025' },
  { id: 'head_cap', source: 'Andrews, Cruz and Rothermel 2013' },
  { id: 'weather_hourly', source: null },
]);

// Dead fuel moisture: entered (or a standard scenario), or from the weather, which each mode does in its own way.
const MOISTURE_FIXED = Object.freeze({ id: 'moisture_fixed', source: null });
const MOISTURE_TABLES = Object.freeze({ id: 'moisture_tables', source: 'Rothermel 1983' });
const MOISTURE_ARGUS = Object.freeze([
  { id: 'moisture_forest', source: 'Rothermel 1983; Argus calibration, SPREAD_MODEL.md 4.7.9' },
  { id: 'moisture_open', source: 'Noble, Bary and Gill 1980' },
  { id: 'moisture_heights', source: 'Argus, SPREAD_MODEL.md 4.8' },
]);

/** { used, changes } for a mode. `changes` is empty in Reference mode. fromWeather: dead fuel moisture from the weather. Throws on an unknown mode. */
export function modelDetails(mode, fromWeather = false) {
  if (!MODES.includes(mode)) throw new RangeError('mode must be reference or argus');
  return mode === 'reference'
    ? { used: [...BASE, ...REFERENCE_ONLY, fromWeather ? MOISTURE_TABLES : MOISTURE_FIXED], changes: [] }
    : { used: fromWeather ? [...BASE] : [...BASE, MOISTURE_FIXED], changes: [...ARGUS_CHANGES, ...(fromWeather ? MOISTURE_ARGUS : [])] };
}
