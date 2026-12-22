# Argus weather desk: sources, calculations and limits

**What the weather panel shows, where each number comes from, how the derived indices are calculated, and what
they do not tell you.**

> **MODEL OUTPUT ≠ OBSERVATION.** Everything in the weather panel is a model forecast or a calculation from one.
> None of it is a measurement, an official warning or an official fire danger rating. It must never be used to
> decide an evacuation, a suppression tactic or a prescribed burn. Argus is not affiliated with any agency.

> **Implementation status (December 2026).**
>
> | Part | Status |
> |---|---|
> | Ensembles tab (2) | Built |
> | Meteograms tab: ECMWF, GFS, ICON and IPMA's AROME-PT (3) | Built |
> | Fire tab: hourly FWI2025 and air quality (4) | Built |
> | Convection tab: CAPE, CIN, clouds, lifted index, boundary layer, C-Haines (5) | Built |
> | Hot-Dry-Windy index (7.1) | Planned |
> | IPMA's daily fire indices beside Argus's own (7.2) | Planned |
> | IPMA's rural fire danger (PIR) by concelho (7.3) | Planned |

> **How to read this document.** Each section opens with a short **In plain words** note. The equations after it
> are there so that every number can be checked against its source. How the weather drives a simulated fire is
> in [SPREAD_MODEL.md](SPREAD_MODEL.md); where each data source comes from, and its terms, is in
> [DATA.md](DATA.md).

---

## 1. The weather panel

> **In plain words.** Pick a point on the map with the Weather tool and a panel opens at the right with four tabs
> of charts for that point. Moving the pointer (or a finger) over a chart reads the values of that hour from every
> chart at once. All times are UTC.

- The panel can be narrow or wide. The narrow panel uses short names and short class words so that no line
  of the readout wraps; the wide panel uses the long ones.
- Every chart is a forecast for the point, not an average over an area.
- Each tab loads only when opened. If a source fails, that tab says so and the rest keep working.
- Optional sources (AROME-PT, air quality) never stop a tab: when they fail, the tab shows what it has.

## 2. Sources and models

