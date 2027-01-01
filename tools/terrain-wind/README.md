# Wind over terrain

A forecast gives one wind for several square kilometres. `solver.js` bends it over the ground: faster on ridges, slower in valleys.
It is a calculation that conserves mass, the method of WindNinja's standard mode (Forthofer et al. 2014). Node or browser, no packages.

**State: an experiment. The Argus page does not use it.** It gives a better wind at the one place where it was measured, and it does
not put the simulated fires tested in a better place.

## Use

```js
import { brushProfile, pattern, prepare, windOf } from './solver.js';
const grid = prepare({ Z, nx, ny, cs: 100, layers: 19, above: 2500, profile: brushProfile({ lat: 40 }) }); // heights Z in metres, row 0 = SOUTH
const P = pattern(grid);              // two calculations: wind from the west and from the south
const wind = windOf(P, i, 20, 315);   // point i, 20 km/h from the north-west: { speed, from }
```

Settings used in the results below: cells of 100 m, 19 layers growing by 30 %, lid 2500 m above the highest ground, brush
(roughness 0.43 m), wind at 10 m, tolerance 0.01. Leave about 3 km of ground around the area of interest: near the edge the result is
unreliable (Lousã, 2 to 3 km from the edge: 3.8 % off).

## Checks

`tests/terrain-wind.test.mjs` repeats the first four on small grounds.

| Check | Result |
|---|---|
| Flat ground | the wind does not change |
| Hill with a known exact answer (185 m high) | largest error 1.7 %, 0.5 %, 0.3 % of the wind with cells of 100, 50, 25 m |
| Air gained or lost | falls with the tolerance |
| Two calculations added, against a direct one | the same (2e-5 %, tight tolerance) |
| WindNinja 3.12.0, same lid (157 m), Lousã, 32 761 points | correlation 0.9995, mean speed +0.7 %, 95 of 100 points within 3.8 % and 1.2° |
| WindNinja 3.12.0 with its lid, this solver with 2500 m | correlation 0.96 to 0.97, 95 of 100 points within 13 to 15 % and 5° |

## Measured wind: Perdigão, 2017

Two parallel ridges in central Portugal, 46 towers with wind at 10 m, 415 half hours with 5 m/s or more on a ridge. Each tower is predicted
from the others, with one wind for all or with the wind over terrain. The rule to pass was written before the winds were compared.

| | Vector error, m/s | Ridges | Slopes | Valley |
|---|---|---|---|---|
| One wind for all | 2.71 | 3.34 | 2.19 | 2.60 |
| Over terrain, 100 m | 1.97 (-27 %) | 2.13 | 1.98 | 1.68 |
| Over terrain, pattern turned 90° wrong (control) | 2.72 | | | |

Better at 83 % of the towers. Ridges stay a little slow (4.1 m/s, measured 5.0) and slopes too fast (2.3, measured 1.4). Direction hardly
improves (47° to 43°).

## Simulated fires: no gain

The 13 fires of August 2025 of SPREAD_MODEL.md, section 12.4, Argus mode, with one wind and with the wind over terrain.
Overlap: 1 = the same ground burnt, 0 = nothing in common.

| Mean overlap | 12 h (12 fires) | 24 h (10) | Size of the final outline (13) |
|---|---|---|---|
| One wind for all | 0.177 | 0.140 | 0.324 |
| Over terrain | 0.184 | 0.143 | 0.320 |
| Over terrain, turned 90° wrong (control) | 0.173 | 0.137 | 0.327 |

The rule, written before the runs, asked for a gain of more than 0.02 at 12 and 24 h. Not met. The simulated fires stay far too large
(median 5.5 times at 12 h, 9.5 times at 24 h). Adding slope breezes by time of day, calculated with WindNinja 3.12.0, changed nothing either
(0.183, 0.141, 0.317).

## Time

Areas of 10, 15 and 20 km a side, cells of 100 m, two workers, on a phone with 8 cores: 1.5 to 1.7 s, 4.3 to 5.4 s, 7.8 to 9.1 s.
Cells of 200 m take 1.2 to 1.6 s for 20 km but lose the ridges (fastest point 2.1 times the forecast wind instead of 2.6).

## Limits

- No eddies behind ridges, no slope breezes, no unstable air, one roughness everywhere.
- One place with measurements. The 13 fires had light wind (7 to 14 km/h on average); days of strong wind were not tested.
- The error of the forecast itself remains, and a fine forecast already holds part of the effect of large mountains.

## Sources

- Forthofer, J.M.; Butler, B.W.; Wagenbrenner, N.S. 2014. A comparison of three approaches for simulating fine-scale surface winds in
  support of wildland fire management. Part I. Model formulation and comparison against measurements. International Journal of Wildland Fire 23:969-981. doi:10.1071/WF12089
- WindNinja, USDA Forest Service, Missoula Fire Sciences Laboratory: github.com/firelab/windninja (values for brush, comparison runs).
- Perdigão 2017 tower winds: data provided by NSF NCAR EOL, doi:10.26023/ZDMJ-D1TY-FG14, version 1.2. Not kept in this repository.
