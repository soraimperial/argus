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
  { id: 'crown_reference', source: 'Finney 1998; trees: Nunes et al. 2022' },
  { id: 'weather_constant', source: null },
]);
const QUIET = Object.freeze({ id: 'quiet_hours', source: 'as the burn periods of FARSITE; SPREAD_MODEL.md 9.7' }); // only when the user sets them
const ARGUS_CHANGES = Object.freeze([
  { id: 'waf_argus', source: 'Andrews 2012; Fernandes and Loureiro 2025' },
  { id: 'crown_argus', source: 'Van Wagner 1977; Cruz et al. 2005; trees: Nunes et al. 2022' },
  { id: 'build_up', source: 'McAlpine and Wakimoto 1991; Finney 1998' },
  { id: 'head_cap', source: 'Andrews, Cruz and Rothermel 2013' },
  { id: 'weather_hourly', source: null },
]);

const WIND_OWN = Object.freeze({ id: 'wind_own', source: null }); // in place of the forecast wind, in both modes
const FORECAST_WIND = ['weather_constant', 'weather_hourly'];

// Dead fuel moisture: entered (or a standard scenario), or from the weather, which each mode does in its own way.
const MOISTURE_FIXED = Object.freeze({ id: 'moisture_fixed', source: null });
const MOISTURE_TABLES = Object.freeze({ id: 'moisture_tables', source: 'Rothermel 1983' });
const MOISTURE_ARGUS = Object.freeze([
  { id: 'moisture_forest', source: 'Rothermel 1983; FWI2025; Argus calibration, SPREAD_MODEL.md 4.7.9 and 4.7.12' },
  { id: 'moisture_open', source: 'Noble, Bary and Gill 1980' },
  { id: 'moisture_heights', source: 'Argus, SPREAD_MODEL.md 4.8' },
]);

// Live fuel moisture: chosen, the same in both modes, or for shrubs in Argus mode from the Drought Code.
const LIVE_FIXED = Object.freeze({ id: 'live_fixed', source: null });
const LIVE_DC = Object.freeze({ id: 'live_dc', source: 'Argus, SPREAD_MODEL.md 4.4; Yebra et al. 2024; Viegas et al. 2025' });

// Where the fuel of each cell comes from, the same in both modes.
const FUEL_COVER = Object.freeze({ id: 'fuel_cover', source: 'COS2025, DGT; Fernandes and Loureiro 2025' });
const FUEL_MAP = Object.freeze({ id: 'fuel_map', source: 'Sá et al. 2023, adapted, SPREAD_MODEL.md 2.7.1; data: DGT, ICNF, Copernicus' });

/** { used, changes } for a mode. `changes` is empty in Reference mode. fromWeather: dead fuel moisture from the weather. windOwn: wind entered by the user. liveFromDc: live shrubs from the Drought Code. quiet: quiet hours set by the user. fuelFromMap: fuel from the national fuel map, not from land cover alone. Throws on an unknown mode. */
export function modelDetails(mode, fromWeather = false, windOwn = false, liveFromDc = false, fuelFromMap = false, quiet = false) {
  if (!MODES.includes(mode)) throw new RangeError('mode must be reference or argus');
  const wind = (items) => (windOwn ? items.filter((item) => !FORECAST_WIND.includes(item.id)) : items);
  const own = windOwn ? [WIND_OWN] : [], fuel = fuelFromMap ? FUEL_MAP : FUEL_COVER;
  return mode === 'reference'
    ? { used: [fuel, ...BASE, ...wind(REFERENCE_ONLY), ...own, fromWeather ? MOISTURE_TABLES : MOISTURE_FIXED, LIVE_FIXED], changes: [] }
    : { used: [fuel, ...BASE, ...own, ...(fromWeather ? [] : [MOISTURE_FIXED]), ...(liveFromDc ? [] : [LIVE_FIXED])],
      changes: [...wind(ARGUS_CHANGES), ...(quiet ? [QUIET] : []), ...(fromWeather ? MOISTURE_ARGUS : []), ...(liveFromDc ? [LIVE_DC] : [])] };
}
