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
> | Fire tab: hourly FWI2025, IPMA's daily indices beside it, air quality (4) | Built |
> | Convection tab: CAPE, CIN, clouds, lifted index, boundary layer, C-Haines (5) | Built |
> | Fire tab: Hot-Dry-Windy index, hourly, three models (4.5) | Built |
> | Fire tab: IPMA's rural fire danger (PIR) of the point's municipality (4.6) | Built |
> | Weather maps: eleven map layers with a time slider (6) | Built |
> | Report: CSV of the hourly values and a print page (1.1) | Built |

> **How to read this document.** Each section opens with a short **In plain words** note. The equations after it
> are there so that every number can be checked against its source. How the weather drives a simulated fire,
> including the forecast at several heights and its test against mountain stations
> ([section 4.8](SPREAD_MODEL.md#48-weather-at-several-heights-test-against-station-measurements)), is
> in [SPREAD_MODEL.md](SPREAD_MODEL.md); where each data source comes from, and its terms, is in
> [DATA.md](DATA.md).

---

## 1. The weather panel

> **In plain words.** Right-click a point on the map in the Vigil tab (tap it on a touch screen) and a panel opens at the right with five tabs
> of charts for that point. Moving the pointer (or a finger) over a chart reads the values of that hour from every
> chart at once. All times are UTC.

- The panel can be narrow or wide. The narrow panel uses short names and short class words so that no line
  of the readout wraps; the wide panel uses the long ones.
- Every chart is a forecast for the point, not an average over an area.
- Each tab loads only when opened. If a source fails, that tab says so and the rest keep working.
- Optional sources (AROME-PT, air quality) never stop a tab: when they fail, the tab shows what it has.

### 1.1 Report: CSV and print page

> **In plain words.** Two small buttons at the top of the panel save what the panel shows for the picked point. **CSV**
> gives the hourly values of every tab in one table (for a spreadsheet or QGIS). **PDF** opens the print window with
> a tidy page of all the charts; choosing "Save as PDF" there makes the file.

**CSV.** One file for the point, named `argus_<latitude>_<longitude>_<date>.csv`. The first column is `time_utc`
(for example `2026-12-22T21:00Z`); each other column is one series, named
`<tab>_<variable>_<source>[_<statistic>]_<unit>`: `ensemble_` (median, 10th and 90th percentile of the members of one model;
the members themselves are not written), `models_` (Meteograms: one column per model), `fire_` (the indices of each
source, and HDW), `air_`, `convection_`, and `pir_class` (the class from 1 to 5 of the point's municipality on every hour
of its day, counted in Lisbon time; section 4.6). Units are written as plain letters at the end of the name (`C`, `kmh`, `hPa`, `mm`, `pct`,
`Jkg`, `ugm3`, `hPams`; `idx` for an index). The rows are the hours of all tabs from the first hour of the forecast tabs on (the day or more of the past
that the Fire tab shows is not in the file); a series has an empty cell for an hour it does not cover. Numbers are rounded to three decimals. The file holds every source that was
downloaded: in the Fire tab ICON only, and in the Ensembles tab the chosen model only, until another model is switched
on, so a model is in the file only after its button has been used. The Sounding tab is not in the file.

**Print page.** Built from the same charts as the panel, with the sources that are switched on: the municipality's rural
fire danger first, then the charts of each tab, then the credits of every source shown and a reminder that the
values are model forecasts for a point on a grid. The page is laid out for paper (light colours, two charts per row)
and is shown only while printing. A tab not yet opened for the point is loaded when either button is pressed, which can
take a few seconds; the sounding is printed only when it was opened, at the hour last shown. The PDF is made by the browser's own print function.

## 2. Sources and models

| Part | Source | Model | Notes |
|---|---|---|---|
| Ensembles | Open-Meteo Ensemble API | ECMWF IFS 0.25° (51 members), NCEP GFS ensemble (31), DWD ICON ensemble (40) | Hourly, 7 days; one model at a time (2.1) |
| Meteograms, Convection, run weather | Open-Meteo Forecast API | ECMWF IFS 0.25°, NCEP GFS, DWD ICON | Hourly, up to 7 days |
| Meteograms (fourth model) | IPMA MF2 map service | AROME-PT (IPMA's AROME over Portugal) | Hourly, 48 hours, runs at 00 and 12 UTC |
| Fire weather | Open-Meteo Historical Forecast API; Forecast API for the last 85 days (4.1) | ICON, ECMWF IFS 0.25° or GFS, one named model per line (4.1) | Hourly, from 1 January of the year before |
| Hot-Dry-Windy index | Open-Meteo Forecast API | ECMWF IFS 0.25°, NCEP GFS, DWD ICON | Hourly, up to 7 days; surface values and six pressure levels (4.5) |
| Sounding | Open-Meteo Forecast API | DWD ICON or NCEP GFS, one at a time (ICON first) | Hourly, 7 days; surface values and up to 21 pressure levels (5.4) |
| Rural fire danger (PIR) | IPMA open data (api.ipma.pt) and CAOP 2025 outlines (DGT) | IPMA's classes; outlines simplified from the CAOP | One class per municipality, three days (4.6) |
| Air quality | Open-Meteo Air Quality API | Copernicus CAMS | PM10, PM2.5, carbon monoxide |

Terms and credits of each source are in [DATA.md](DATA.md). The page names the model on every chart. A model that
does not provide a variable has no line for it: nothing is filled in from another model.

**The models differ.** For one point north of Lisbon on 22 December 2026 at 16:00 UTC the three global models gave
12.6, 13.2 and 12.7 °C (ICON, ECMWF, GFS), wind of 20.8, 24.9 and 30.1 km/h and humidity of 80, 70 and 76 %. The
differences are the point of showing them side by side.

### 2.1 Ensembles

> **In plain words.** An ensemble is the same model run many times from slightly different starts. Where the runs stay
> together the forecast is firm; where they fan out it is not. The buttons choose whose ensemble is shown.

The charts show every member as a thin line, the range and the 10th to 90th percentile as bands, and the median. Percentiles
are nearest-rank values over the members of one model at each hour; the members of different models are never mixed.

| Model | Name at the service | Members | Hours with values |
|---|---|---|---|
| ECMWF IFS 0.25° | `ecmwf_ifs025` | 51 | 168, all variables |
| NCEP GFS ensemble | `ncep_gefs_seamless` | 31 | 168, all variables |
| DWD ICON ensemble | `icon_seamless` | 40 | 168; wind gusts stop after about five days |

Members and hours were read from the service for Lisbon on 23 December 2026; on that day the ICON gusts ended on
27 December at 18:00 UTC. The service interpolates every model to hourly steps. Its documentation does not describe how a
"seamless" series joins the regional and global versions of a model.

A variable that a model gives for fewer hours ends at the last hour that at least half of its members reach. Nothing is
drawn or written after that hour, and the line under the charts states it. A member with a missing or implausible value before
that hour is left out whole. AROME-PT has no ensemble here.

## 3. Meteograms

> **In plain words.** One chart per variable, one line per model. If the lines agree, the forecast is firm; if they
> spread, it is not.

Variables: temperature, dew point and relative humidity at 2 m (°C, %), wind speed and gusts at 10 m (km/h), pressure at
mean sea level (hPa) and precipitation (mm per hour). The wind direction at 10 m (where the wind comes from) is read
with the speed and shown in the table above the charts as an arrow that points the way the wind blows; the wide dock adds
the compass letters. It has no chart of its own. A model's series is kept only when complete and inside plausible limits;
tiny negative precipitation (model rounding) is shown as 0.

**AROME-PT.** IPMA's own run of the AROME model over mainland Portugal, read at the point from IPMA's MF2 map
service (WMS point query, a 1 km box around the point). It covers 48 hours, so its line stops after two days while
the others continue. The first hour of each run carries no values. Rain is per hour, not a running total. Wind
speed is read as given by the service; its direction is worked out from the east and north parts of the wind that the
wind layer gives (checked 22 Dec against ICON and ECMWF at one point: all about north-north-west). The newest run (00 or 12 UTC) is asked first
and, when it is not yet published, the one 12 hours before. The service belongs to IPMA, states no terms or end
date, and may change or stop: AROME-PT is therefore optional, and the page credits IPMA.

## 4. Fire tab

> **In plain words.** The same fire danger system as the results page, shown hour by hour from yesterday
> to two days ahead, together with the air quality forecast (particles and carbon monoxide) and the
> Hot-Dry-Windy index (4.5); above the charts it shows IPMA's rural fire danger class of the municipality (4.6).

### 4.1 Fire Weather Index

Hourly FWI2025 (FFMC, DMC, DC, ISI, BUI, FWI), calculated as described in
[SPREAD_MODEL.md section 4.6](SPREAD_MODEL.md#46-fire-weather-index-fwi2025). A simulated fire uses two of these codes for its fuel: the DC for live shrubs (4.4
there) and the FFMC for dead fuel under trees in damp air (4.7.12 there), the latter computed from the forecast of the run and not from this chart. The chart window runs from
yesterday to 2 days after today; the earlier hours since the season start are calculated but not drawn.

The weather of one named model drives each calculation (ICON, ECMWF IFS 0.25° or GFS); the request never leaves the
choice to the service, and the state of the moisture codes is kept separately for each model. There is one chart per
index and one line per source, coloured as in the Meteograms tab, and a table of the values at the hour under the
pointer. The tab opens with ICON alone; the buttons above the charts add ECMWF, GFS and IPMA's own values (4.1b). A
model is downloaded, and its codes counted from the season start, only when its button is first switched on. The
tab is drawn as soon as any part of it arrives (rural fire danger, HDW, air quality, IPMA's values or a model's FWI) and
drawn again as each further part comes; the line under the charts names the models still loading or not answering.

**Downloads.** The first visit to a square of 0.1° needs the hourly weather since 1 January of the year before (SPREAD_MODEL.md, 4.6), from the Historical
Forecast API. The free service processes one request at a time for each internet address, keeps at most five, waiting
ones included, and refuses more with status 429 ("Too many concurrent requests"); a request given up by the browser keeps
its place until the server has answered it (Open-Meteo, *API rate limiting*, and the source code of its queue). The
season-long downloads are therefore asked strictly one after another, one that has started is always left to finish and
its result saved, and a refused one is asked again after 5, 15 and 40 s. On later visits only the days after the saved
state are downloaded; when these lie within the last 85 days they come from the Forecast API, a different server.
In Ignis the download starts when the point is clicked, not when the run starts, unless live moisture was entered by hand. The
results page of a simulated fire uses the model chosen for the run (SPREAD_MODEL.md section 9.4).

### 4.1b IPMA's daily indices beside ours

When IPMA's service answers, the fourth button of the Fire tab, "IPMA", adds IPMA's value to every index chart as a
dashed line (magenta, the colour of the other IPMA product, AROME-PT) and as a column of the table. The button is off
until the service has answered and, as for the models, the choice is saved in the browser. IPMA gives one value per day; it is drawn over the whole UTC day of its stamp, because
the hour it stands for is not known. At some points (city pixels) IPMA gives no value and the button stays off. The
two sets do not agree in the slow codes: see sections 4.2 and 4.4.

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
the start-up values. This does not hold everywhere: in the Algarve hills a count started in the same January is hundreds of points too low after a dry winter,
so the page counts from 1 January of the year before (SPREAD_MODEL.md, Table 4.6-S).

### 4.3 Air quality

PM10, PM2.5 and carbon monoxide in µg/m³ (carbon monoxide on its own axis), hourly, over the hours of the
fire charts, from Copernicus CAMS through Open-Meteo. A model forecast, not a measurement. The series is shown only when it
covers every hour of the fire chart.

### 4.4 Comparison with IPMA's daily fire indices

> **In plain words.** The Fire Weather Index codes of Argus were compared, day by day for a year at six places, with
> the ones IPMA publishes. They rise and fall together, but Argus's slow codes (DMC, DC, BUI) sit higher or lower
> than IPMA's depending on which weather model supplies the rain. The model that follows IPMA best is not the same at
> every place.

**4.4.1 Objective.** Section 4.2 showed at one point that the slow codes depend on the weather model. This section
quantifies that dependence over a full year at six places and compares it with an independent daily product. The
comparison is not a calibration and no observation enters it: IPMA's values are another model-based product, so a
difference between the two does not show which is closer to the real fuel moisture.

**4.4.2 Data.** *Reference series.* Daily FFMC, DMC, DC, ISI, BUI and FWI from IPMA's MF2 service (LSA SAF products,
section 4.1b), read at the place for 1 January to 22 December 2026 through reference days spaced 8 days apart (each
answer holds 7 days before, the reference day and 3 days after). *Argus series.* Hourly FWI2025 (section 4.1) counted
continuously from 1 January 2026 with the standard start values (FFMC 85, DMC 6, DC 15), run three times with the
temperature, relative humidity, 10 m wind and rain of one weather model each: ICON (the series asked without naming a model, which the Open-Meteo
Historical Forecast API fills with its default model; ICON at the four points checked in SPREAD_MODEL.md section 9.4), ECMWF IFS 0.25° and GFS. The places are Évora (38.57° N, 7.91° W), Faro
(37.02°, −7.93°), Castelo Branco (39.82°, −7.49°), Viseu (40.66°, −7.91°), Bragança (41.80°, −6.76°) and Viana do
Castelo (41.69°, −8.83°), each as the 0.1° square of section 4.2. *Pairing.* The Argus value at 12:00 UTC is paired with
IPMA's value of the same day: 355 pairs per place and index, 2 130 pooled. The effect of the hour is examined in
4.4.5.

**4.4.3 Statistics.** For paired values $x_i$ (IPMA) and $y_i$ (Argus), $i = 1 \dots n$:

$$\text{bias} = \frac{1}{n}\sum (y_i - x_i), \quad
\text{MAE} = \frac{1}{n}\sum |y_i - x_i|, \quad
\text{RMSE} = \sqrt{\frac{1}{n}\sum (y_i - x_i)^2}$$

The relative bias is the bias divided by the mean of $x$. Two Pearson correlations are given: $r$ of the daily values
(*levels*) and $r$ of the day-to-day changes $x_i - x_{i-1}$ and $y_i - y_{i-1}$ (*daily change*). The slow codes
share a seasonal rise and fall, so $r$ of levels is high for any series with a summer; $r$ of daily change tests
whether the two follow the same ups and downs. Successive days are strongly dependent, so no significance tests are
given and the differences below are descriptive.

**4.4.4 Results.**

*Overall.* Table 4.4-1 gives the statistics for the six places pooled. The correlation of levels is 0.87 to 0.98
for every model and index. The biases are not small: the mean DMC differs from IPMA's by +25 % (ICON), −16 % (ECMWF)
and +30 % (GFS), and the mean DC by +14 %, +6 % and +32 %. For the three slow codes the ECMWF-driven run has the
smallest errors and the highest correlation of daily change (Table 4.4-1, Figure 4.4-1 to 4.4-3).

**Table 4.4-1.** Argus (three weather models) against IPMA, six places pooled, 2 130 paired days. Bias is Argus minus
IPMA, in the units of the index.

| Index | Weather model | Mean IPMA | Bias | MAE | RMSE | *r* (levels) | *r* (daily change) |
|---|---|---:|---:|---:|---:|---:|---:|
| FFMC | ICON | 75.6 | −1.0 | 6.6 | 10.2 | 0.90 | 0.74 |
|  | ECMWF |  | −2.6 | 6.4 | 9.4 | 0.93 | 0.76 |
|  | GFS |  | +1.4 | 5.9 | 9.7 | 0.91 | 0.72 |
| DMC | ICON | 63.5 | +16.0 | 27.9 | 61.5 | 0.92 | 0.64 |
|  | ECMWF |  | −9.9 | 14.0 | 22.8 | 0.97 | 0.87 |
|  | GFS |  | +19.3 | 27.9 | 58.5 | 0.94 | 0.74 |
| DC | ICON | 339.0 | +45.8 | 61.1 | 85.3 | 0.98 | 0.82 |
|  | ECMWF |  | +20.5 | 53.3 | 71.0 | 0.98 | 0.91 |
|  | GFS |  | +107.2 | 114.1 | 147.0 | 0.97 | 0.78 |
| ISI | ICON | 5.0 | −1.2 | 1.8 | 2.5 | 0.87 | 0.67 |
|  | ECMWF |  | −1.6 | 2.0 | 2.8 | 0.89 | 0.72 |
|  | GFS |  | +0.4 | 1.6 | 2.4 | 0.88 | 0.64 |
| BUI | ICON | 78.6 | +13.9 | 27.1 | 55.3 | 0.94 | 0.66 |
|  | ECMWF |  | −9.0 | 14.8 | 24.5 | 0.97 | 0.85 |
|  | GFS |  | +21.6 | 29.6 | 54.4 | 0.96 | 0.74 |
| FWI | ICON | 15.0 | −3.3 | 4.4 | 6.8 | 0.94 | 0.68 |
|  | ECMWF |  | −4.8 | 5.2 | 7.9 | 0.95 | 0.73 |
|  | GFS |  | +1.2 | 3.6 | 5.9 | 0.94 | 0.66 |

*Per place.* Table 4.4-2 gives the relative bias at each place. No model is closest everywhere. On the mean DMC,
ECMWF is closest at Évora, Faro and Castelo Branco, and ICON at Bragança, Viseu and Viana do Castelo; ECMWF is too
low at Viseu (DMC −36 %). On the mean BUI the order is the same except at Bragança, where GFS is slightly closer than
ICON. GFS has the highest mean DC at every place. The DC is the code for which the best model changes most from place
to place.

**Table 4.4-2.** Relative bias of the mean (Argus − IPMA, %) at each place, as ICON / ECMWF / GFS.

| Place | DMC | DC | BUI | FWI |
|---|---|---|---|---|
| Évora | +65 / −6 / +56 | +26 / +4 / +33 | +50 / −4 / +47 | −17 / −32 / +11 |
| Faro | +43 / −18 / +31 | +16 / +9 / +19 | +28 / −11 / +25 | −16 / −22 / +18 |
| Castelo Branco | +17 / −9 / +39 | +9 / +19 / +50 | +16 / −3 / +41 | −18 / −29 / −2 |
| Viseu | −3 / −36 / +27 | +9 / +1 / +40 | −4 / −28 / +24 | −35 / −43 / +14 |
| Bragança | −2 / −13 / −5 | −3 / −8 / +8 | −8 / −15 / −5 | −29 / −39 / −9 |
| Viana do Castelo | −10 / −23 / +19 | +25 / +17 / +63 | −6 / −19 / +24 | −21 / −24 / +38 |
| All six | +25 / −16 / +30 | +14 / +6 / +32 | +18 / −11 / +27 | −22 / −32 / +8 |

*Time series.* Figures 4.4-1 to 4.4-3 show the three slow codes through the year. The curves of the four sources
rise together through spring and summer and fall together at the autumn rains; the separation between them develops
in late spring and summer and persists into autumn.

![DC, daily, 2026](docs/figures/fire-ipma-dc.svg)

**Figure 4.4-1.** Drought Code at the six places: IPMA (black) and Argus driven by ICON, ECMWF and GFS. Argus values
at 12:00 UTC.

![DMC, daily, 2026](docs/figures/fire-ipma-dmc.svg)

**Figure 4.4-2.** As Figure 4.4-1, for the Duff Moisture Code.

![BUI, daily, 2026](docs/figures/fire-ipma-bui.svg)

**Figure 4.4-3.** As Figure 4.4-1, for the Buildup Index.

*Season.* Figure 4.4-4 gives the mean difference by season. In December to February all three sources agree within
about two units on DMC and BUI, because the codes are small. The differences arise from June to August: DMC is higher
than IPMA's by 48 (ICON) and 67 (GFS) and lower by 18 (ECMWF); BUI follows (+41, +63 and −14). In September to November
the ICON and GFS excess persists (DMC +20 and +13) and ECMWF is again low (−10).

![Mean difference by season](docs/figures/fire-ipma-season.svg)

**Figure 4.4-4.** Mean difference from IPMA (Argus − IPMA) by season for DMC, BUI and FWI, six places pooled.

*Rain.* The BUI is derived from the DMC and the DC (SPREAD_MODEL.md section 4.6). When the DMC is small compared with
the DC, as in winter, $\text{BUI} \approx 0.8\,\text{DMC}\,\text{DC} / (\text{DMC} + 0.4\,\text{DC})$ is almost independent of the
DC: with DMC 1, a DC of 153 gives a BUI of 1.97 and a DC of 348 gives 1.99. A large difference in DC is therefore
invisible in the BUI in winter, and in summer the BUI follows the DMC. IPMA's own values obey this relation (Évora,
25 December: DMC 2.9, DC 159, BUI 5.5). The rain in the weather data differs between models (Table 4.4-3, Figure 4.4-5):
ECMWF has the largest total at five of the six places (Castelo Branco is the exception) and GFS the smallest at four.
On individual events the models differ much more than on totals: at Évora on 25 August the DMC was 102 (IPMA), 57
(ECMWF), 113 (GFS) and 527 (ICON), that is, three of the four sources registered rain that the ICON data did not.
The rain was not compared with gauge data.

**Table 4.4-3.** Rain from 1 January to 22 December 2026 in the weather data given to the FWI, mm.

| Place | ICON | ECMWF | GFS |
|---|---:|---:|---:|
| Évora | 595 | 845 | 598 |
| Faro | 471 | 576 | 515 |
| Castelo Branco | 997 | 917 | 802 |
| Viseu | 1339 | 1459 | 1147 |
| Bragança | 866 | 912 | 793 |
| Viana do Castelo | 1705 | 2026 | 1508 |

![Rain in the weather data](docs/figures/fire-ipma-rain.svg)

**Figure 4.4-5.** Rain in the weather data given to the FWI, by place and model.

*Agreement.* Figure 4.4-6 plots Argus against IPMA for the BUI. ECMWF scatters least about the 1:1 line (RMSE 24);
ICON and GFS lie mostly above it at medium and high values (RMSE 55 and 54).

![BUI scatter](docs/figures/fire-ipma-bui-scatter.svg)

**Figure 4.4-6.** BUI, Argus against IPMA, six places, every day. Dashed: 1:1.

*Hour of the day.* IPMA publishes one value per day; its hour of validity was not established. At four places, the
Argus values driven by ECMWF differ least from IPMA's FFMC, ISI and FWI between 13 and 16 UTC (hourly mean absolute
difference), not at 12 UTC. Table 4.4-4 and Figure 4.4-7 give the pooled bias at 12 and 15 UTC.

