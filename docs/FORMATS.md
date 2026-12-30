# Argus formats

Small formats hold the project together. Most have a checker in `site/js/validate.js`,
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
| `fuel` | `null` or `{ "crosswalk": "file.json" }`, a land cover crosswalk in the same folder; optional `"stands": "file.json"`, its typical forest stands; optional `"map": "folder/"`, a fuel map (see below), an https address or a folder relative to the region file |
| `fwiClasses` | Optional file name in the same folder: fire danger classes by FWI (see below). Without it the page shows no FWI table |
| `calibration` | `null` or a calibration file in the same folder |

Features not listed are off. This is how Argus starts as "layers + simulator" and grows without rewrites.

## Layer: entries in `regions/<id>/layers.json`

| Field | Meaning |
| --- | --- |
| `kind` | `wms`, `wmts`, `xyz`, `vector` (a TileJSON address; needs `params.glyphs`, the address of its letters), `geojson`, `api`, `cog`, `static` |
| `params.maxzoom` | Optional, 0 to 22: the closest zoom the service has pictures for; closer in, those are enlarged |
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
Reserved for the calibration of the Rothermel engine. The format is not defined yet; regions set `calibration` to `null`.

## Translations: `site/locales/en.json` and `pt.json`
Same keys in both, none empty. Nothing on screen is written directly in the code.

## Fuel models: `regions/<id>/fuels.json`
Read by `site/js/fuels.js`; a file with any problem is refused as a whole. Fields:
- `format` `"argus-fuel-models"`, `version` 1, `name`, `source` (where every value comes from), optional `licence`, `typeSource`.
- `units`: exactly `{"depth":"m","load":"t/ha","sav":"1/m","heat":"kJ/kg","mx":"%"}` or
  `{"depth":"ft","load":"ton/ac","sav":"1/ft","heat":"Btu/lb","mx":"%"}`.
- `models`: list of `{code, number, type ("static"|"dynamic"), depth, load {h1,h10,h100,herb,woody},
  sav {h1,herb,woody} (null where there is no load), heat {dead,live}, mx, waf?}`.
  `waf` (optional): `{value}` plus at most one of `novToApr` or `noTrees`; multiplies the 10 m open wind.
- 10-h and 100-h SAV, mineral contents and particle density are not in the file: the Scott and
  Burgan (2005) constants apply to every model.
- `variants` (optional): `[{name, source, changes: {code: {field: value}}}]`, changes to named models,
  used for comparisons with other systems.

## Land cover crosswalk: `regions/<id>/crosswalk-*.json`
Turns the classes of a land cover map into fuel models. Checked by `checkCrosswalk`; a file with any problem is
refused as a whole. Fields:
- `format` `"argus-landcover"`, `version` 1, `name`, `source`, `layer` (the map service layer it was made for).
- `classes`: list of `{code, name, colour, fuel, trees}`. `colour` is the class colour in the map legend (`#rrggbb`);
  the map is read by colour, so each class has its own. `fuel` is a model code from the region's `fuels.json`, or
  `null` where the ground does not burn.
- `trees`, only where `fuel` is not `null`: `forest`, `sparse` (scattered or orchard trees) or `none`, from the
  class definition. `sparse` and `none` take the second wind factor of models that have one (`noTrees`).