| Part | Source | Model | Notes |
|---|---|---|---|
| Ensembles | Open-Meteo Ensemble API | ECMWF IFS ensemble, 51 members | Up to 7 days |
| Meteograms, Convection, run weather | Open-Meteo Forecast API | ECMWF IFS 0.25°, NCEP GFS, DWD ICON | Hourly, up to 7 days |
| Meteograms (fourth model) | IPMA MF2 map service | AROME-PT (IPMA's AROME over Portugal) | Hourly, 48 hours, runs at 00 and 12 UTC |
| Fire weather | Open-Meteo Historical Forecast API | Not named (see 4.2) | Hourly, from the season start |
| Air quality | Open-Meteo Air Quality API | Copernicus CAMS | PM10, PM2.5, carbon monoxide |

Terms and credits of each source are in [DATA.md](DATA.md). The page names the model on every chart. A model that
does not provide a variable has no line for it: nothing is filled in from another model.

**The models differ.** For one point north of Lisbon on 22 December 2026 at 16:00 UTC the three global models gave
12.6, 13.2 and 12.7 °C (ICON, ECMWF, GFS), wind of 20.8, 24.9 and 30.1 km/h and humidity of 80, 70 and 76 %. The
differences are the point of showing them side by side.

## 3. Meteograms

> **In plain words.** One chart per variable, one line per model. If the lines agree, the forecast is firm; if they
> spread, it is not.

Variables: temperature and dew point at 2 m (°C), wind speed and gusts at 10 m (km/h), pressure at mean sea level
(hPa) and precipitation (mm per hour). A model's series is kept only when complete and inside plausible limits;
tiny negative precipitation (model rounding) is shown as 0.

**AROME-PT.** IPMA's own run of the AROME model over mainland Portugal, read at the point from IPMA's MF2 map
service (WMS point query, a 1 km box around the point). It covers 48 hours, so its line stops after two days while
the others continue. The first hour of each run carries no values. Rain is per hour, not a running total. Wind
speed is read as given by the service and wind direction is not used. The newest run (00 or 12 UTC) is asked first
and, when it is not yet published, the one 12 hours before. The service belongs to IPMA, states no terms or end
date, and may change or stop: AROME-PT is therefore optional, and the page credits IPMA.

## 4. Fire tab

> **In plain words.** The same fire danger system as the results page, shown hour by hour for the last two weeks
> and the next two days, together with the air quality forecast (particles and carbon monoxide).

### 4.1 Fire Weather Index

Hourly FWI2025 (FFMC, DMC, DC, ISI, BUI, FWI), calculated as described in
[SPREAD_MODEL.md section 4.6](SPREAD_MODEL.md#46-fire-weather-index-fwi2025). The chart window runs from 14 days
before today to 2 days after.

### 4.2 Sensitivity to the weather source

The slow codes (DMC and especially DC) add up weather over weeks and months, and rain is the input on which models
disagree most. Test at one point (Évora, a square of 0.1°), count started on 1 March 2025 or on 1 January 2026
(identical results), drought code on 16 December 2026 at 12:00 UTC:

| Weather and rain from | DC | Rain 1 Jan to 22 Dec 2026 |
|---|---|---|
| ECMWF IFS 0.25° | 225 | 845 mm |
| ERA5 reanalysis | 351 | 683 mm (to 16 Dec) |
| ICON (also the default of the Historical Forecast API at this point) | 474 | 595 mm |
| GFS | 536 | 598 mm |
| IPMA daily DC (LSA SAF product on MF2) | 201 | not available |

One point, one season. It shows that the DC of a place is a model-dependent number, not that one source is right.
The start date made no difference for any start between March 2025 and March 2026, because the winter rain removes
the start-up values.

### 4.3 Air quality

PM10, PM2.5 and carbon monoxide in µg/m³ (carbon monoxide on its own axis), hourly, 14 days back and 3 forward,
from Copernicus CAMS through Open-Meteo. A model forecast, not a measurement. The series is shown only when it
covers every hour of the fire chart.

## 5. Convection tab

> **In plain words.** Convection is air rising. CAPE says how much energy a rising bubble can gain, CIN how strong a
> lid holds it down, the lifted index and boundary layer say how deep and how unstable the lowest air is, and the
> cloud layers say what the sky looks like. Fire people watch it because strong rising air makes smoke columns,
> dry thunderstorms and erratic winds.

### 5.1 Variables and which model gives them

| Chart | Variable | Models |
|---|---|---|
| CAPE, J/kg | Convective available potential energy | ECMWF, GFS, ICON |
| Convective inhibition (CIN), J/kg | Energy needed to break the lid | GFS, ICON |
| Cloud cover by layer, % | Low, mid and high cloud | ECMWF |
| Boundary layer height, m | Height of the mixed lowest air | GFS |
| Lifted index (right axis) | Stability of the lowest layers | GFS |
| C-Haines (5.3) | Haines index, continuous form | Every model that gives its three inputs |

Which model gives which variable was checked for Lisbon on 22 December 2026; the page draws a line only where a
model provides the series. Tiny negative CAPE and CIN (model rounding) are shown as 0.

### 5.2 Plain words after the numbers

Limits from the National Weather Service (Louisville, "Env Parameters and Indices", weather.gov/lmk/indices,
read 22 December 2026). A value exactly on a limit takes the less stable class.

| CAPE (J/kg) | Narrow panel | Wide panel |
|---|---|---|
| 0 | Stable | Stable |
| above 0 to below 1000 | Marginal | Marginally unstable |
| 1000 to below 2500 | Moderate | Moderately unstable |
| 2500 to below 3500 | Strong | Very unstable |
| 3500 and above | Extreme | Extremely unstable |

| Lifted index | Class |
|---|---|
| above 0 | Stable |
| 0 to above −3 | Marginal |
| −3 to above −6 | Moderate |
| −6 to above −9 | Strong (very unstable) |
| −9 and below | Extreme |

The source gives no limits for CIN: it is shown only as "No cap" (0) or "Cap" (above 0). These limits come from a
United States forecast office and describe thunderstorm potential there; they say nothing about fire behaviour.

### 5.3 C-Haines

> **In plain words.** The Haines index asks whether the air a few kilometres up is both unstable and dry: if it is,
> a fire can grow a tall plume and behave violently. The continuous version (C-Haines) is a smooth number from 0 to
> 14 instead of a three-step score, and it is the one the Portuguese weather service (IPMA) uses.

Inputs, from the three global models: temperature at 850 and 700 hPa and dew point at 850 hPa, in °C. As printed in
Bugalho (2018), restating Mills and McCaw (2010):

$$
C_A = 0.5\,(T_{850} - T_{700}) - 2, \qquad
C_B = 0.3333\,(T_{850} - Td_{850}) - 1,
$$

with $T_{850} - Td_{850}$ limited to 30 °C and, when $C_B > 5$, $C_B \leftarrow 5 + (C_B - 5)/2$. The index is
$C_A + C_B$, never below 0. A model needs all three inputs, complete, to have a line.

**Classes.** IPMA's fire products guide (version 2021-12-03, section 3.5) describes four classes. The page
shows the number with a short word:

| C-Haines | Narrow panel | Wide panel (IPMA's description, shortened) |
|---|---|---|
| below 4 | Low | Easily controlled |
| 4 to 8 | Moderate | May be hard to control |
| above 8 to 10 | High | Hard to control |
| above 10 | Extreme | Uncontrollable |

IPMA's table writes "4–8" and "8–10" and does not say where exactly 8 and 10 fall: here 8 belongs to the second
class and 10 to the third, so only values above 10 are in the top class. In the climatology of Bugalho (2018),
ECMWF analyses for mainland Portugal in 2001–2018, the 90th percentile of the index lies between 8.2 and 11.1 and
the maximum between 11.8 and 13.8.

**Not the classic Haines.** The classic index (Haines 1988) is a sum of two three-step scores and saturates easily;
Argus does not compute it. The originals (Haines 1988; Mills and McCaw 2010) were not read for this document: the
formula and the classes are taken from Bugalho (2018) and from IPMA's guide.

## 6. Known limits of the weather panel

- **Point, not area.** Models run on grids of kilometres; a point on a ridge, in a valley or on the coast is
  represented by a grid cell, with its own height.
- **Model output.** A forecast is only as good as its run. The panel does not show the run time of each model.
- **Rain.** Models disagree most about rain, and the slow fire danger codes depend on it (4.2).
- **Ensembles.** The 51 members are one model's perturbations, not a multi-model ensemble. The ensemble tab
  shows ECMWF only.
- **Daily against hourly.** IPMA's official indices are daily; Argus's FWI2025 is hourly. Class limits written
  for the daily values are an approximation when applied to hourly ones.
- **IPMA's MF2 service** is not guaranteed to stay: AROME-PT and, later, IPMA's fire indices are optional and
  disappear without error when the service does.

## 7. Planned

### 7.1 Hot-Dry-Windy index

Srock et al. (2018): HDW is the highest wind speed multiplied by the highest vapour pressure deficit
($VPD = e_s(T) - e$, hPa) over the surface and the layer up to the first pressure level 50 hPa above the ground
(about 500 m), with the VPD of each level brought down to the surface adiabatically, in hPa·m s⁻¹. The daily value is
the highest of the values at 12, 18 and 00 UTC. The paper gives no classes; the authors' service gives percentiles
from a United States climatology only. A version from 2 m VPD and 10 m wind alone is not in the paper. For
Portugal Argus would show the value without classes until a local climatology exists.

### 7.2 IPMA's daily fire indices beside Argus's own

IPMA's MF2 service gives daily FFMC, DMC, DC, ISI, BUI and FWI (LSA SAF products) at a point: 7 days back, the
reference day and 3 days ahead. At the centre of Lisbon and of Porto the service returns no value. These would be
drawn as daily steps beside the hourly lines, credited to IPMA and LSA SAF (EUMETSAT, licence CC BY 4.0 as stated on
the LSA SAF data access page).

### 7.3 Rural fire danger (PIR) by concelho

IPMA publishes a daily class for each of the 278 mainland concelhos (`rcm-d0.json`, `d1`, `d2`; open to browsers).
The class of a clicked point needs the concelho outlines. Sources taken from previous work at https://github.com/soraimperial/PIR_IPMA.

---

## References

- Bugalho, L. (2018). Temporal variability of the Haines index and its relationship with forest fire in Portugal.
  In: Viegas, D.X. (ed.), *Advances in Forest Fire Research 2018*, pp. 127–137. Imprensa da Universidade de
  Coimbra. doi:10.14195/978-989-26-16-506_12.
- IPMA (2021). *Documentação produtos fogos IPMA, Multisites*, version 2021-12-03, section 3.5.
- Mills and McCaw (2010), CAWCR Technical Report 20, as cited by IPMA (2021) and Bugalho (2018). (Not read.)
- National Weather Service Louisville. *Env Parameters and Indices*. weather.gov/lmk/indices (read 22 December 2026).
- Srock et al. (2018). The Hot-Dry-Windy Index: a new fire weather index. *Atmosphere* 9(7), 279.
  doi:10.3390/atmos9070279.