**Table 4.4-4.** Mean difference (Argus − IPMA) at 12 and 15 UTC, six places pooled.

| Weather model | FFMC 12 UTC | FFMC 15 UTC | ISI 12 UTC | ISI 15 UTC | FWI 12 UTC | FWI 15 UTC |
|---|---:|---:|---:|---:|---:|---:|
| ICON | −1.0 | +1.7 | −1.2 | +0.7 | −3.3 | +0.8 |
| ECMWF | −2.6 | +0.1 | −1.6 | −0.1 | −4.8 | −1.3 |
| GFS | +1.4 | +3.7 | +0.4 | +2.8 | +1.2 | +6.1 |

![Hour of day](docs/figures/fire-ipma-hour.svg)

**Figure 4.4-7.** Mean difference from IPMA of FFMC, ISI and FWI by hour of the Argus value.

**4.4.5 Conclusions.**

1. **Level, not shape.** The day-by-day correlation of levels is 0.87 to 0.98 for every model and index; the
   disagreement with IPMA is mostly in level.
2. **The weather model matters more than the FWI code.** Mean DMC against IPMA is +25 % with ICON, −16 % with ECMWF and
   +30 % with GFS; mean DC is +14 %, +6 % and +32 %.
3. **A fairer trend test.** Because the slow codes share the summer rise, correlation of levels favours every model.
   The correlation of day-to-day changes separates them: ECMWF follows IPMA best (DMC 0.87, DC 0.91, BUI 0.85; ICON 0.64,
   0.82, 0.66; GFS 0.74, 0.78, 0.74), and its BUI error is RMSE 24 against 55 (ICON) and 54 (GFS).
