# Argus formats

Five small formats hold the project together. Each has a checker in `site/js/validate.js`,
and `npm test` checks every file in the repository against them.

## Region pack: `regions/<id>/region.json`
Where a pack applies and what it switches on. Portugal is a pack under `world`; it inherits the world layers.

| Field | Meaning |
| --- | --- |
| `id` | Same as the folder name |
| `name` | `{ "en": ..., "pt": ... }` |
| `parent` | `null` for world, otherwise a region id |
| `bbox` | `[west, south, east, north]` in degrees |
| `crs` | Working projection, e.g. `EPSG:3763` for Portugal |
| `defaultLanguage` | `en` or `pt` |
| `features` | On/off switches: layers, simulator, inspector, risk, statistics, early_warning, news, cameras, radio |
| `layers` | Ids from any `layers.json` |
| `fuel` | `null` or `{ "crosswalk": "file.csv" }` |
| `calibration` | `null` or a calibration file in the same folder |

Features not listed are off. This is how Argus starts as "layers + simulator" and grows without rewrites.

## Layer: entries in `regions/<id>/layers.json`

| Field | Meaning |
| --- | --- |
| `kind` | `wms`, `wmts`, `xyz`, `geojson`, `api`, `cog`, `static` |
| `role` | `display` (only shown) or `simulator` (the engine reads it) |
| `variable` | For simulator layers: `elevation`, `fuel`, `weather`, `fire` |
| `refresh` | `static`, `daily`, `hourly`, `minutes`, `live` |
| `status` | `candidate` (not tested), `checked` (passed the access check), `blocked` |
| `licence` | `name`, `attribution`, optional `url` |
| `access` | `key`: none, public or secret. `via`: direct (the page) or action (a scheduled job). Secret keys are only allowed with `action`. |

### Shown versus read
A map can **show** almost any image layer, even from servers that refuse other websites, because the browser
only displays the picture. The simulator has to **read** the numbers (heights, fuel classes, weather), and
servers must allow that (CORS). Where a source can be shown but not read, a scheduled GitHub Action fetches it
and publishes a prepared copy with the site. The access check page (`tools/probe`) tells which case each source is.

## Fire record
Every satellite or national feed is converted to: `id`, `lon`, `lat`, `time` (ISO with time zone), `source`,
and optional `confidence` (0 to 1), `frp`, `area_ha`.

## Calibration file
Written by `tools/calibration/calibrate.py`: `params` (inside the ranges in `PARAM_RANGES`), `fuel_factors`,
`n_fires`, `years`.

## Translations: `site/locales/en.json` and `pt.json`
Same keys in both, none empty. Nothing on screen is written directly in the code.