## Typical stands: `regions/<id>/stands.json` (optional)
One typical forest stand per class of the land cover crosswalk (`SPREAD_MODEL.md`, section 2.8), named by `fuel.stands` in `region.json`. Checked by `checkStands`; a file with
any problem is refused as a whole. Reference mode reads `cover` and `height` for the wind under the trees; both modes read `height`, `crownBase`, `canopyDensity` and `conifer` for fire in the crowns. Fields:
- `format` `"argus-stands"`, `version` 1, `name`, `source`, `licence`.
- `units`: exactly `{"height":"m","diameter":"cm","trees":"1/ha","crownBase":"m","cover":"%","crownDensity":"kg/m3","canopyDensity":"kg/m3"}`.
- `stands`: list of `{code, group, conifer, plots, height, diameter, trees, crownBase, cover, crownDensity, canopyDensity, coefficients, crownBaseFromHeight, basis}`.
  Every forest class has exactly one. `code`, `group`, `conifer`, `height`, `crownBase`, `cover` and `canopyDensity` are required. `basis` says where
  the values come from when they are not a mean stand of the source.
  `code` is a class of the crosswalk with `trees` `forest`. `group` is the species group of the source. `crownDensity` is
  the bulk density of one crown, `canopyDensity` that of the whole canopy layer, gaps included. `coefficients` holds
  `length` `[a0, a1]`, `width` `[b0, b1, b2]` and `leaves` `[c0, c1]`.
  `crownBaseFromHeight` (optional) is `[a, b]`: crown base = a × height^b, used instead of `length` where the height is measured.

## Fire danger classes by FWI: `regions/<id>/fwi-classes.json`
Turns a Fire Weather Index value into the danger class of an agency. Checked by `checkFwiClasses`; a file with any
problem is refused as a whole. Fields:
- `format` `"argus-fwi-classes"`, `version` 1, `name`, `source`, `basis` (what the limits were made for, and what Argus
  does with them).
- `classes`: 2 to 20 classes in rising order, each `{min, name, behaviour}`. `min` is the lowest FWI of the class; the
  first is 0, and a value on a limit belongs to the higher class. `name` and `behaviour` are text in every language.

## Moisture tables: `tables/rothermel-1983-fine-dead-moisture.json`
Read by `site/js/moisture.js`; a file with any problem is refused as a whole. Fields:
- `format` `"argus-moisture-tables"`, `version` 1, `name`, `source`, `licence`, `units` (temperature in °F, elevation in ft, moisture in percent).
- `dayReference` and `nightReference`: six temperature classes, each with 21 humidity values (classes of 5%, then 100% on its own). Night values may be the text `"25+"`.
- `mayJulyCorrections`, `febAprAugOctCorrections`, `novJanCorrections`: daytime corrections. `exposed` is by aspect (`N`, `E`, `S`, `W`) and slope class (`"0-30"`, `"31+"`). `shaded` is by aspect. Each list has 18 values: six two-hour blocks from 08:00, each with three elevation classes (below, within, above the weather site).
- `nightInversionCorrections`: `{"N+E": [...], "S+W": [...]}`, 18 values each (six two-hour blocks from 20:00 × three elevation classes). Used only under a stated inversion.

## Moisture scenarios: `tables/scott-burgan-2005-moisture-scenarios.json`
Read by `site/js/moisture.js`; a file with any problem is refused as a whole. Fields:
- `format` `"argus-moisture-scenarios"`, `version` 1, `name`, `source`, `licence`, `units`.
- `dead`: scenarios `D1` to `D4`, each `{label, h1, h10, h100}`.
- `live`: scenarios `L1` to `L4`, each `{label, herb, woody}`.
- All values are percent of dry weight, from 1 to 300.

## Country outlines (`regions/world/countries.geojson`)

A GeoJSON `FeatureCollection`. Each feature has `properties.code` (three capital letters) and a `MultiPolygon` geometry
in longitude and latitude. The page uses it only to choose the message for a fire started outside the land cover map;
the names of each country's people are under `people` in the language files. Made from Natural Earth 1:10m countries,
simplified (about 500 m for Portugal and Spain, 2 km elsewhere).

## Irrigated land (optional)

A crosswalk class may carry `"irrigable": true` (only a class that burns): the class mixes irrigated and rainfed land.
A region may name a layer in its `fuel` entry, `"irrigated": "<layer id>"`: a WMS layer of a GeoServer whose
`params.filter` (CQL) leaves only irrigated land drawn. Cells of an irrigable class under a drawn pixel do not burn.

## Fuel map (optional)

A folder named by `fuel.map` in `region.json`, made by `tools/fuel-map/tiles.py` and read by `site/js/fuel-map.js`. Where it can be read, every
cell of a run takes its fuel from it; otherwise from the land cover crosswalk, and the page says so.