4. **Summer dryness.** From June to August the DMC is too high by 48 with ICON and 67 with GFS and too low by 18 with
   ECMWF; the BUI follows the DMC.
5. **Regional pattern.** ECMWF has the largest rain totals at five of six places and runs too wet in the north (DMC
   −36 % at Viseu). No single model is closest at every place.
6. **Hour of the day.** At 15 UTC the FWI difference shrinks for ICON (−3.3 to +0.8) and ECMWF (−4.8 to −1.3) but grows
   for GFS (+1.2 to +6.1). IPMA's daily value therefore resembles an afternoon value, but its hour of validity has not
   been confirmed.

**4.4.6 Limitations.** One year, six places and one start date (1 January 2026; the page has since moved its start one year back). At the start of the year the DC differs
because this comparison starts at 15 while IPMA carries its own value from 2025 (Évora, 15 January: 159 against 15 to 20); the
difference disappears after the wet late winter. Neither series was compared with observed fuel moisture or gauge
rain, so a model that appears wrong may be right. IPMA gives no value at some pixels (the centres of Lisbon and Porto),
which were not tested. The comparison was run on 23 and 24 December 2026 and reproduces with the scripts in
`tools/comparison` (see the README there); a rerun covers a later period.

What this concludes is that there is not one "best" model, as expected, and so all models are given as possibilities for FWI runs.


### 4.5 Hot-Dry-Windy index

> **In plain words.** Fire is driven by how hard the air pulls moisture out of the fuel and by how fast it moves.
> The Hot-Dry-Windy index (HDW) multiplies the two: how thirsty the air is (the vapour pressure deficit) and how
> strong the wind is, taking the worst of each in the lowest part of the atmosphere. A higher number means worse
> conditions. The index has no classes: only the number and its changes through the day and from day to day are read.

**4.5.1 Definition.** Srock et al. (2018) define the index as the product of the highest wind speed $U$ and the
highest vapour pressure deficit (VPD) found at the surface and at the pressure levels up to and including the first
level at or above 50 hPa over the surface pressure (about 500 m), in hPa·m s⁻¹:

$$
\mathrm{HDW} = \max(U)\,\cdot\,\max(\mathrm{VPD}_0), \qquad \mathrm{VPD} = e_s(T) - e.
$$

The VPD of every level is brought to the surface by lowering the air adiabatically ($\mathrm{VPD}_0$), so that the
maximum values of VPD and wind may come from different levels. The authors compute the index at 12, 18 and 00 UTC
and take the highest as the value of the day; the paper's units are to be ignored and gives no classes.

**4.5.2 Method used here.** The paper does not give the saturation vapour pressure, nor the quantity kept constant
when the air is lowered. These are taken as follows.