`index.json` is checked by `checkFuelMap`; a file with any problem is refused whole:

- `format` `"argus-fuel-map"`, `version` 1; `date`: the land as it was on that day; `lastFireYear`: burnt areas are known until the end of that year.
- `crs` `"EPSG:32629"`; `west`, `north`: corner in metres; `cell`: metres; `width`, `height`: cells of the whole map; `side`: cells on each side of a square.
- `folder`: where the squares are. It changes with the contents, so that squares and index always belong together.
- `values`: what each number means, `{cover, fuel, step, bare}`: a class code of the crosswalk, a model number (`null` = does not burn) and the step of
  `SPREAD_MODEL.md` section 2.7.1 that decided it (111 = step 11 from height maps, 112 = step 11 from the yearly land cover map, 70 = step 7 less than 10 years after the fire). `bare`: `true` where the class
  is forest but its trees burnt and are not back; otherwise absent. The first is `null`: outside the map.
- `files`: names of the squares that exist, `row-column` from the north-west. A square that is not listed is empty.

Each square is `<folder>/<row>-<column>.png`: grey, 8 bits, one pixel per cell, the position in `values`.

## Permanent heat sources: `regions/<id>/static-sites.json` (optional)

Read by `site/js/static-sites.js`; a file with any problem is refused as a whole. Made by `tools/static-sites/build.mjs`. Fields:
- `format` `"argus-static-sites"`, `version` 1, `name`, `source`, `period` (first and last day of the hotspots used).
- `sites`: list of `{id, lon, lat, radiusM, days, months, kind, place}`. `radiusM` (up to 2000 m) is the circle that holds 95 % of the
  site's hotspots, plus half a pixel; `days` and `months` count the different days and months on which it was seen; `kind` says what the site is, or is
  `null` where that is not known; `place` is the municipality.

The fire tracker leaves out a group of hotspots only when all of them lie on listed sites.

## Satellite hotspots: `hotspots.json` on the branch `data`

Made about every hour by `tools/hotspots/make.mjs`. Fields:
- `format` `"argus-hotspots"`, `version` 1, `made` (when, UTC), `hours` (how far back it goes), `source`.
- `satellites`: list of `{id, ok}`; `ok` is `false` when that satellite's table did not come, or too many of its rows (more than 3, and more than 2 %) could not be read.
- `leftOut`: how many hotspots of those hours are not in the file: `lowConfidence`, `knownSites` (groups that lie wholly on permanent heat sources), `outside` (more than 5 km
  from mainland Portugal), and `unreadable` rows.
- `hotspots`: newest first, each a list in the order given by `fields`: longitude, latitude, time (seconds since 1970, UTC), fire radiative
  power (MW, or `null`), satellite, confidence (`n` nominal, `h` high).

## Experimental perimeters: `perimeters.json` on the branch `data`

Made about every hour by `tools/hotspots/make.mjs`, with the hotspots; method in [PERIMETERS.md](../PERIMETERS.md). Read by `site/js/perimeters.js`; a file
with any problem is refused as a whole. Fields:
- `format` `"argus-perimeters"`, `version` 1, `made` (when, UTC), `days` (hotspots of how many days were used), `source`, `method`.
- `satellites`: list of `{id, ok}`; `ok` is `false` when any part of that satellite's hotspots did not come, so that outlines may be too small.
- `leftOut`: how many active fires have no outline: `small` (fewer than 5 hotspots), `tooLarge` (past the limits of the tracker) and `steady` (taken as a
  permanent heat source by the density rule).
- `fires`: largest first, each `{first, last, hotspots, areaHa, filledHa, outline, front}`. `first` and `last` are the times of the first and last hotspot
  (seconds since 1970, UTC); `filledHa` is the part of `areaHa` that is filled gaps; `outline` holds the coordinates of a GeoJSON MultiPolygon and `front`
  those of a MultiLineString, or `null`.
- `older` (may be missing): fires whose last hotspot is more than 5 days old, newest first, at most 1000; same fields, `front` always `null`. The page shows
  one only while an occurrence of ANEPC near it is open.