1. Saturation vapour pressure over water, WMO-No. 8 (2024), Annex 4.B, equation 4.B.1, valid from −45 to 60 °C:
   $e_s(t) = 6.112\exp\!\left[17.62\,t/(243.12+t)\right]$ (hPa, $t$ in °C). A value outside the range is not computed.
2. Vapour pressure $e = e_s(T_d)$ from the dew point $T_d$; mixing ratio $r = 622\,e/(p-e)$ in g kg⁻¹
   (Bolton 1980, equation 16, solved for $r$).
3. Lowering from pressure $p$ to the surface pressure $p_0$ at constant mixing ratio: $T_0 = T\,(p_0/p)^{\kappa}$
   with $T$ in kelvin and $\kappa = 0.2854\,(1 - 0.28\times10^{-3}\,r)$ (Bolton 1980, equation 7);
   $e_0 = p_0\,r/(622+r)$; $\mathrm{VPD}_0 = e_s(T_0) - e_0$, never below 0. The surface level itself (2 m temperature
   and dew point, 10 m wind) is not lowered.
4. Wind in m s⁻¹ (10 m wind at the surface, the level wind above). Levels at or below the surface pressure are
   ignored. An hour with a missing or out-of-range value in the layer has no value.

The chart shows the hourly value; the daily highest of 12, 18 and 00 UTC is not shown.

**4.5.3 Data and the layer of each model.** One request per point to the Open-Meteo forecast API gives, for ECMWF
IFS 0.25°, GFS and ICON, the surface pressure, 2 m temperature and dew point and 10 m wind, and temperature, dew point
and wind at 1000, 975, 950, 925, 900 and 850 hPa. GFS and ICON give every level. **ECMWF IFS 0.25° gives 1000, 925
and 850 hPa only** (checked for Lisbon on 22 December 2026: the series for 975, 950 and 900 hPa were empty). For a
surface pressure of 1015 hPa, for example, the first level at or above 50 hPa over the surface is then 925 hPa, about 90 hPa
(about 800 m) above the ground, so the layer of ECMWF is deeper and has fewer levels than that of GFS and ICON (950
hPa, 65 hPa above the ground). The values of the models are therefore not strictly like with
like. The layer of the original study was also coarse: the reanalysis used had levels every 25 or 50 hPa, and only
three levels (the surface, the first level above the surface and the first level above 50 hPa) were guaranteed
(Srock et al. 2018, section 3). The levels actually used for each model are the ones listed by `tools/probe`.

**4.5.4 Verification.** The functions are tested against hand-worked cases: at the surface pressure the VPD equals
$e_s(T) - e_s(T_d)$ (30 °C and 10 °C: 42.34 − 12.26 = 30.08 hPa); air at 950 hPa, 25 °C and 5 °C dew point lowered
to 1000 hPa reaches 29.4 °C and a VPD of 31.7 hPa. For Lisbon, the highest hourly values in the three days requested on
22 December 2026 were 161 (ICON), 180 (GFS) and 225 (ECMWF) hPa·m s⁻¹. IPMA publishes an HDW map from ECMWF with a percentile class; its method and levels are not documented in
the sources read, and Argus values have not been compared with it.

**4.5.5 Limitations.** No classes: the paper gives none, and a percentile climatology for Portugal is not available
here. The product of two maxima is a screening number, not a physical rate; the authors state that it has no
established physical meaning. Values are for a model grid cell, not a ridge or valley (section 7). The model of each
line is named on the chart, and ICON is shown first.


### 4.6 Rural fire danger (PIR)

> **In plain words.** IPMA publishes, every day, a rural fire danger class for each municipality of mainland
> Portugal, for today and the next two days: Reduzido, Moderado, Elevado, Muito elevado or Máximo. When a point is
> picked, the Fire tab shows the class of the municipality that holds the point, above the charts. It is IPMA's
> official class, not a calculation of Argus, and it is for the whole municipality, not for the point.

**4.6.1 Data.** IPMA's open-data files `rcm-d0.json`, `rcm-d1.json` and `rcm-d2.json`
(api.ipma.pt/open-data/forecast/meteorology/rcm/, read by the page; today, tomorrow and the day after; `rcm-d3` does not
exist). Each file holds one class from 1 to 5 for each of the 278 municipalities of mainland Portugal, keyed by the
4-digit code of district and municipality, a date (`dataPrev`) and a run date. IPMA's page for the product is titled
"Perigo de Incêndio Rural (PIR) Continente"; the field in the files and IPMA's product documentation (2021, table 2-5)
call the same quantity RCM, "Risco Conjuntural e Meteorológico". The page names five classes, from the lowest:
Reduzido, Moderado, Elevado, Muito Elevado, Máximo. It does not give numbers for them. That class 1 is Reduzido and
class 5 is Máximo is therefore an inference; it fits the file of 22 December 2026, in which 277 municipalities have
class 1 and one has class 2, and it has not been compared municipality by municipality with IPMA's map. A class number
outside 1 to 5 or a bad code is left out, and a file with fewer than half of its entries valid is refused. A file
that cannot be read leaves its day out; with no file readable the block is not shown.

**4.6.2 Which municipality.** The outlines are the municipalities of the Carta Administrativa Oficial de Portugal
(CAOP 2025, mainland), Direção-Geral do Território (DGT), from the file published as open data; DGT states
CC BY 4.0 for the data of its data centre and asks for the credit "Direção-Geral do Território" (the CAOP downloads
themselves carry no licence text on the pages read). `tools/pir/prepare.py` simplifies the 278 outlines together
(shapely `coverage_simplify`, tolerance 100 m, so that a border shared by two municipalities stays a single line
with no gap and no overlap), converts them to WGS 84 with 4 decimals and keeps the municipality code and name. The
result has 278 outlines and 1.25 MB. A point is placed by a ray-crossing test, holes included. The codes of the outlines
and of IPMA's files are the same 278. The outlines are simplified for finding a municipality, not for drawing:
a point closer to a border than 100 m can be placed in the neighbouring municipality, and a point outside mainland
Portugal has no municipality (the block then says so).

**4.6.3 Limitations.** One class per municipality: a point on a ridge and one in a valley of the same municipality have
the same class. The definition of the class (IPMA's documentation mentions a 20 % threshold for the RCM) was not found in
the pages read, so Argus does not explain how IPMA derives it. Madeira and the Azores are not covered by the file.
IPMA's restrictions on activities in rural areas follow its official publications, not this block.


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

### 5.4 Sounding: tephigram and skew-T

> **In plain words.** The Sounding tab shows the air above the point, from the ground to about 16 km: temperature (red), dew
> point (green) and wind. Where the two lines are close the air is moist; where they are far apart it is dry. The dashed line is air lifted from
> the ground: where it lies to the right of the red line, that air is lighter than its surroundings and rises by itself. A slider changes
> the hour, a button changes between the two diagrams, and a list below says in words what the lines show.

**Data.** Temperature, dew point, wind and height at the pressure levels a model offers, and at the ground the 2 m temperature and dew point,
the 10 m wind and the surface pressure, all from one named model, ICON or GFS. ECMWF is not offered: its free data have too few levels near the ground (see the limits). Levels below the ground are left out. Between points, values follow straight lines in ln p.

**Diagrams.** The tephigram has temperature T and the logarithm of potential temperature as perpendicular axes, turned by 45°. One unit of the
logarithm is drawn as long as 273.15 °C, which makes the pressure lines level at 0 °C. The skew-T has ln p as its height and temperature lines at 45°. Both show the same data.
Wind barbs: a short feather is 5 kt, a long one 10 kt, a triangle 50 kt; the staff points to where the wind comes from.

**Lifted air.** Potential temperature is θ = T (1000/p)^0.2854. Air at T, with dew point T_d (both in K), becomes saturated at (Bolton 1980, eq. 15)

    T_L = 1 / (1/(T_d - 56) + ln(T/T_d)/800) + 56,   p_L = p (T_L/T)^(1/0.2854)                      (4)

and then cools along the pseudoadiabat (Bakhshaii and Stull 2013), solved by a fourth-order Runge-Kutta scheme in ln p:

    p dT/dp = (R_d T + L_v r_s) / (c_p + L_v^2 r_s ε / (R_d T^2))                                      (5)

with r_s = ε e_w/(p - e_w), the WMO formula for e_w (4.5), ε = 0.622, R_d = 287.05 and c_p = 1004.7 J/(kg K), L_v = 2.501 10^6 J/kg. The WMO formula is stated for -45 to
60 °C; it is used below -45 °C too, where the vapour is too little to change the result noticeably.

CAPE and CIN are areas between the virtual temperature T_v = T (1 + r/ε)/(1 + r) of the lifted air and of its surroundings:

    CAPE = R_d ∫ max(0, T_v,air - T_v,env) d ln p  from free convection to equilibrium,
    CIN  = R_d ∫ min(0, T_v,air - T_v,env) d ln p  from the start to free convection                    (6)

The level of free convection is the lowest one, at or above saturation, where the difference is positive; the equilibrium level is the highest where it stops being positive.
"CAPE, highest" lifts the air with the highest equivalent potential temperature (Bolton 1980) in the lowest 300 hPa.

**Plain reading.** Each line is a fixed rule:

| Line | Rule |
|---|---|
| Mixing | Parcel method (Holzworth 1964, as described by Seidel et al. 2010): the height where the virtual potential temperature first equals that at the ground |
| Inversion | Temperature rises with height by 0.5 °C or more, starting in the lowest 3000 m |
| Driest air, strongest wind | Extremes among the levels of the lowest 3000 m |
| Low-level jet | At least 12 m/s in the lowest 3000 m and at least 6 m/s more than the weakest wind between it and 3000 m (Bonner 1968, first category, as restated by later studies) |
| Stable, conditional, unstable | Cooling with height below that of rising saturated air, between it and that of dry air (9.76 °C/km), or above that of dry air |

**Checks.** Against the values published in the tests of the MetPy library: condensation level within 1.5 hPa and 0.15 °C, pseudoadiabat within 0.15 °C down to
400 hPa, equivalent potential temperature within 0.1 K, CIN within 8 J/kg. Added up on MetPy's few points, CAPE is 233 against 224 J/kg. A second calculation that conserves equivalent
potential temperature gives CAPE within 5 %.

Table 5.4a compares two soundings with IPMA's tephigrams (ECMWF, run of 22 December 2026, 00 UTC). For this check the calculation was given the ECMWF values of Open-Meteo for the same hours; the page does not offer that model.

| | Lisbon 00 UTC, IPMA | Argus | Castelo Branco 09 UTC, IPMA | Argus |
|---|---|---|---|---|
| Condensation level, m above sea | 463 | 479 | 852 | 802 |
| Lifted index, °C | 9 | 9.8 | 16 | 15.3 |
| CAPE | none | none | none | none |

Table 5.4b compares the mean CAPE of 72 hours with the one GFS itself gives (J/kg, GFS profiles, December 2026).

| Place | GFS | Argus, air of 2 m | Argus, air of the first level above the ground |
|---|---|---|---|
| Darwin | 382 | 548 | 404 |
| Manaus | 434 | 851 | 406 |
| Kinshasa | 485 | 952 | 642 |

The 2 m air is warmer and moister than the layer above it, so CAPE from the ground is higher than that of models that lift a deeper layer.

**Limits.**

- Few levels: in the lowest 3000 m over Lisbon ICON gave 7 and GFS 8 (ECMWF 3, which is why it is left out). IPMA's tephigram for Lisbon showed a thin inversion near 750 hPa that
  none of the three gave as a rise of 0.5 °C or more. The reading therefore states the number of levels when it finds no inversion.
- It is a forecast for a grid cell, not a balloon measurement, and it does not contain the heat or moisture of a fire.
- The parcel method depends strongly on the 2 m temperature and gives zero on a stable night even when wind mixes the air.
- Dew points off the left edge of the diagram are cut; the pointer still reads them.

## 6. Weather maps

> **In plain words.** In the Vigil tab, the button with the wavy lines (top left of the map) opens a list of weather maps. One at a time is laid over the map, with
> a slider for the hour and a play button that moves it forward, so that a front or a dry air mass can be followed as it
> travels. Nothing is downloaded until a map is chosen. The same list has IPMA's rain radar, which shows what was observed in the last 3 hours.

### 6.1 Data

The maps are drawn from the ECMWF open data: IFS high-resolution forecast on a global 0.25° grid (about 25 km), and for the CAPE + CIN map from
NCEP's GFS on a grid of the same size, because the ECMWF open data hold no CIN. Runs of 00 and 12 UTC are used, every 6 hours to 240 hours. The newest run whose last hour is published is used; the bar names it. The page reads the
index of a forecast hour, which states the place of each field in the file, and asks only for those bytes. A field
is 0.2 to 0.8 MB, so an hour of one map takes about 0.3 to 3 MB (run of 22 December 2026, 12 UTC). What was downloaded is kept
in memory, up to 80 MB, so going back in time asks for nothing again.

At most two downloads run together. When ECMWF's server fails or refuses, the official copy on Google Cloud is asked, and both once more after
a pause; GFS is read from NOAA's bucket on Amazon Web Services. The browser's own store is not used for these requests, because Chrome
serves one request for an address at a time from it.

The files are GRIB2, with CCSDS 121.0-B packing at ECMWF and grouped second differences (template 5.3) at NCEP. They are unpacked in the browser by `site/js/grib2.js`. For seven fields of
that run (500 hPa height, sea level pressure, 10 m wind component, CAPE, specific humidity at 850 hPa, precipitation and relative humidity at
700 hPa) each of the 1 038 240 values was compared with the reading of GDAL (QGIS 4.4.0), and so were the CAPE and CIN of GFS (22 December 2026, 12 UTC, 30 hours): no value differs.

### 6.2 Maps

| Map | Colours | Lines and arrows |
|---|---|---|
| 500 hPa + pressure | Height of 500 hPa, dam | Sea level pressure every 4 hPa; highs and lows |
| 850 hPa temperature | Temperature, °C | Wind at 850 hPa |
| 700 and 850 hPa humidity | Relative humidity as ECMWF gives it, % | |
| Jet stream | Wind speed at 300 hPa from 100 km/h | Wind at 300 hPa |
| 10 m wind | Wind speed from 10 km/h | Wind at 10 m |
| 2 m humidity | Relative humidity over water, %, equation 1 | |
| CAPE | ECMWF's most unstable CAPE (`mucape`) from 25 J/kg, with the limits of IPMA's maps | |
| CAPE + CIN | GFS CAPE of the most unstable air (layer "255-0 mb above ground"), same limits | GFS CIN of the same air in J/kg, as numbers: the strongest value of each square where CAPE is 25 J/kg or more and CIN is -25 J/kg or stronger |
| Bulk shear | Equation 2, from 20 kt | Height of 500 hPa every 4 dam; wind at 10 m (black) and 500 hPa (white) |
| C-Haines | Index of 5.3 in its four classes | |

Relative humidity at 2 m uses the saturation vapour pressure e_w of the WMO guide (4.5), with temperature T and dew point T_d:

    RH = 100 e_w(T_d) / e_w(T)                                                    (1)

Bulk shear is the size of the difference between the wind vectors at 500 hPa and at 10 m, in knots:

    S = 1.943844 sqrt((u500 - u10)^2 + (v500 - v10)^2)                            (2)

C-Haines needs the dew point at 850 hPa, which the files do not hold. It is found from the specific humidity q and the
pressure p = 850 hPa through the vapour pressure e, and the WMO formula solved for the temperature:

    e = q p / (0.622 + 0.378 q),   x = ln(e / 6.112),   T_d = 243.12 x / (17.62 - x)    (3)

### 6.3 Drawing

Colours are bands with fixed limits, blended between the four nearest grid points. Contour lines come from marching squares on the grid points of the
area on screen; when that area is large the points are thinned and each is the mean of those around it. Highs and lows are
points above or below every other within 5 degrees. Arrows show the direction only and all have one length; colours give the speed.

A map or the radar can be laid over any basemap: the dark and light maps of Argus, OpenStreetMap, aerial photographs or satellite pictures. It covers place
names, relief shading and land cover in part. Both are shown in the Vigil tab only: when another tab is opened they leave the map, and the same map and
hour come back with the Vigil tab. A simulated fire is shown in the Ignis tab only, so the two are never on the map together.

### 6.4 Limits of the maps

- The grid is about 25 km: valleys, ridges and sea breezes are not resolved.
- Over high ground the 850 hPa level lies below the surface, and ECMWF's values there are extrapolated.
- CAPE and CIN describe moist rising air (thunderstorms). In hot, dry and well mixed air CAPE can be near zero although a fire's
  column can grow; C-Haines (temperature fall and dryness between 850 and 700 hPa) is the map for that case.
- The two CAPE maps come from different models and can disagree.
- One forecast is shown, not an ensemble; beyond a few days its details are uncertain (2.1).
- The Convection tab takes its CAPE from Open-Meteo; the most unstable CAPE of the maps is another definition and can be higher.
- The meaning of each band is given by its limits. Only the C-Haines classes come from a published table (5.3).

### 6.5 Rain radar

The radar shows the rain rate observed over mainland Portugal by IPMA's radars (mm/h), one picture every 5 minutes for the last 3 hours.
The pictures are those of IPMA's dynamic radar page. The newest is found by its name, which carries the time in UTC, going back at most one hour; on
23 December 2026 pictures were published about 3 minutes after their time. While the newest picture is on screen, a newer one is looked for every minute.

The pictures are 1500 by 2331 points in Web Mercator, with corners at 34.0115 and 43.7929° N, 12.4548 and 4.3455° W. Two capes of the coastline drawn in
the pictures (Cape St Vincent and Cabo Raso) fall within 2 points, about 1 km, of their coordinates. The colour key repeats the 16 bands of IPMA's legend;
each colour is the one in the middle of the band, while the legend changes gradually within some bands.

Limits:

- IPMA's server allows a page to show the pictures but not to read their values, so no rain rate is given under the pointer, and the picture lies
  over all other layers, place names included.
- The pictures are not shown on the tilted 3D map, because they cannot follow the relief.
- When a picture is missing nothing is drawn for that time, and the bar says so. When the newest is over 20 minutes old the bar says that too.
- Radar measures echoes aloft: rain can evaporate before the ground, high ground blocks the beam, and echoes that are not rain can appear.
  No echo does not prove that no rain fell.
- The addresses are not part of IPMA's open data service and can change without notice.

## 7. Known limits of the weather panel

- **Point, not area.** Models run on grids of kilometres; a point on a ridge, in a valley or on the coast is
  represented by a grid cell, with its own height.
- **Model output.** A forecast is only as good as its run. The panel does not show the run time of each model.
- **Rain.** Models disagree most about rain, and the slow fire danger codes depend on it (4.2).
- **Ensembles.** The members are one model's perturbations, not a multi-model ensemble. The three models have
  different numbers of members, so the width of their bands is not strictly comparable.
- **Daily against hourly.** IPMA's official indices are daily; Argus's FWI2025 is hourly. Class limits written
  for the daily values are an approximation when applied to hourly ones.
- **IPMA's MF2 service** is not guaranteed to stay: AROME-PT and IPMA's daily fire indices are optional and
  disappear without error when the service does.

## References

- Bakhshaii, A., Stull, R. (2013). Saturated pseudoadiabats: a noniterative approximation. *Journal of Applied Meteorology and Climatology* 52, 5–15.
  Equation as given in the documentation of MetPy; the article was not read.
- Bolton, D. (1980). The computation of equivalent potential temperature. *Monthly Weather Review* 108, 1046–1053.
  doi:10.1175/1520-0493(1980)108<1046:TCOEPT>2.0.CO;2.
- Bonner, W.D. (1968). Climatology of the low level jet. *Monthly Weather Review* 96, 833–850. Not read; criteria as restated by later studies.
- Bugalho, L. (2018). Temporal variability of the Haines index and its relationship with forest fire in Portugal.
  In: Viegas, D.X. (ed.), *Advances in Forest Fire Research 2018*, pp. 127–137. Imprensa da Universidade de
  Coimbra. doi:10.14195/978-989-26-16-506_12.
- CCSDS. *Lossless Data Compression*, Recommended Standard 121.0-B (the packing of the ECMWF files).
- ECMWF. *Open data*. ecmwf.int/en/forecasts/datasets/open-data (read 23 December 2026).
- Holzworth, G.C. (1964). Estimates of mean maximum mixing depths in the contiguous United States. *Monthly Weather Review* 92, 235–242.
  Not read; method as described by Seidel, D.J., Ao, C.O., Li, K. (2010), *Journal of Geophysical Research* 115, D16113, doi:10.1029/2009JD013680.
- IPMA (2021). *Documentação produtos fogos IPMA, Multisites*, version 2021-12-03, section 3.5 and table 2-5.
- IPMA. *Perigo de Incêndio Rural (PIR) Continente*. ipma.pt/pt/riscoincendio/ (class names read 22 December 2026).
- DGT, Direção-Geral do Território. Carta Administrativa Oficial de Portugal, CAOP 2025 (Continente), open data;
  dgterritorio.gov.pt/cartografia/cartografia-tematica/caop (terms: dgterritorio.gov.pt/dados-abertos, read 22 December 2026).
- IPMA. MF2 map service, mf2.ipma.pt: LSA SAF fire weather products and AROME-PT (point queries read December 2026).
- MetPy, Unidata: source and tests of the thermodynamic calculations, github.com/Unidata/MetPy (read 23 December 2026).
- Open-Meteo. *Ensemble API*. open-meteo.com/en/docs/ensemble-api (read 23 December 2026).
- Open-Meteo. *API rate limiting*. github.com/open-meteo/open-meteo, docs/api-rate-limiting.md (read 23 December 2026).
- Mills and McCaw (2010), CAWCR Technical Report 20, as cited by IPMA (2021) and Bugalho (2018). (Not read.)
- National Weather Service Louisville. *Env Parameters and Indices*. weather.gov/lmk/indices (read 22 December 2026).
- Srock et al. (2018). The Hot-Dry-Windy Index: a new fire weather index. *Atmosphere* 9(7), 279.
  doi:10.3390/atmos9070279.
- WMO (2024). *Guide to Instruments and Methods of Observation*, Volume I, WMO-No. 8, Annex 4.B (equation 4.B.1).
