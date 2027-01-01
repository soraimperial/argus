# Argus fire spread model: methods and verification

**Rothermel surface fire spread with standard and regional fuel models, crown fire, minimum-travel-time growth,
and two documented modes: Reference (reproduces BehavePlus/FlamMap) and Argus (Reference plus
published improvements).**

> **SIMULATION ≠ REALITY.** Argus is an exploratory and educational tool. It is not an operational
> fire behaviour system, and its output must never be used to decide an evacuation, a suppression
> tactic or a prescribed burn.

This document is about simulated fires. The outlines of real fires drawn from satellite hotspots are described in [PERIMETERS.md](PERIMETERS.md).

> **Implementation status (December 2026).** The table says which parts of this document the software
> implements today. Parts marked planned are specified here and not yet built; no result of the planned
> parts is reported anywhere in this document.
>
> | Part | Status |
> |---|---|
> | Fuel models, Rothermel spread, wind, vectoring, shape, outputs (2, 3, 5–8) | Built; checked against published values and 13 BehavePlus runs (12.1) |
> | Dead fine fuel moisture: tables, scenarios, hourly series (4) | Built; a continuous moisture model from the weather history is not (14) |
> | Live shrub moisture from the Drought Code (4.4) | Built, Argus mode; tested on samples of 24 places, one of them in Portugal |
> | Terrain: slope and aspect from an elevation grid (6.2) | Built; checked against `gdaldem` |
> | Grid growth with Rothermel behaviour in every cell, both modes (9, 11) | Built and used by the web page |
> | Behaviour, intensity classes, head, flanks and back, size and shape of a simulated fire (8) | Built and used by the web page |
> | Dead fuel moisture estimates against measurements (4.7) | Tested: pine and eucalyptus leaves in Portugal, grass in Spain, shrubs in the United Kingdom, day and night in Hawaii; rain term for forest litter calibrated in Portugal and confirmed in Australia; damp air in forest (4.7.12) tested at Lousã in all months, nights after rain not settled |
> | Moisture in grid runs (4, 11) | Built and used by the web page: dead fuel moisture from the weather (4.5) by default, or entered; live fuel moisture from the Drought Code (shrubs, Argus mode, 4.4), the standard scenarios or entered, constant in time |
> | National fuel map (2.7.1) | Built and used by the web page, both modes; not checked in the field |
> | Crown fire (8.1) | Built and used in every run, both modes; the page does not yet show where the crowns burn |
> | Build-up of a new fire (9.6) | Built, Argus mode |
> | Quiet hours set by the user (9.7) | Built, Argus mode; off unless chosen |
> | Model details listed with each result (11) | Built |
> | Stencil error against the analytic ellipse (C1, 12.2) | Measured for 16 and 32 steps |
> | Fire Weather Index, FWI2025 (4.6): calculation and browser-saved weather history | Built; checked against the official sample season. Shown on the results page as the run's class |
> | FWI classes by IPMA's limits on the results page (4.6) | Built; limits applied to hourly values is an approximation |
> | Choice of the weather model that drives a run (9.4): ICON, ECMWF IFS or GFS | Built |
> | Forecast ensembles (11.1) | Planned |
> | Comparison with FlamMap on real landscapes (12.3) | Planned |
> | Comparison with real fires (12.4) | First test, 13 fires of August 2025: simulated fires are too large and too round |

> **How to read this document.** It is written like a scientific methods paper, with every equation
> and its source. You do not need the equations to follow it. Each section opens with a short
> **In plain words** note that says what the section does and why it matters; the mathematics after
> it is there so that anyone can check the work. Terms are explained in the glossary at the end.
> Two words recur throughout: **Reference mode** copies the standard US tools (BehavePlus and
> FlamMap) as exactly as possible, so that Argus can be checked against them; **Argus mode** adds
> published improvements, each one named and cited.

<!-- toc -->
**Contents**

- [Abstract](#abstract)
- [1. Introduction](#1-introduction)
  - [1.1 Purpose](#11-purpose)
  - [1.2 Relation to existing systems](#12-relation-to-existing-systems)
  - [1.3 Scope](#13-scope)
  - [1.4 Units](#14-units)
  - [1.5 Notation](#15-notation)
- [2. Fuel description](#2-fuel-description)
  - [2.1 Fuel model parameters](#21-fuel-model-parameters)
  - [2.2 Standard fuel models](#22-standard-fuel-models)
  - [2.3 Dynamic fuel models](#23-dynamic-fuel-models)
  - [2.4 Regional fuel models: Portugal](#24-regional-fuel-models-portugal)
  - [2.5 Custom fuel models](#25-custom-fuel-models)
  - [2.6 Rate of spread adjustment factors](#26-rate-of-spread-adjustment-factors)
  - [2.7 Fuel models from land cover: Portugal](#27-fuel-models-from-land-cover-portugal)
    - [2.7.1 National fuel map (experimental)](#271-national-fuel-map-experimental)
  - [2.8 Typical stands from land cover: Portugal](#28-typical-stands-from-land-cover-portugal)
- [3. Surface fire spread: Rothermel (1972) with Albini (1976a)](#3-surface-fire-spread-rothermel-1972-with-albini-1976a)
  - [3.1 Model structure](#31-model-structure)
  - [3.2 Weighting factors](#32-weighting-factors)
  - [3.3 Moisture of extinction](#33-moisture-of-extinction)
  - [3.4 Characteristic values by category](#34-characteristic-values-by-category)
  - [3.5 Fuel bed values](#35-fuel-bed-values)
  - [3.6 Reaction intensity](#36-reaction-intensity)
  - [3.7 Propagating flux and heat sink](#37-propagating-flux-and-heat-sink)
  - [3.8 Wind and slope factors](#38-wind-and-slope-factors)
  - [3.9 Rate of spread](#39-rate-of-spread)
- [4. Fuel moisture](#4-fuel-moisture)
  - [4.1 Entered values](#41-entered-values)
  - [4.2 Estimated dead fine fuel moisture: Rothermel (1983) tables](#42-estimated-dead-fine-fuel-moisture-rothermel-1983-tables)
  - [4.3 Estimated 10-h and 100-h moisture](#43-estimated-10-h-and-100-h-moisture)
  - [4.4 Live fuel moisture](#44-live-fuel-moisture)
  - [4.5 Moisture over time](#45-moisture-over-time)
  - [4.6 Fire Weather Index (FWI2025)](#46-fire-weather-index-fwi2025)
  - [4.7 Choice of the dead fuel moisture estimate: test against measurements](#47-choice-of-the-dead-fuel-moisture-estimate-test-against-measurements)
  - [4.8 Weather at several heights: test against station measurements](#48-weather-at-several-heights-test-against-station-measurements)
- [5. Wind](#5-wind)
  - [5.1 From the forecast height to the reference height](#51-from-the-forecast-height-to-the-reference-height)
  - [5.2 Wind adjustment factor](#52-wind-adjustment-factor)
  - [5.3 Wind limit](#53-wind-limit)
- [6. Combining wind and slope](#6-combining-wind-and-slope)
  - [6.1 Wind and slope as vectors](#61-wind-and-slope-as-vectors)
  - [6.2 Slope and aspect from the elevation grid](#62-slope-and-aspect-from-the-elevation-grid)
- [7. Fire shape](#7-fire-shape)
  - [7.1 Length-to-breadth ratio](#71-length-to-breadth-ratio)
  - [7.2 Ellipse dimensions and spread in any direction](#72-ellipse-dimensions-and-spread-in-any-direction)
- [8. Fire behaviour outputs](#8-fire-behaviour-outputs)
  - [8.1 Crown fire in forest cells](#81-crown-fire-in-forest-cells)
- [9. Fire growth: minimum travel time](#9-fire-growth-minimum-travel-time)
  - [9.1 Method](#91-method)
  - [9.2 Non-burnable cells](#92-non-burnable-cells)
  - [9.3 Search](#93-search)
  - [9.4 Weather during the run](#94-weather-during-the-run)
  - [9.5 The area simulated](#95-the-area-simulated)
  - [9.6 Build-up of a new fire (Argus mode)](#96-build-up-of-a-new-fire-argus-mode)
  - [9.7 Quiet hours set by the user (Argus mode)](#97-quiet-hours-set-by-the-user-argus-mode)
- [10. Concessions for computation in a browser](#10-concessions-for-computation-in-a-browser)
- [11. Reference mode and Argus mode](#11-reference-mode-and-argus-mode)
  - [11.1 Ensembles and conditional burn probability (Argus mode)](#111-ensembles-and-conditional-burn-probability-argus-mode)
- [12. Verification](#12-verification)
  - [12.1 Tests against published values](#121-tests-against-published-values)
  - [12.2 Tests of the growth method](#122-tests-of-the-growth-method)
  - [12.3 Comparison with BehavePlus and FlamMap](#123-comparison-with-behaveplus-and-flammap)
  - [12.4 Comparison with real fires](#124-comparison-with-real-fires)
- [13. Limitations](#13-limitations)
- [14. Future work](#14-future-work)
- [Glossary](#glossary)
- [References](#references)
<!-- /toc -->

### The calculation at a glance

```mermaid
flowchart LR
    W[Weather forecast<br/>wind, temperature, humidity, cloud] --> M[Fuel moisture<br/>section 4]
    W --> U[Wind at flame height<br/>section 5]
    T[Terrain<br/>slope, aspect, elevation] --> M
    T --> V
    F[Fuel model<br/>section 2] --> R
    M --> R[Rothermel spread rate<br/>section 3]
    U --> R
    R --> V[Wind and slope combined<br/>section 6]
    V --> S[Fire shape<br/>section 7]
    S --> C[Fire in the tree crowns<br/>section 8.1]
    C --> O[Intensity, flame length<br/>section 8]
    C --> G[Growth over the map<br/>section 9]
```

---

## Abstract

Argus computes surface and crown fire behaviour and growth in a web browser from public weather, terrain and
land cover data. Surface rate of spread, reaction intensity, fireline intensity and flame length
follow Rothermel (1972) with the corrections of Albini (1976a), in the form documented by Andrews
(2018), using the 13 fuel models of Anderson (1982), the 40 fuel models of Scott and Burgan (2005)
and region-specific fuel models such as the Portuguese set of Fernandes and Loureiro (2025). Wind is
reduced from the 10 m forecast height to the 20 ft reference height and then to midflame height
following Andrews (2012). Wind and slope effects are combined as vectors. Fire shape is elliptical
(Anderson 1983, as modified by Finney 1998), and growth over the landscape is computed as a minimum
travel time problem (Finney 2002). In forest, the start, type and rate of crown fire are calculated for a typical stand of each forest type
(section 8.1). Dead fine fuel moisture can be entered or estimated from
the weather: with the tables of Rothermel (1983) in Reference mode, and in Argus mode with those tables, a rain term and the Fine Fuel
Moisture Code under trees and the MK5 equation in shrubs and grass (section 4.5). The Canadian
Fire Weather Index is computed hourly (FWI2025) as a separate measure of fire weather. The index itself does not enter the spread calculation; two of its
codes do, in Argus mode: the Drought Code for the moisture of live shrubs (section 4.4) and the Fine Fuel Moisture Code for dead fuel under trees in damp air.

Two modes are provided. **Reference mode** reproduces the equations and options of BehavePlus 7 so
that every result can be checked against it; it follows FlamMap where BehavePlus has no equivalent.
**Argus mode** adds published improvements, each listed with its source: the cap on the head rate
recommended by Andrews et al. (2013) in place of the Rothermel wind limit, the BehavePlus criterion
for sheltered wind adjustment (Andrews 2012), hour-by-hour moisture and weather, and the build-up of a new fire. Ensembles over
forecast uncertainty are planned (section 11.1). Every departure from the reference systems is listed in sections 10 and 11.
Verification against published worked values and against BehavePlus is described in section 12. In a first comparison with 13 real fires
the simulated fires were too large and too round (section 12.4).

---

## 1. Introduction

### 1.1 Purpose

Many web fire simulators do not state which equations they solve. Argus does the opposite: every
equation used is written out here with its source, the reason it was chosen, and how the code is
checked against it. Nothing in the fire physics is new. The contribution is the assembly of
established, published methods into a tool that runs without installation, and an open account of
every choice made in that assembly.

### 1.2 Relation to existing systems

| System | What it is | Role here |
|---|---|---|
| BehavePlus (Heinsch and Andrews 2010) | Point fire behaviour calculator built on the Rothermel model | Reference for point values: rate of spread, intensity, flame length, effective wind, fine dead fuel moisture tables |
| FARSITE (Finney 1998) | Fire growth by perimeter expansion over time-varying conditions | Reference for wind adjustment, fire shape and vectoring rules in spatial runs |
| FlamMap (Finney 2006) | Landscape fire behaviour and minimum-travel-time growth under constant conditions | Reference for spatial growth in Reference mode |

FARSITE and FlamMap use the same wind adjustment method (Andrews 2012, Table 10) and the same fire
shape (Finney 1998). Argus implements those rules, not FARSITE's perimeter-expansion algorithm.

### 1.3 Scope

Argus models **surface fire** and, in forest, **crown fire** (section 8.1). Spotting is not modelled
(section 13). The rates are those of steady spread under the stated inputs; in Argus mode a new fire builds up to them (section 9.6).

### 1.4 Units

The Rothermel equations are written and computed in the original US customary units (ft, lb, Btu,
min), as in Rothermel (1972) and Andrews (2018), so that intermediate values can be compared directly
with the published tables. Inputs are converted at entry and outputs at display. The conversion
factors follow from the exact definitions of the foot, the pound and the International Table Btu:

| Quantity | Conversion |
|---|---|
| Length | 1 ft = 0.3048 m |
| Load | 1 lb/ft² = 4.88243 kg/m²; 1 t/ha = 0.0204816 lb/ft²; 1 ton/acre = 0.0459137 lb/ft² |
| Surface-area-to-volume ratio | 1 m⁻¹ = 0.3048 ft⁻¹ |
| Heat content | 1 Btu/lb = 2.326 kJ/kg |
| Heat per unit area | 1 Btu/ft² = 11.3565 kJ/m² |
| Reaction intensity | 1 Btu ft⁻² min⁻¹ = 0.189275 kW/m² |
| Fireline intensity | 1 Btu ft⁻¹ s⁻¹ = 3.46147 kW/m |
| Speed | 1 mi/h = 88 ft/min = 0.44704 m/s |
| Reference wind height | 20 ft = 6.096 m |

### 1.5 Notation

Subscripts $i$ and $j$ mean category (dead, live) and size class. Where the literature uses one symbol
for two quantities, one of them is renamed here. The symbols that recur across sections:

| Symbol | Meaning | Section |
|---|---|---|
| $R_0$, $R_H$, $R_\gamma$ | Rate of spread with no wind and no slope; at the head of the fire; at angle $\gamma$ from the head | 3.9, 6, 7.2 |
| $\phi_w$, $\phi_s$, $\phi_E$ | Wind, slope and effective wind factors (multipliers of $R_0$) | 3.8, 6 |
| $\varphi$ | Slope angle; $\tan\varphi$ is rise over horizontal distance | 3.8, 6.2, 9.1 |
| $\chi_k$ | Slope angle of cell $k$ along the direction of a step | 9.1 |
| $\beta$, $\beta_{op}$ | Packing ratio and optimum packing ratio | 3.5 |
| $\sigma$, $\delta$ | Surface-area-to-volume ratio; fuel bed depth | 2.1, 3.5 |
| $U$, $U_{10}$, $U_{20}$, $U_E$ | Midflame wind speed; wind at 10 m and at 20 ft; effective wind speed | 5, 6 |
| $H_c$, $f_c$ | Canopy height; crown fill portion | 5.2 |
| $\omega$, $\alpha$ | Angle from upslope to the direction the wind blows towards; direction of maximum spread from upslope | 6.1 |
| $\gamma$, $\theta$, $e$ | Angle from the head direction; angle on the ellipse; eccentricity | 7.2, 8 |
| $\psi$, $\lambda_k$ | Direction of a step; upslope direction of cell $k$ (compass bearings) | 9.1 |

---

## 2. Fuel description

> **In plain words.** The model cannot see a real shrubland or pine litter bed. It sees a *fuel
> model*: a short list of numbers describing a typical fuel bed. How much fuel there is per square
> metre, split by size (fine needles and twigs burn very differently from branches), how deep the
> bed is, how fine the particles are, how much heat they release, and how wet the dead fuel can be
> before it stops carrying fire. Choosing the fuel model is often the biggest decision in any
> Rothermel simulation, because small fuel dominates fire spread.

### 2.1 Fuel model parameters

A fuel model describes a fuel bed by size class. For each class $j$ of category $i$ ($i = 1$ dead,
$i = 2$ live) it gives:

| Symbol | Meaning | Unit |
|---|---|---|
| $\left(w_0\right)_{ij}$ | Oven-dry fuel load | lb/ft² |
| $\sigma_{ij}$ | Surface-area-to-volume ratio | ft⁻¹ |
| $h_{ij}$ | Low heat content | Btu/lb |
| $(\rho_p)_{ij}$ | Oven-dry particle density | lb/ft³ |
| $\left(S_T\right)_{ij}$ | Total mineral content | fraction |
| $\left(S_e\right)_{ij}$ | Effective (silica-free) mineral content | fraction |
| $\left(M_f\right)_{ij}$ | Fuel moisture content (dry weight basis) | fraction |
| $\delta$ | Fuel bed depth | ft |
| $\left(M_x\right)_1$ | Dead fuel moisture of extinction | fraction |

Dead classes are 1-h, 10-h, 100-h and, in dynamic models, dead herbaceous. Live classes are
herbaceous and woody.

### 2.2 Standard fuel models

- **Anderson (1982), 13 models.** Loads and surface-area-to-volume ratios are taken from Albini
  (1976b, Table 7), which gives them in lb/ft² to three decimals. Andrews (2018, Table 8a) lists the
  same models in tons/acre rounded to one or two figures. The unrounded values are used because the
  characteristic values tabulated by Andrews (2018) are reproduced with them (section 12). The file
  `fuels/anderson-1982.json` stores them as static models (codes FM1 to FM13) with one live class.
  Albini (1976b) does not say whether it is herbaceous or woody; the class is taken from Andrews (2018,
  Table 8a): herbaceous for model 2, woody for models 4, 5, 7 and 10. Anderson (1982, Table 1) gives the
  same loads in tons/acre; the 10-h load of model 9 is printed there as "41" and is 0.41.
- **Scott and Burgan (2005), 40 models.** Parameters from Scott and Burgan (2005, Table 7).
- For all 53 models the 10-h surface-area-to-volume ratio is 109 ft⁻¹, the 100-h ratio 30 ft⁻¹,
  total mineral content 0.0555, effective mineral content 0.010 and particle density 32 lb/ft³
  (Scott and Burgan 2005; Andrews 2018, Table 8a). Heat content is as tabulated for each model.

All values were transcribed from the page images of the original reports.

**Fuel model 7, live woody surface-area-to-volume ratio.** Albini (1976b, Table 7) prints 1550 ft⁻¹;
Andrews (2018, Table 8a) prints 1500 ft⁻¹. Andrews (2018) also tabulates the characteristic
surface-area-to-volume ratio of model 7 as 1,552 ft⁻¹. Computing that value with the equations of
section 3 and the loads of Albini (1976b) gives 1,552 ft⁻¹ with 1500 and 1,562 ft⁻¹ with 1550. Argus
therefore uses 1500 ft⁻¹, the value consistent with current systems, and checks it against
BehavePlus.

### 2.3 Dynamic fuel models

In dynamic models (Scott and Burgan 2005) part of the live herbaceous load is moved to a dead
herbaceous class as the herbaceous fuel cures. The fraction transferred is

$$
T \;=\; \frac{1.2 - M_{\text{herb}}}{0.9}, \qquad 0 \le T \le 1,
$$

where $M_{\text{herb}}$ is live herbaceous moisture as a fraction. The formula takes a fraction, not
a percentage: 60% is entered as 0.60, which gives $T = 0.667$. Andrews (2018, Table 7) prints the
rounded form $T = -1.11\,M_{\text{herb}} + 1.33$ and credits Burgan (1979), which was not consulted.
The exact form used here is the straight line through the two end points that Scott and Burgan
(2005) state (all load at 30%, none at 120%). It reproduces their 67% transferred at 60% moisture
and the BehavePlus 7.1.4 result for GR1 (section 12); the rounded form gives 66.4% and 0.7% less
spread rate. The exact form is used in both Reference and Argus modes (section 11). All load is
transferred at 30% moisture or less ($T = 1$), none at 120% or more ($T = 0$). The transferred load
keeps the live herbaceous surface-area-to-volume ratio and takes the moisture of the dead 1-h class
(Scott and Burgan 2005). Static models never transfer load.

### 2.4 Regional fuel models: Portugal

> **In plain words.** The US fuel models do not describe Portuguese eucalypt litter, gorse or
> Mediterranean shrubland well, so Portugal has its own set of 18 fuel models. They were built from
> the national forest inventory and tuned against real and experimental fires in Portugal. Argus
> uses them exactly as published. Several slightly different copies of "the same" models are in
> circulation. Argus uses the published reference table and keeps one other copy as a variant,
> for checking against FlamMap and BehavePlus. Every difference between the two is listed below.

**Source.** Fernandes and Loureiro (2025) define 18 fuel models for mainland Portugal in three
groups: litter (F), litter with understorey (M) and shrub or herbaceous vegetation (V), with codes
for FARSITE and FlamMap (211–237). For each model they give:
- fuel bed depth;
- 1-h, 10-h, 100-h, live woody and live herbaceous loads;
- surface-area-to-volume ratios for 1-h, live herbaceous and live woody fuel;
- one heat content;
- dead fuel moisture of extinction.

The parameter values are identical, model by model, to those of the 2021 edition (Fernandes and
Loureiro 2021). The 2025 edition adds a wind adjustment factor per model (see below).

The models were developed from 6911 plots of the 2005–06 National Forest Inventory (Fernandes et al.
2009, p. 351). Fire behaviour was simulated in BehavePlus, and the models were calibrated against
five benchmarks:
- experimental fires, including cases from the literature;
- laboratory fires in litter beds;
- observations of prescribed fires and wildfires in Portugal;
- post-fire severity assessments;
- the eucalypt spread model of Gould et al. (2007).

The calibration mainly adjusted fuel bed depth, and also surface-area-to-volume ratio, load and
extinction moisture (Fernandes et al. 2009, p. 351). Because the set was calibrated with the
Rothermel model as a whole, Argus uses it with the equations of section 3 unchanged and with no
further adjustment factors (section 2.6). Loads in t/ha, surface-area-to-volume ratios in m⁻¹ and
heat content in kJ/kg are converted with the factors of section 1.4.

**Inputs not given in the reference document.**

| Input | Value used | Source |
|---|---|---|
| 10-h and 100-h surface-area-to-volume ratio | 109 and 30 ft⁻¹ | Scott and Burgan (2005, p. 2) |
| Total and effective mineral content | 0.0555 and 0.010 | Scott and Burgan (2005, p. 2) |
| Particle density | 32 lb/ft³ | Scott and Burgan (2005, p. 2) |
| Separate dead and live heat content | The document's single value, for both | Fernandes and Loureiro (2025) |
| Static or dynamic | Dynamic: M-H, M-F, V-MH, V-Hb, V-Ha. All others static | The authors' BehavePlus files (Fernandes 2025) |

Scott and Burgan (2005, p. 2) explain that mineral contents and particle density have never been
under the user's control when building a custom fuel model in the fire modelling systems, and that
10-h and 100-h ratios are generally not either. The constant values of Rothermel (1972) therefore
apply to every custom model run in those systems, and Argus uses the same.

**Variant for comparison: the simulation files.** The record of Fernandes (2025) distributes the
models as ready-to-use files for BehavePlus (one file per model, metric units stated in each file)
and for FlamMap/FARSITE. Argus keeps the values of the BehavePlus files as a named variant, *PT 2025
simulation files*. It is used only to compare Argus with BehavePlus or FlamMap runs that load those
files. It differs from the reference document in these values; all others agree within the rounding
of the files:

| Model | Parameter | Reference document (default) | Simulation files (variant) |
|---|---|---|---|
| V-Ha | 1-h load | 0.65 t/ha | 0.50 t/ha |
| V-Ha | 10-h load | 0.15 t/ha | 0.10 t/ha |
| V-Ha | Live herbaceous load | 2.35 t/ha | 2.50 t/ha |
| V-Ha | Live woody load | 0.40 t/ha | 0.30 t/ha |
| V-Ha | Live herbaceous surface-area-to-volume ratio | 5500 m⁻¹ | 6000 m⁻¹ |
| M-ESC | Dead fuel moisture of extinction | 25% | 27% |
| V-MMa | Dead fuel moisture of extinction | 25% | 24% |
| F-EUC | Heat content, dead / live | 21000 / 21000 kJ/kg | 21000 / 20500 kJ/kg |
| M-PIN | Heat content, dead / live | 21000 / 21000 kJ/kg | 20500 / 21500 kJ/kg |
| M-EUCd | Heat content, dead / live | 21000 / 21000 kJ/kg | 21000 / 20500 kJ/kg |
| F-PIN | Heat content, live | 20500 kJ/kg | 21500 kJ/kg (no effect: F-PIN has no live fuel) |

Copies of the FlamMap file converted to US units also circulate. Those checked for this document
reproduce the variant above, with two small conversion effects:
- loads rounded to 0.01 ton/acre;
- heat contents about 0.1% lower, from a conversion factor of about 2.328 kJ/kg per Btu/lb instead
  of 2.326.

The metric FlamMap/FARSITE file of the same record is not used, for three reasons:
- it marks M-F as static;
- its dead fuel moisture of extinction differs by 1 to 2 points for several models;
- its surface-area-to-volume column could not be reconciled with the reference document under any
  unit convention known to us.

**Wind adjustment factors in the 2025 edition.** Fernandes and Loureiro (2025, p. 4) add, for each
model, a factor that multiplies the 10 m open wind to give the midflame wind. It therefore includes
the 10 m to 20 ft step of section 5.1.

| Factor | Models |
|---|---|
| 0.15 | F-RAC |
| 0.20 | M-ESC, M-PIN, M-EUC, M-H, M-F |
| 0.20, or 0.30 from November to April | F-FOL, M-CAD |
| 0.25 | F-PIN |
| 0.30 | F-EUC, M-EUCd |
| 0.30, or 0.35 in sparse forest or without trees | V-MAb, V-MMb, V-MH, V-Hb, V-Ha |
| 0.40, or 0.45 in sparse forest or without trees | V-MAa, V-MMa |

The document does not state how these factors were derived. In earlier work the same author
computed wind adjustment factors for Portuguese forest types with the equations of Finney (1998), the
method of section 5.2, from typical stand height, crown ratio and crown cover (Fernandes 2009). The two sets of factors do not match one to one,
so whether the 2025 factors come from that method is not known. **Argus mode** uses them for the
Portuguese models (section 5.2); **Reference mode** does not.

The guide does not define "sparse forest". Argus decides from the land cover class from which a cell's
V- model is assigned. Shrubland, grassland and agricultural classes count as "without trees" and use
the second value, and so do conifers burnt too recently to have trees again (section 2.7.1). Other forest cells use the first value; the guide lists open or young stands among the
places where V- models apply (Fernandes and Loureiro 2025, pp. 2–3). The November to April value of
F-FOL and M-CAD is chosen from the date of the simulated hour.

**Also in the 2025 edition**, not used by the spread model:
- ranges of fine fuel load per model observed in the inventory plots;
- a key for choosing the fuel model in the field;
- the most similar models of Anderson (1982) and Scott and Burgan (2005);
- a correspondence between the COS2018 land cover map and the fuel models (Sá et al. 2023).

### 2.5 Custom fuel models

A region pack may add fuel models or replace standard ones by code. A model is accepted only if
every field listed in 2.1 is present and within plausible ranges wide enough for the standard and
Portuguese sets; a file with any invalid model is refused as a whole. The file format is described in
docs/FORMATS.md.

### 2.6 Rate of spread adjustment factors

FARSITE and FlamMap allow a multiplier on rate of spread per fuel model, fitted to observed fires.
Argus supports the same mechanism, applied after the Rothermel calculation and shown in the results.
No factors are applied unless they come from a documented calibration on observed fires.

### 2.7 Fuel models from land cover: Portugal

**Status: used by the page** in mainland Portugal (table: `regions/portugal/crosswalk-cos2025.json`): it is the first step of the national fuel map
(section 2.7.1), and gives the fuel alone where that map cannot be read.

Each cell of the grid takes its fuel model from its class in the national land cover map, COS2025 (Direção-Geral
do Território). The starting points are the correspondence of Sá et al. (2023, Table 2), made for COS2018, and the
descriptions of the models in Fernandes et al. (2009). Argus adapts it to the 102 classes of COS2025 as follows.
The same table serves both modes, since fuel is part of the landscape.

| COS2025 classes | Land cover | Fuel model |
|---|---|---|
| 5.1.1.1, 5.1.1.2 | Cork oak and holm oak forest | M-ESC |
| 5.1.1.3, 5.1.1.4, 5.1.1.8 | Other oaks, chestnut, other broadleaved forest | M-CAD |
| 5.1.1.5 | Carob forest | F-FOL |
| 5.1.1.6 | Eucalypt forest | M-EUC |
| 5.1.1.7 | Acacia forest | V-MAa |
| 5.1.2.1–5.1.2.3 | Maritime pine, stone pine and other conifer forest | M-PIN |
| 6.1.1.1 | Shrubland | V-MAa |
| 7.1.3.1 | Sparse vegetation | V-MH |
| 4.1.1.1–4.2.2.2 | Agroforestry and silvopastoral land | V-Hb |
| 2.1.1.1, 2.3.1.1–2.3.1.3 | Temporary crops, alone or with vines, orchards or olives | V-Hb |
| 2.2.1.1–2.2.3.3 | Vineyards, orchards, olive groves | V-Hb |
| 3.1.1.1 | Improved pasture | V-Hb |
| 3.1.2.1 | Natural (spontaneous) pasture | V-Ha |
| 2.1.1.2, 2.4.1.1 | Rice; protected crops and nurseries | does not burn |
| 1.x | Built-up land, industry, infrastructure, quarries, gardens | does not burn |
| 7.1.1.1–7.1.2.1 | Beaches, dunes, sand and bare rock | does not burn |
| 8.x, 9.x | Wetlands and water | does not burn |

**Why, where the choice is not obvious**

- **Cork and holm oak forest: M-ESC**, the model described for these stands. It is an approximation: Sá et al.
  found it in only 27 % of the cork oak areas they surveyed, and dense stands may behave as litter (F-FOL).
- **Other oaks: M-CAD**, the model described for oak, chestnut, birch and beech stands. Open or young stands
  with tall shrubs would be better described by V-MAa, which the land cover class alone cannot tell apart.
- **Carob: F-FOL**, litter of evergreen or deciduous hardwoods. **Acacia: V-MAa**, whose description includes
  young acacia stands; very compact acacia litter would be F-RAC.
- **Shrubland: V-MAa** (tall, Atlantic), as in Sá et al. They further separate Mediterranean shrubs (V-MMa,
  V-MMb) with a bioclimatic and soil map; that is done in step 10 of the national fuel map (section 2.7.1).
- **Grass under agroforestry, crops, vines, orchards and olives: V-Hb** (low grass), for summer conditions:
  cereals cut to stubble, groves mown or tilled, woodland grazed. Sá et al. use taller grass (V-Ha) for crops
  and low shrubs (V-MH) for vines, orchards and olives, which suits unharvested or abandoned land. COS maps open
  montado as its own agroforestry classes, so it is not mixed with closed oak forest.
- **Pasture: V-Hb if improved** (grazed or cut, short) **and V-Ha if natural** (tall, cured grass in summer).
  Sá et al. assign the two the other way round. V-Ha is not yet confirmed against BehavePlus (section 12.3).

**How the map is read** when the national fuel map cannot be used. The browser cannot download the class data, so Argus asks the map service of the
Direção-Geral do Território for a picture of the simulated area and reads the class of each pixel from its legend
colour. Pixels are at most 30 m on every grid the page uses. Each cell takes the most common class among its
pixels. Narrow gaps between areas are filled from the nearest class, only where there are classes on two opposite sides within two
cells; the rest of the ground without a class (sea, other countries) does not burn. A picture with more than 1 %
of unknown colours is refused. These thresholds are choices of Argus, not published values. Features narrower than
a cell, such as roads and streams, can be lost.

**Season.** The table describes cured summer conditions. Applied to spring, or to a standing cereal crop, it
misstates the grass fuels.

**Irrigated farmland** does not burn. COS does not separate it from rainfed temporary crops (class 2.1.1.1), so a
second map is used, as Sá et al. do with CORINE Land Cover: a 2.1.1.1 cell whose centre lies on CORINE class 212
(permanently irrigated land) is unburnable. The 2012 edition is read (DGT map service); its minimum mapped area is
25 ha, so small and newer irrigated fields still take V-Hb. If that map cannot be read, the run goes on without it
and says so.

**Tree cover** for the second wind factor of the V- models (section 2.4) follows the class definitions of COS2025
(Direção-Geral do Território, 2026). Forest classes (5.x: trees of at least 5 m covering at least 10 %, or able to)
use the first value, except where the national fuel map marks burnt conifers as without trees. All other burnable classes use the value for sparse forest or no trees, many of which do hold
trees: agroforestry and silvopastoral land (4.x, trees covering at least 10 %), orchards and olive groves, alone or
over crops (2.2.2.x, 2.2.3.x, 2.3.1.2, 2.3.1.3), and pasture, shrubland and sparse vegetation (scattered trees under
10 %). Temporary crops and vineyards (2.1.1.1, 2.2.1.1, 2.3.1.1) are taken as treeless.

**Not covered by this table** (section 2.7.1 covers part of it): fuel changes after fire, forest left without trees by cutting or fire (COS keeps it as forest),
open stands within forest classes, and land outside mainland
Portugal. Fuel models that follow stand structure measured by airborne lidar or satellite, instead of a fixed
value per class, are future work.

#### 2.7.1 National fuel map (experimental)

**Status: used by the page, in both modes.** The map is made by `tools/fuel-map/build.py` and cut into squares by `tools/fuel-map/tiles.py`. If it cannot be
read, the run takes the fuel from the table above and says so. The page uses one map, that of 1 January 2027 with the fires of 1975 to 2025, whatever the date of the run.

> **In plain words.** The table above gives every pine forest the same fuel. Real land changes: it burns, grows back,
> opens and closes. This map starts from the land cover and then corrects it step by step: open stands, burnt land and
> its age, kind of shrubs, and what grows under the oaks. Each cell keeps the number of the step that decided it.

**Objective.** To give each cell of mainland Portugal a fuel model for a chosen date.

**Data.** COS2025, the yearly 10 m land cover map COSc 2025, and surface and ground heights at 2 m from airborne laser of 2024
(Direção-Geral do Território); burnt areas of 1975 to 2025 (ICNF); tree cover of 2024 at 10 m (Copernicus); irrigated land
(CORINE 2018) and the map of Atlantic and Mediterranean shrubs published with Sá et al. (2023).

**Method.** The rules of steps 1 to 10 are those of Sá et al. (2023), called FUMOD, written again and adapted. Their software was not used.
Step 11 is an addition of Argus.

```mermaid
flowchart TB
    A[1 Land cover to fuel model] --> B[2 Irrigated crops do not burn]
    B --> C[3 Open pine and oak stands<br/>tree cover under 40 % or 10 %]
    C --> K{11 Shrubs under<br/>cork and holm oak?}
    K -->|height maps, where they exist| K1[Shrubs on more than 1/3<br/>of the ground between trees]
    K -->|elsewhere, yearly land cover| K2[Shrubs on 10 % or more<br/>of the cell]
    K1 --> D
    K2 --> D
    K -->|no sign of shrubs| K3[Pasture under oaks: low grass<br/>Oak forest: step 3 stays]
    K3 --> D
    D[4 Burnt land, by years since fire] --> E[5 Burnt shrubland]
    E --> F[6 Burnt eucalypt]
    F --> G[7 Burnt maritime pine]
    G --> H[10 Atlantic or Mediterranean shrubs]
    H --> Z[Fuel model of the cell<br/>and the step that decided it]
    classDef argus fill:#f6d98b,stroke:#8a5a00,color:#1a1a1a
    classDef sa fill:#d5e3ee,stroke:#33566f,color:#1a1a1a
    class K,K1,K2,K3 argus
    class A,B,C,D,E,F,G,H,Z sa
```

*Blue: steps of Sá et al. (2023). Yellow: added by Argus.*

| Step | Rule |
|---|---|
| 3 | Maritime and stone pine under 40 % tree cover: low shrubs. Cork and holm oak forest under 10 %: V-Hb; 10 to 40 %: low shrubs |
| 11 | Shrubs found under cork or holm oak: low shrubs, or M-ESC from 40 % tree cover. None found: V-Hb in silvopastoral land (4.2.1.1, 4.2.1.2); step 3 stays in forest |
| 4 | Burnt less than 1 year ago: does not burn. 1 to 3 years: V-MH. 4 to 5 years: low shrubs. Crops, vines, orchards, olives and pasture: V-Hb from 1 to 5 years, then as in step 1 |
| 5 | Shrubland burnt 4 to 8 years ago: low shrubs. 9 to 10 years: tall shrubs |
| 6 | Eucalypt burnt 3 to 5 years ago: tall shrubs |
| 7 | Maritime pine burnt 6 or more years ago: tall shrubs, without trees up to 9 years (Argus). 10 to 20 years ago, with more than 12 years between fires on average: model 4 of Anderson (1982) |
| 10 | Low shrubs are V-MAb (Atlantic) or V-MMb (Mediterranean); tall shrubs V-MAa or V-MMa |

**Differences from Sá et al. (2023).** (a) The class table above, on COS2025 instead of COS2018. (b) Cells of 25 m instead of 100 m. (c) Tree cover
of 2024. (d) The age of a fire is counted in whole years from its start to the date of the map, not in calendar years; a fire known only by its year is given 1 August.
(e) Irrigated land is removed only from temporary crops. (f) Step 11. (g) Burnt crops and pasture are low grass again after one year, not shrubs: they are sown, grazed or cut. (h) Not done: the satellite correction inside step 5 and step 8, which needs
confidential data of the pulp companies. Step 9, land burnt earlier in the same year, is covered by (d) for the years with published burnt areas.

**Step 11.** Tree cover does not tell what grows under the trees. Where surface and ground heights exist, the ground
more than one 2 m square away from anything taller than 2 m was examined, and what stands more than 0.25 m above it was counted as shrubs. The limit of one third of that ground is the
one used by the national guide for undergrowth that counts (Fernandes and Loureiro 2021); the 0.25 m, the 100 m cell and the 10 % of the yearly map
are choices of Argus. Heights are kept as light copies of the originals (`tools/fuel-map/heights.py`: height above the ground at 2 m, rounded up to 5 cm as far as 2.5 m and to
25 cm above); in 102 601 cells the copies and the originals gave the same answer.

*Table: share of 100 m cells with shrubs under cork and holm oak in five squares of 12 km, from the height maps.*

| Square | Silvopastoral land: cells | With shrubs | Oak forest: cells | With shrubs |
|---|---|---|---|---|
| Alentejo | 398 | 13 % | 470 | 17 % |
| Barrancos | 2895 | 3 % | 392 | 42 % |
| Crato | 1780 | 5 % | 232 | 47 % |
| Estremoz | 779 | 12 % | 280 | 16 % |
| Algarve | none | | 393 | 86 % |

In silvopastoral land 5 % of 5852 cells had shrubs, so V-Hb is taken where nothing shows shrubs. The squares were chosen for their large area of oak land and are not a
random sample. In oak forest the share changes too much between squares for one usual case. The limit of 10 % on the yearly map found 30 % of
these cells and left 97 % of the others unchanged; 37 % of the cells it marked did have shrubs. In oak forest it found 52 % and left 73 % unchanged.

The heights of the whole Algarve were added later. There, 35 % of 8678 new cells of silvopastoral land and 69 % of 43 892 of oak forest had shrubs. The silvopastoral share is
seven times that of the squares in the Alentejo, so V-Hb where nothing is known is a poor guess in the Algarve, and other regions may differ too. The yearly map found 76 % of these silvopastoral cells
and 69 % of the forest ones.

**Results.** *Table: area by fuel model, % of mainland Portugal.*

| Fuel model | Rules of Sá et al. on COS2025, 2025 | Argus, 1 August 2025 | Argus, 1 January 2027 |
|---|---|---|---|
| F-FOL | 0.0 | under 0.1 | under 0.1 |
| M-CAD | 3.7 | 3.8 | 3.6 |
| M-ESC | 1.1 | 1.6 | 1.5 |
| M-EUC | 8.6 | 8.5 | 8.5 |
| M-PIN | 2.8 | 3.2 | 3.1 |
| V-Ha | 16.2 | 1.3 | 1.3 |
| V-Hb | 9.2 | 33.6 | 33.8 |
| V-MAa | 8.9 | 8.8 | 9.3 |
| V-MAb | 4.4 | 4.3 | 3.3 |
| V-MH | 10.9 | 1.5 | 3.9 |
| V-MMa | 4.5 | 4.3 | 4.4 |
| V-MMb | 2.9 | 2.8 | 2.7 |
| Anderson 4 | 0.7 | 0.7 | 0.5 |
| Does not burn | 26.2 | 25.8 | 24.2 |

The large difference in V-Ha, V-Hb and V-MH comes from the class table (crops, vines, orchards, olives and pasture).

**Use in a run.** Each cell of a run takes the most common fuel of evenly spaced points inside it, at most 30 m apart where the size of the area allows (one point in cells of
30 m or less), placed on the map by the transverse Mercator projection (UTM zone 29). In 60 grids over the country, 2 160 000 cells, class, fuel and step were the same as those
read from the original map with other software. Irrigated land comes from the map, so the CORINE service is not asked.

**Trees.** Outside burnt land, trees come from the land cover class: an open pine forest keeps the typical stand of section 2.8. Burnt conifers were compared with the tree cover map of 2024.

*Table: tree cover in summer 2024 by whole years since the last fire. Median, %, and in brackets the share of cells above 40 % cover.*

| Class | 0 to 2 years | 3 to 5 | 6 to 9 | 10 to 11 | 12 to 14 | 15 or more |
|---|---|---|---|---|---|---|
| Maritime pine | 1 to 5 (7 to 14 %) | 0 (6 %) | 0 (9 to 25 %) | 2 (32 %) | 20 (42 %) | 57 (65 %) |
| Stone pine | 4 to 12 (11 to 12 %) | 0 (16 %) | 0 to 14 (11 to 12 %) | 22 (38 %) | 0 (12 %) | 23 (31 %) |
| Other conifers | 0 to 1 (6 to 17 %) | 0 (21 %) | 0 (9 to 15 %) | 0 (19 %) | 0 (22 %) | 49 (55 %) |
| Eucalypt | 22 to 46 (21 to 55 %) | 15 (36 %) | 49 to 61 (56 to 73 %) | 61 (82 %) | 64 (81 %) | 52 (70 %) |

Conifers burnt up to 5 years ago (step 4) and maritime pine burnt up to 9 years ago (step 7) are therefore taken as having no trees: no crown fire, no shelter from the wind, and the wind factor without trees where the
fuel model has one. This is 2386 km², 23 % of the conifer forest of the map of 1 January 2027. The limit of 10 years is a choice of Argus. Some burnt stands keep live trees, and there the fire is overstated.
Stone pine and other conifers burnt 6 to 9 years ago keep the fuel and the trees of their class, because the rules above have no later fuel for them; eucalypt and other broadleaves keep their trees.

Without trees the wind is no longer slowed, and in Argus mode the dead fuel moisture is read as in shrubland (MK5) instead of forest (4.5). In dry air the simulated fire grows. In 13 places burnt before, over 6 hours,
with the summer weather of the day of the fire, moisture from that weather and a Drought Code of 500, the area was 1 to 2.4 times that with trees in Argus mode, and 1 to 4.4 times in Reference mode. In cold damp air it can stop:
at 10 °C and 82 % humidity MK5 gives 26 %, above the 25 % at which V-MH no longer burns, while the forest estimate for the same steady air is 21 % (the FFMC part of 4.7.12). These areas were computed before the damp air part was added to the forest estimate, which narrows the difference in damp air. They show the size of the effect, not that the result is more accurate.

**Model 4 of Anderson** is used only by this map. The national guide gives it no wind factor. Argus mode uses the factor for vegetation without trees over it (section 5.2), 0.547 for a depth of 6 ft, divided
by 1.15 because the factors of the guide apply to the 10 m wind: 0.475. For comparison, the tall shrubs of the guide have 0.45 without trees.

**Limitations.** The map was not checked in the field. What grows under the oaks was measured in about 8 % of the mainland (the Algarve, Ave, Tâmega e Sousa, Grande Lisboa and a few squares elsewhere); everywhere else it is
inferred, and a given cell can be wrong. The height maps show the ground between the trees, not under closed crowns; they miss shrubs lower than 0.25 m, can take tall grass for shrubs, and
were flown in 2024. The yearly map misses most shrubs under oaks. In the forest inventory plots of 2005–2006, cork and holm oak stands were mostly shrub models
(Fernandes and Loureiro 2021, section 10); the plots are older and are not separated into forest and silvopastoral land, so the two results cannot be compared directly.
Fires of 2026, trees felled since the land cover map, and storm damage are missing. Agroforestry and silvopastoral land still follows the rule for burnt land.

### 2.8 Typical stands from land cover: Portugal

**Status.** Reference mode uses the height and the cover to slow the wind under the trees (section 5.2). The crown base and the
density are used by the crown fire method of section 8.1, in both modes. Table: `regions/portugal/stands.json`.

> **In plain words.** Whether a surface fire climbs into the trees depends on how high the crowns start and how much
> fine fuel they hold. No map of these two values was found accurate enough for Portugal. Until one exists, each
> forest type is given one typical stand: the average of the plots measured by the forest inventories of Portugal
> and Spain. A real stand can be very different from it.

**Objective.** To give each forest class of COS2025 a stand height, a crown base height and a canopy bulk density, the
inputs of the crown fire method of section 8.1.

**Data.** Nunes et al. (2022) report mean stands by tree species or group, from plots of the Portuguese (2005–2006) and
Spanish (1997–2007) national forest inventories, and the coefficients of the crown equations below. The means are
of both countries together.

**Method.** With $N$ the number of trees per hectare, $H$ the mean tree height (m) and $d$ the trunk diameter at breast
height (cm), the distance between trees $D$ (m), crown length $L_c$ (m), crown base height $H_b$ (m), crown diameter
$D_c$ (m) and leaf mass of a tree $m_l$ (kg) are (Nunes et al. 2022, equations 10, 12 and 14 to 16):

$$D = \frac{100}{\sqrt{N}} \qquad L_c = \frac{H}{1 + a_0 e^{-a_1 D}} \qquad H_b = H - L_c$$

$$D_c = b_0 \, d^{\,b_1} D^{\,b_2} \qquad m_l = c_0 \, d^{\,c_1}$$

The bulk density of one crown, taken as a cylinder, is $\rho_c = 4 m_l / (\pi D_c^2 L_c)$ (kg/m³). The bulk density of the
canopy layer is $\rho_c$ times the fraction of the ground covered by crowns, so the mean cover is taken as the ratio of the two means. Only leaves or needles are counted. Argus
calculates $H_b$ from the mean stand; both densities are the published means.

**Results.** The table gives the typical stands. "Recalculated" is $\rho_c$ from the equations at the mean stand, a check
that the equations and coefficients were read correctly.

| COS2025 class | Forest | Plots (Portugal / Spain) | $H$ (m) | $d$ (cm) | $N$ (per ha) | $H_b$ (m) | $\rho_c$ published | $\rho_c$ recalculated | Canopy layer density (kg/m³) |
|---|---|---|---|---|---|---|---|---|---|
| 5.1.1.1 | Cork oak | 1051 / 2927 | 6.5 | 24.6 | 244 | 2.0 | 0.039 | 0.039 | 0.011 |
| 5.1.1.2 | Holm oak | 828 / 10768 | 6.3 | 25.9 | 356 | 1.6 | 0.082 | 0.105 | 0.027 |
| 5.1.1.3 | Other oaks | 58 / 3431 | 8.9 | 20.4 | 584 | 2.3 | 0.059 | 0.061 | 0.029 |
| 5.1.1.4 | Chestnut | 36 / 758 | 11.0 | 28.4 | 689 | 2.7 | 0.035 | 0.035 | 0.019 |
| 5.1.1.6 | Eucalypt | 1059 / 2816 | 14.3 | 13.3 | 881 | 5.3 | 0.217 | 0.201 | 0.073 |
| 5.1.1.8 | Other broadleaved | 67 / 2499 | 15.1 | 27.2 | 584 | 2.9 | 0.022 | 0.021 | 0.017 |
| 5.1.2.1 | Maritime pine | 1423 / 7369 | 11.1 | 19.2 | 739 | 3.6 | 0.191 | 0.192 | 0.073 |
| 5.1.2.2 | Stone pine | 165 / 2152 | 8.3 | 22.2 | 406 | 3.0 | 0.195 | 0.196 | 0.070 |
| 5.1.2.3 | Other conifers | 22 / 6312 | 10.2 | 19.4 | 744 | 2.3 | 0.048 | 0.045 | 0.023 |

The recalculated density is within 8% of the published mean in every group but holm oak, where it is 28% higher. The mean of a
curved equation is not the equation of the means, so exact agreement is not expected.

As a second check, maritime pine stands measured in Galicia and Asturias had a mean crown base of 3.9 or 5.4 m,
depending on its definition (Gómez-Vázquez et al. 2012), against 3.6 m here. Their mean canopy bulk density, 0.139 or
0.176 kg/m³, is about twice the value here; it includes fine twigs, and those stands were chosen for study, while the
inventories also hold open stands.

**Carob and acacia.** The source has no stand for these two classes.

- **Acacia.** Fernandes (2009, Table III) gives the means of his closed and low forest types, the group of his acacia type: height 6.0 m, crown base 2.9 m and
  crown cover 60% (standard deviation 18). For the leaf mass, a five-year-old plantation of *Acacia dealbata* in Chile, with 5848 trees per hectare and a mean height of 8.4 m, held
  8.4 t/ha (Albaugh et al. 2017, Table 3). With the same ratio of crown length to height as in Fernandes, 0.52, this mass is spread over 4.3 m, a density of
  0.194 kg/m³. It is an estimate for dense stands. Trees measured near Seia were taller, 18.2 m on average (Nunes, L.J.R. et al. 2022).
- **Carob.** The values of holm oak are used: 6.3 m, crown base 1.6 m, cover 33% and 0.027 kg/m³. In a carob plantation in southern Spain the mean height was
  4.3 m and a tree held 5.35 kg of leaves (Palacios-Rodríguez et al. 2022). At its planting density of 330 trees per hectare this is 0.18 kg/m² of leaves, against 0.13 in the holm oak stand. No crown size was reported.

**Stands from a measured height and cover (experimental).** No simulation uses this part yet. Where the height $h$ (m) and the crown cover
$C$ (%) of a place are measured, the forest class gives the species and its coefficients, and

$$H_b = h \left(1 - \frac{1}{1 + a_0 e^{-a_1 D}}\right) \qquad \rho = \bar{\rho} \, \frac{C}{\bar{C}}$$

where $\bar{\rho}$ and $\bar{C}$ are the canopy layer density and the cover of the typical stand. The ratio $\bar{\rho}/\bar{C}$ is the density of a
single crown, which is assumed not to change with cover. $D$ keeps the value of the typical stand, since the number of trees is not
measured. Maritime pine has its own equation, given below. For carob and acacia $H_b$ keeps its share of the height. At the height and cover of the typical stand both equations return
the values of the table above, except the crown base of maritime pine (4.1 m against 3.6 m). Code: `site/js/canopy.js`.

For maritime pine the crown base is that of Gómez-Vázquez et al. (2012, Table 5), $H_b = 0.2037\,h^{1.243}$
($R^2$ 0.890), fitted to the means of stands with mean heights of 4.7 to 18.9 m in north-western Spain. Its crown base is the lowest height at which needles and fine twigs, dead
twigs included, reach 0.037 kg/m³.

| Pine height (m) | $H_b$, Nunes et al. (m) | $H_b$, Gómez-Vázquez et al. (m) |
|---|---|---|
| 5 | 1.6 | 1.5 |
| 10 | 3.3 | 3.6 |
| 15 | 4.9 | 5.9 |
| 18.9 | 6.2 | 7.9 |

The two agree within 0.3 m up to 10 m. In taller stands Nunes et al. give lower crowns, which catch fire more easily.
The equation of Gómez-Vázquez et al. describes whole stands, as Argus does; that of Nunes et al. describes single trees, so the two $R^2$ are not
comparable. Its use in the drier interior of Portugal was not tested.

For eucalypt the crown base was compared with the mean heights and crown bases measured in seven sets of trials and plots of *Eucalyptus
globulus* in Portugal (Soares and Tomé 2001, Table I).

| Mean age (years) | Mean height (m) | $H_b$ measured (m) | $H_b$ calculated (m) |
|---|---|---|---|
| 2.8 | 7.8 | 2.6 | 2.9 |
| 4.6 | 9.4 | 3.9 | 3.5 |
| 3.1 | 11.0 | 3.4 | 4.0 |
| 5.3 | 13.3 | 3.9 | 4.9 |
| 6.1 | 16.8 | 10.5 | 6.2 |
| 7.3 | 17.6 | 6.6 | 6.5 |
| 17.9 | 23.6 | 17.7 | 8.7 |

Up to 13 m the difference is at most 1 m. In taller trees the crown can start much higher than calculated: in the oldest trial at twice the
height. The equation of the same authors for the crown ratio ($R^2$ 0.77) is not used, since it needs the age of the stand, the trunk
diameter and the number of trees, which are not mapped.

**Structure of the stands in seven sample areas.** Tree height and cover were measured from the 2 m surface and terrain models of the national LiDAR survey
(DGT, flown in April to July 2024), in cells of 25 m: cover is the share of the cell with a surface more than 2 m above the ground, height the 95th percentile. One
area of about 140 km² was taken in each NUTS II region, 1006 km² in all. The class of COS2025 gives the species, and cells at the edge of a COS polygon were left out.
Stands are open under 50% cover and low under 8 m; under 10% cover or 2 m a cell counts as without trees. These limits were chosen for this work; with them, the mean cover
and height of the four types of maritime pine are 24% and 5.0 m, 36% and 11.6 m, 70% and 6.3 m, 85% and 15.5 m, against 22% and 5.8 m, 44% and
10.4 m, 60% and 6.0 m, 84% and 9.8 m in the forest types of Fernandes (2009, Table III, all species).

| Species | Area | Measured (ha) | No trees (%) | Open, low (%) | Open, tall (%) | Closed, low (%) | Closed, tall (%) |
|---|---|---|---|---|---|---|---|
| Maritime pine | Norte | 745 | 2 | 7 | 7 | 8 | 77 |
| Maritime pine | Centro (Lousã) | 3,082 | 10 | 9 | 10 | 5 | 65 |
| Maritime pine | Oeste e Vale do Tejo | 646 | 18 | 41 | 19 | 4 | 17 |
| Maritime pine | Grande Lisboa | 963 | 3 | 9 | 5 | 5 | 77 |
| Maritime pine | Península de Setúbal | 1,550 | 44 | 36 | 6 | 4 | 9 |
| Maritime pine | Alentejo | 1,512 | 35 | 51 | 5 | 6 | 3 |
| Maritime pine | Algarve | 424 | 26 | 25 | 6 | 14 | 30 |
| Eucalypt | Norte | 709 | 2 | 2 | 3 | 3 | 90 |
| Eucalypt | Centro (Lousã) | 1,181 | 7 | 8 | 4 | 8 | 72 |
| Eucalypt | Oeste e Vale do Tejo | 1,637 | 8 | 15 | 5 | 16 | 56 |
| Eucalypt | Grande Lisboa | 347 | 13 | 9 | 3 | 7 | 69 |
| Eucalypt | Península de Setúbal | 109 | 42 | 38 | 1 | 14 | 5 |
| Eucalypt | Alentejo | 1,183 | 24 | 58 | 2 | 13 | 3 |
| Eucalypt | Algarve | 943 | 13 | 24 | 2 | 25 | 35 |
| Cork oak | Oeste e Vale do Tejo | 983 | 9 | 46 | 15 | 8 | 21 |
| Cork oak | Península de Setúbal | 792 | 6 | 43 | 3 | 33 | 15 |
| Cork oak | Alentejo | 1,926 | 15 | 52 | 3 | 22 | 8 |
| Cork oak | Algarve | 1,602 | 19 | 39 | 2 | 29 | 11 |

Closed, tall stands dominate in the north, in the centre and around Lisbon, open and low ones in the Alentejo, and a large part of the land mapped as pine has no trees in
the Península de Setúbal (44%) and the Alentejo (35%). Each row describes one sample area, not its whole region.

**Check of the wind reduction.** Fernandes (2009, Tables I and III) calculated the wind factors of Portuguese forest types by the method of FARSITE. The table compares them with the
factors that the stands above give.

| Forest | Fernandes (2009): closed and tall; closed and low; open and tall; open and low | Typical stand |
|---|---|---|
| Maritime pine | 0.12; 0.16; 0.17; 0.44 | 0.15 |
| Eucalypt | 0.10; 0.13; 0.14; 0.23 | 0.15 |
| Cork oak | 0.12; 0.15; 0.16; 0.36 | 0.19 |
| Acacia | –; 0.17; –; – | 0.13 |

The typical stands fall inside the range of each type. The range itself shows what one stand per class hides: the wind in an open and low pine stand is 3.7 times that in a closed and tall one.

**Limitations**

- One stand stands for all stands of its class: young, dense, thinned and old stands are not told apart.
- Means over open and dense plots hide the dense stands, where fire in the crowns is most likely.
- The densities are averages over the crown depth; the densest layer can hold almost twice as much (Nunes et al. 2022).
- $H_b$ is the height at which the crown of a tree starts. Shrubs, ladder fuels and dead branches below it are not included.
- Stands of the same height and tree density can have very different crown lengths: the crown length equation fits weakly for
  maritime pine ($R^2$ 0.377) and eucalypt (0.258).
- The source names no group for carob (5.1.1.5) and acacia (5.1.1.7); their stands are estimates.
- Agroforestry and silvopastoral land (4.x) has no stand either, since its trees are scattered.
- The European maps of canopy fuel (Kutchartt et al. 2025) were examined and not used: their crown base equations cover
  neither maritime pine nor eucalypt, and their error in crown base height was 3.9 m over 804 plots, 411 of them in Portugal.

---

## 3. Surface fire spread: Rothermel (1972) with Albini (1976a)

> **In plain words.** Rothermel's model treats a spreading fire as a heat budget. On one side is the
> heat the burning front sends forward into the fuel ahead (top of the fraction below). On the other
> is the heat needed to dry that fuel and raise it to ignition (bottom of the fraction). Wet fuel, or
> a dense, heavy fuel bed, needs more heat, so the fire spreads more slowly. Wind and slope tilt the
> flames towards the unburnt fuel and deliver more of the heat forward, so they multiply the
> no-wind, flat-ground rate. Sections 3.2 to 3.8 compute each piece of that fraction from the fuel
> model and the moisture; section 3.9 puts them together. The numbers in the equations (0.174,
> 495, 3.348 and so on) come from laboratory and field experiments and are used exactly as published.

### 3.1 Model structure

Rothermel (1972) treats steady surface spread as the ratio of the heat received by unburnt fuel ahead
of the front to the heat needed to bring that fuel to ignition:

$$
R \;=\; \frac{I_R\,\xi\,(1 + \phi_w + \phi_s)}{\rho_b\,\varepsilon\,Q_{ig}} .
$$

The model is semi-empirical. Its coefficients come from wind tunnel and field experiments in uniform
fuel beds. It is the basis of BehavePlus, FARSITE and FlamMap, and its behaviour, assumptions and
limits are documented in detail by Andrews (2018).

Albini (1976a, pp. 14–17) made six changes to the 1972 model, adopted by all current systems:
mineral content applied as $w_0(1 - S_T)$; the mineral damping coefficient capped at 1; a new
exponent $A$ in the reaction velocity; size-subclass weighting of net load; a new dead-to-live ratio,
fine dead fuel moisture and live moisture of extinction; and no category weighting on reaction
intensity. The equations below are the final forms as tabulated by Andrews (2018, Tables 6a–6c),
checked against Albini (1976a) and against the equation summary of Rothermel (1972, pp. 26–27).

### 3.2 Weighting factors

Surface area of each size class and category, per unit area of fuel bed:

$$
A_{ij} = \frac{\sigma_{ij}\,(w_0)_{ij}}{(\rho_p)_{ij}}, \qquad
A_i = \sum_j A_{ij}, \qquad
A_T = \sum_i A_i,
$$

$$
f_{ij} = \frac{A_{ij}}{A_i}, \qquad f_i = \frac{A_i}{A_T}.
$$

For net load, fuel is divided into six subclasses by surface-area-to-volume ratio (ft⁻¹):
$\sigma \ge 1200$; $1200 > \sigma \ge 192$; $192 > \sigma \ge 96$; $96 > \sigma \ge 48$;
$48 > \sigma \ge 16$; $\sigma < 16$. Every class in a subclass gets the subclass's weight

$$
g_{ij} = \sum_{\substack{\text{classes in the}\\\text{subclass of } j}} f_{ij},
\qquad g_{ij} = 0 \text{ for } \sigma_{ij} < 16 .
$$

Albini (1976a, p. 15) introduced this so that splitting a load between two nearly equal size classes
does not change the net load.

### 3.3 Moisture of extinction

Dead-to-live load ratio and "fine" dead fuel moisture (Albini 1976a, p. 16):

$$
W = \frac{\sum_j (w_0)_{1j}\, e^{-138/\sigma_{1j}}}{\sum_j (w_0)_{2j}\, e^{-500/\sigma_{2j}}},
\qquad
M_{f,\text{dead}} = \frac{\sum_j (M_f)_{1j}\,(w_0)_{1j}\, e^{-138/\sigma_{1j}}}
{\sum_j (w_0)_{1j}\, e^{-138/\sigma_{1j}}} .
$$

Live fuel moisture of extinction:

$$
(M_x)_2 = 2.9\,W\left(1 - \frac{M_{f,\text{dead}}}{(M_x)_1}\right) - 0.226,
\qquad (M_x)_2 \ge (M_x)_1 .
$$

Rothermel (1972, eq. 88) used 0.3 in place of $\left(M_x\right)_1$. Albini (1976a) replaced it because, with
fuel models whose dead extinction moisture is not 0.3, the original form could let live fuel burn
while the dead fuel could not.

### 3.4 Characteristic values by category

$$
(w_n)_{ij} = (w_0)_{ij}\,\bigl(1 - (S_T)_{ij}\bigr), \qquad (w_n)_i = \sum_j g_{ij}\,(w_n)_{ij},
$$

$$
h_i = \sum_j f_{ij}\, h_{ij}, \qquad (S_e)_i = \sum_j f_{ij}\,(S_e)_{ij}, \qquad
(M_f)_i = \sum_j f_{ij}\,(M_f)_{ij}, \qquad \sigma_i = \sum_j f_{ij}\,\sigma_{ij} .
$$

Mineral damping and moisture damping:

$$
(\eta_s)_i = \min\!\bigl(0.174\,(S_e)_i^{-0.19},\,1\bigr),
$$

$$
(\eta_M)_i = 1 - 2.59\,r_M + 5.11\,r_M^2 - 3.52\,r_M^3, \qquad
r_M = \min\!\left(\frac{(M_f)_i}{(M_x)_i},\,1\right).
$$

### 3.5 Fuel bed values

$$
\sigma = \sum_i f_i\,\sigma_i, \qquad
\rho_b = \frac{1}{\delta}\sum_i\sum_j (w_0)_{ij}, \qquad
\beta = \frac{1}{\delta}\sum_i\sum_j \frac{(w_0)_{ij}}{(\rho_p)_{ij}},
$$

$$
\beta_{op} = 3.348\,\sigma^{-0.8189} .
$$

### 3.6 Reaction intensity

$$
\Gamma'_{\max} = \sigma^{1.5}\,\bigl(495 + 0.0594\,\sigma^{1.5}\bigr)^{-1}, \qquad
A = 133\,\sigma^{-0.7913},
$$

$$
\Gamma' = \Gamma'_{\max}\left(\frac{\beta}{\beta_{op}}\right)^{A}
\exp\!\left[A\left(1 - \frac{\beta}{\beta_{op}}\right)\right],
$$

$$
I_R = \Gamma' \sum_i (w_n)_i\, h_i\, (\eta_M)_i\, (\eta_s)_i \quad [\text{Btu ft}^{-2}\,\text{min}^{-1}] .
$$

Albini (1976a, pp. 14–15) replaced Rothermel's exponent $A = 1/(4.774\,\sigma^{0.1} - 7.27)$, which is
singular near $\sigma = 67.6$ ft⁻¹ and negative below it. The category weighting of the 1972 version
is not used (Albini 1976a, p. 17). The exponent $A$ is not the surface area $A_{ij}$ of section 3.2.

### 3.7 Propagating flux and heat sink

$$
\xi = \bigl(192 + 0.2595\,\sigma\bigr)^{-1}
\exp\!\left[\bigl(0.792 + 0.681\,\sigma^{0.5}\bigr)(\beta + 0.1)\right],
$$

$$
(Q_{ig})_{ij} = 250 + 1116\,(M_f)_{ij} \quad [\text{Btu/lb}],
$$

$$
\rho_b\,\varepsilon\,Q_{ig} = \rho_b \sum_i f_i \sum_j f_{ij}\, e^{-138/\sigma_{ij}}\,(Q_{ig})_{ij} .
$$

### 3.8 Wind and slope factors

$$
\phi_s = 5.275\,\beta^{-0.3}\,(\tan\varphi)^2,
$$

$$
\phi_w = C\,U^{B}\left(\frac{\beta}{\beta_{op}}\right)^{-E}, \quad
C = 7.47\,e^{-0.133\,\sigma^{0.55}}, \quad
B = 0.02526\,\sigma^{0.54}, \quad
E = 0.715\,e^{-3.59\times10^{-4}\,\sigma},
$$

where $\tan\varphi$ is the slope as rise over horizontal distance and $U$ is the midflame wind speed
in ft/min (section 5).

### 3.9 Rate of spread

$$
R_0 = \frac{I_R\,\xi}{\rho_b\,\varepsilon\,Q_{ig}}, \qquad R = R_0\,(1 + \phi_w + \phi_s)
\quad [\text{ft/min}],
$$

for wind blowing straight upslope. Other wind–slope directions are handled in section 6.

---

## 4. Fuel moisture

> **In plain words.** Water in the fuel has to be boiled off before the fuel can burn, so wetter fuel
> slows the fire. Above a threshold (the moisture of extinction) the model says the fuel will not
> carry fire at all. Dead fuel gains and loses water with the air within hours (fine needles) or
> weeks (logs); live plants control their own water and change with the season. If you know the
> values, enter them. If you do not, Argus estimates dead fine fuel moisture from the weather, hour by hour.
> Under trees it uses the same published tables fire behaviour analysts use with BehavePlus and, in damp air, the Fine Fuel
> Moisture Code; in shrubs and grass, the MK5 formula. It always labels the result as an estimate.

After wind, fuel moisture is the input with the largest effect on Rothermel results, and often the
least known. Argus accepts measured or chosen values and, when the user has none, estimates them by
published methods. Estimated values are always shown as estimates, with their method, and can be
overwritten.

### 4.1 Entered values

As in BehavePlus, the user may enter moisture for 1-h, 10-h and 100-h dead fuel and for live
herbaceous and live woody fuel, or pick a standard moisture scenario (Scott and Burgan 2005,
Tables 3 and 4). Values in percent:

| Dead scenario | 1-h | 10-h | 100-h |
|---|---|---|---|
| D1 very low | 3 | 4 | 5 |
| D2 low | 6 | 7 | 8 |
| D3 moderate | 9 | 10 | 11 |
| D4 high | 12 | 13 | 14 |

| Live scenario | Herbaceous | Woody |
|---|---|---|
| L1 fully cured | 30 | 60 |
| L2 two-thirds cured | 60 | 90 |
| L3 one-third cured | 90 | 120 |
| L4 fully green | 120 | 150 |

On the web page the dead values may be entered from 1 to 60%, or filled in from D1 to D4; they hold for every cell and the whole run, in both modes. The page starts with the
estimate from the weather (4.5).

Live herbaceous moisture may instead be set from the observed degree of curing (Scott and Burgan
2005, Table 2), for example 75% for a half-cured fuel bed.

### 4.2 Estimated dead fine fuel moisture: Rothermel (1983) tables

When 1-h moisture is not entered, Reference mode estimates it with the tables of Rothermel (1983, Exhibit II-2,
Tables A–F, pp. 17–19). Argus mode uses them in forest only, as one part of its estimate (section 4.5). These tables are the fine dead fuel moisture tool of BehavePlus (Heinsch and
Andrews 2010).

**Daytime (08:00–19:59).** A reference moisture is read from Table A by dry-bulb temperature (°F,
six classes) and relative humidity (5% classes). A correction is then added from Table B
(May–July), C (February–April, August–October) or D (November–January), chosen by:

- exposure: *exposed* (less than 50% shading of surface fuels) or *shaded* (50% or more), where
  shading may come from cloud cover or canopy cover;
- aspect: N, E, S or W;
- slope: 0–30% or 31% and over (exposed sites only);
- time of day, in two-hour blocks;
- elevation of the site relative to the weather source: 1000–2000 ft below (B), within ±1000 ft (L)
  or 1000–2000 ft above (A).

**Night (20:00–07:59).** A reference moisture is read from Table E. When there is no strong
inversion, no correction is applied (Rothermel 1983, p. 14). Under a strong inversion, the
correction is the Table F value for the site (its aspect and elevation class) minus the Table F value
for the weather source (its aspect, level ground), as in Exhibit II-2, lines q–w. Table F therefore
also corrects for a difference of aspect between the two places.

The worked example of p. 20 (a south slope 700 ft higher than a weather site on a north aspect: 9%)
is such an aspect correction. The example does not mention an inversion, although the printed
procedure restricts Table F to strong inversions. Argus applies Table F only when an inversion is
stated. The aspect of the weather source is not known for a forecast grid point; unless it is
supplied, Argus takes it to be the aspect of the cell, so no aspect correction is made. This
correction is applied in Argus mode only.

**Inputs in Argus.** Temperature and relative humidity come from the hourly forecast. Cloud cover
from the forecast and forest in the land cover map decide exposure in Reference mode; Argus mode always reads the tables as shaded (section 4.7). Aspect and slope come from
the terrain model; aspect is assigned to the nearest of the four directions in the tables. The
elevation difference is between the cell and the weather source. How each mode reads the tables in a run is given in 4.5.

**Reading the tables.** Each input is placed in the class printed in the table (temperature class,
5% humidity class, two-hour block, month group), and the printed value is used without
interpolation, as the tables are designed to be read. The estimate therefore changes in steps: at
the class boundaries, and between Table E and Tables A–D at 08:00 and 20:00. These steps belong to
the published method and are not smoothed, except for the evening rule of Argus mode (section 4.5). If an input falls outside the printed classes, no
estimate is made and moisture must be entered.

**Elevation of the weather source.** Open-Meteo adjusts its forecast to the elevation of the
requested point, taken from a 90 m elevation model, and returns that elevation with the forecast
(Open-Meteo, Weather Forecast API documentation). That returned elevation is used as the elevation
of the weather source. Using the model grid-cell height instead would correct for the same height
difference twice.

**Limits of applicability.** The tables are not applicable more than 2000 ft above or below the
weather source (Rothermel 1983, p. 14); Argus marks such cells. The month classes describe the
Northern Hemisphere sun; south of the equator the estimate is disabled and moisture must be entered.
Nighttime inversion corrections are applied only when an inversion is stated; the web page has no control for it, so its runs never apply them.

### 4.3 Estimated 10-h and 100-h moisture

Rothermel (1983, p. 14) gives, as a first approximation, the 1-h moisture plus 1 percentage point
for 10-h fuel and plus 2 points for 100-h fuel. Argus uses this when larger-fuel moisture is not
entered, and labels it as an approximation.

### 4.4 Live fuel moisture

> **In plain words.** Living shrubs hold water, and a dry summer takes it out of them. How dry the season has been is already
> measured by the Drought Code of the Fire Weather Index. This section turns that number into the moisture of live shrubs. It is
> closer to real samples than a fixed value, but it is a rough estimate, and one shrub can be far from it.

**Objective.** Live moisture can be entered (30 to 300%) or chosen from the scenarios in 4.1, in both modes. In Argus mode the
default for live woody fuel is an estimate from the season's weather. Live herbaceous moisture has no tested method here: it stays
at scenario L2 (60%). Reference mode uses L2 for both when no value is chosen.

**Method.** The Drought Code $DC$ of FWI2025 (4.6) is taken at the starting point and first hour of the run, from the weather model that drives the run,
counted as in 4.6. Live woody moisture, in percent, is

$$M_{\text{woody}} = 56.4 + 78.9\,\exp(-DC/400)$$

The scale of 400 is that of the Drought Code itself, so the estimate is linear in the water content of the deep layer that the code
describes. The value is the same in every cell and constant during the run. If the Drought Code cannot be obtained, L2 (90%) is used and the
page says so.

**Data.** Samples of live shrubs at 24 places in southern France and Corsica (14), Spain (8), Sardinia (1) and Portugal (Lousã), 1 June to 15 October of
the odd years from 2001 to 2019: 2989 samples, from Globe-LFMC 2.0 (Yebra et al. 2024) and, for Lousã, Viegas et al. (2025). Species
include *Cistus*, *Erica*, *Calluna*, *Pterospartum*, *Quercus coccifera* and *Salvia rosmarinus*. The weather is a reanalysis
(Open-Meteo Historical Weather API). Each place has the same weight in the fit and in the errors. For *new places*, each place is estimated with a line
fitted to the other 23; for *new years*, each year with a line fitted to the other nine.

**Table 4.4-1.** Mean absolute error (MAE) in points of moisture.

| Estimate | Fitted data | New years | New places |
|---|---|---|---|
| Fixed 90% (L2) | 19.4 | 19.4 | 19.4 |
| Drought Code | 13.4 | 13.4 | 13.6 |

**Table 4.4-2.** The estimate in new places, by Drought Code. Moisture in percent.

| Drought Code | Samples | Measured mean | Estimated mean | MAE |
|---|---|---|---|---|
| under 200 | 73 | 102 | 112 | 18.6 |
| 200 to 400 | 578 | 92 | 92 | 15.3 |
| 400 to 600 | 1088 | 81 | 79 | 13.8 |
| 600 to 800 | 833 | 71 | 71 | 12.5 |
| 800 and over | 417 | 61 | 64 | 11.8 |

In new places 5% of the samples were more than 25 points below the estimate and 5% more than 30 points above it; this range is shown with each result. With the line
fitted without Lousã, the MAE there on 520 dates (2018 to 2024, mean of *Pterospartum* and *Calluna*) is 9.7, against 16.7 for the fixed value.
The line was fitted with codes counted from 1 January of the same year; starting on 1 March instead changes the estimate by less than 2 points in 90% of the samples. The page counts from one year earlier (4.6), which
changes the code little at Lousã in summer but raises it in the driest places, by 61 in the median in the Algarve from July to September: about 4 points less moisture at a code of 400, 2 to 3 at 600.

**Limitations.** Only one of the 24 places is in Portugal. The mean error of a place goes from −23 to +15 points, so differences between species and soils are not described. The driest shrubs are missed: samples
under 60% are estimated 19 points too moist on average. The Drought Codes tested are mostly between 260 and 930, in summer; outside that range the page gives a
warning. In winter the line is too moist: at Lousã, on 498 dates from November to March (2000 to 2024), the median measured in each month was 81 to 86%, where the line gives 120 to 130%. No correction is applied, because the winter
value depends on the plant: in 13 places with samples from November to March, 12 of them in Catalonia, the medians go from 79 to 144%, with *Cistus* the moistest. Regrowth after a fire was not tested. The fit used a reanalysis and the page uses a forecast model, whose rain can differ (4.6). Slope, aspect and height are not considered.

### 4.5 Moisture over time

In **Reference mode** moisture is constant during a run. This is FlamMap's default: a fixed set of
moistures per fuel model, so that fire behaviour can be compared across the landscape under equal
conditions (Finney 2006, p. 213). In **Argus mode** the dead fuel moisture is computed for each
cell and each forecast hour, with the parts listed in Table 4.7-10:

- *Forest*, in percent, between 1 and 60: $M = M_{\text{tables, shaded}} + 7.54 \ln(1 + R)$, with $R$ the rain remembered (4.7.9). The rain of at least the
  120 hours before the run is needed; if an hour is missing, the estimate is refused and the moisture must be entered. From 20:00 to 07:59 solar time the table value is not allowed below that of the last daytime hour, unless the vapour pressure deficit is higher than
  it was then. In damp air this value gives way to the moisture of the Fine Fuel Moisture Code (4.6): $M' = M + s\,(M_{FFMC} - M)$, with $s = 0$ at a vapour pressure
  deficit of 1 kPa or more, $s = 1$ at 0.5 kPa or less, and a straight line between them. The code is computed at the height of the cell from the 120 hours before the run. The switch is a choice of Argus (4.7.12).
- *Shrubland and grassland*, in percent, between 1 and 60: MK5 (4.7.3), with the temperature and humidity of the hour. Below 0 °C the value at 0 °C is used, because the equation has no
  meaning near −6 °C.
- 10-h and 100-h fuel: 4.3, in both.

The upper limit only keeps the values in a sensible range: no fuel model in use burns above 45%. The 35% that Rodrigues et al. (2024) use as the saturation point was used to select the measurements of 4.7.2 to 4.7.9, not as a limit of the estimate. In **Reference mode**, when the moisture is taken from the weather, the tables of 4.2 are read as published for each cell at the first
hour and kept constant; a cell counts as shaded with a cloud cover of 50% or more, or where the land cover map has forest. The canopy cover of these forests is not known, so this last reading is an assumption.

**Weather at the height of each cell.** In **Argus mode** the forecast is requested for the point of the run and for up to five other places inside the simulated square. They are chosen between the lowest and the
highest ground that can burn, about 300 m apart in height (more if five are not enough); each is the burnable cell nearest to the fire within 50 m of the height wanted. Where the ground differs by less than 100 m from the
point, no other place is requested. Temperature, humidity and rain at the height of a cell, in steps of 50 m, are interpolated linearly between the places just below and just above it. Outside the range of the places the nearest one is used,
and in forest the height class of the tables is applied to the remaining difference. The test of this method is in 4.8. If the other forecasts cannot be obtained, the point of the run is used alone and this is
reported. The wind that drives the fire is that of the point of the run in every cell; only the Fine Fuel Moisture Code of the forest estimate takes the forecast wind at the height of the cell.

In **Reference mode**, temperature and humidity are those of the point of the run in every cell, and the tables correct for height in three classes. A cell more than 2000 ft above or below the weather
point is outside their range (4.2): it is read with the nearest class, and the number of such cells reached by the fire is reported. MK5 has no correction for slope or aspect. A flat cell is read in the tables as facing
north.

The reference systems also offer weather-driven moisture models:
- **FARSITE** computes dead fuel moisture continuously (Finney 1998, p. 18):
  - 1-h and 10-h fuel: the model of Rothermel et al. (1986);
  - 100-h fuel: the National Fire Danger Rating System equations (Bradshaw et al. 1984).
- **FlamMap**, as an option, conditions 1-h and 10-h moisture on a weather stream with the model of
  Nelson (2000). This takes elevation, slope, aspect and canopy cover into account (Finney 2006,
  p. 213).

Argus does not yet implement these models (section 14). Nelson (2000) developed and tested his model
for 10-h fuel sticks. He states that applying the 10-h formulation to 1-h, 100-h and 1000-h fuel
"undoubtedly would be faulty" (p. 1082). Finney (2006) does not describe how FlamMap sets the model up
for 1-h fuel, so Argus will not use it for 1-h fuel until that is documented.

### 4.6 Fire Weather Index (FWI2025)

> **In plain words.** The Fire Weather Index is a score for how dangerous the weather is, not a
> prediction for one place. It keeps a running account of how dry three layers of the forest floor
> are: the loose litter, which changes within hours, the upper organic layer, which takes days, and
> the deep layer, which takes weeks to months. Those are combined with the wind. Argus uses the 2025
> version of the Canadian system, which works hour by hour. **The index itself does not change the simulated fire:**
> spread comes from the Rothermel model and the fuel moisture of sections 4.1 to 4.5. In Argus mode two of its codes help
> to estimate that moisture: the deep layer for live shrubs, and the litter for dead leaves under trees in damp air.

**Source and code.** Canadian Forest Service Fire Danger Group (2025) describes FWI2025. The
equations below are those of its official open-source code, `cffdrs-ng` (Natural Resources Canada,
Mozilla Public License 2.0), files `FWI/Python/NG_FWI.py` and `util.py`, translated to JavaScript in
`site/js/fwi.js`, which carries the same licence.

**Why FWI2025 and not the daily system of 1985.** Van Wagner and Pickett (1985) give the daily
system still used by many services: one set of codes a day, from weather observed near noon and the
rain of the previous 24 hours.

| Aspect | Daily system (Van Wagner and Pickett 1985) | FWI2025 |
|---|---|---|
| Time step | One value a day, from a noon observation that anticipates the afternoon | Every code and index every hour, so the daily peak and the night are seen |
| Fine fuel moisture code | Daily equations for an assumed daily weather cycle | Hourly, with the drying time function halved against the earlier hourly version, to follow field observations of litter moisture (report, section 4.1) |
| Day length | Fixed monthly factors | Drying of the two deeper codes runs between sunrise and sunset, computed from latitude, longitude and date |
| Rain | A 24 h total against a threshold | Accumulated hour by hour, with the canopy's share taken once per rain event |
| Very strong wind | Wind function grows without limit | From 40 km/h the wind function of the Canadian fire behaviour system is used, which levels off |
| Unchanged | | Meaning of the codes, and the equations of the buildup index, the FWI and the daily severity rating |

The report also adds optional grassland indices, which need the degree of curing. Argus does not
compute them yet (section 14). Argus has not compared the two versions on Portuguese data.

**Moisture content and codes.** Each code is a transformation of a moisture content $m$ (percent),
with $F$, $P$ and $D$ the fine fuel moisture code (FFMC), duff moisture code (DMC) and drought code
(DC):

$$
m_F = \frac{14875}{101}\,\frac{101 - F}{59.5 + F}, \qquad
m_P = \frac{280}{e^{P/43.43}} + 20, \qquad
m_D = 400\,e^{-D/400}.
$$

**Rain.** $r$ is the rain of the hour (mm) and $\Sigma$ the rain already accumulated in the event.
Each layer has a threshold $\tau$ that the canopy holds back. The rain that reaches it is zero while
$\Sigma + r \le \tau$, $k\,r$ once $\Sigma > \tau$, and $k(\Sigma + r) - c$ in the hour the threshold is
passed, with $(\tau, c, k) = (0.5, 0.5, 1)$ for FFMC, $(1.5, 1.27, 0.92)$ for DMC and
$(2.8, 1.27, 0.83)$ for DC. The accumulated rain returns to zero after five dry hours. The report
describes this reset as six hours; Argus follows the published code, with which it is verified.

**Fine fuel moisture.** With effective rain $r_F > 0$ (and $m_0$ the previous moisture):

$$
m_r = m_0 + 42.5\,r_F\,e^{-100/(251 - m_0)}\left(1 - e^{-6.93/r_F}\right)
\;+\; \left[0.0015\,(m_0 - 150)^2 \sqrt{r_F}\right]_{m_0 > 150}, \qquad m_r \le 250 .
$$

The equilibrium moistures for wetting and drying, with temperature $T$ (°C) and relative humidity $H$
(%), are

$$
E_w = 0.618\,H^{0.753} + 10\,e^{(H-100)/10} + e_1, \qquad
E_d = 0.942\,H^{0.679} + 11\,e^{(H-100)/10} + e_1,
$$

$$
e_1 = 0.18\,(21.1 - T)\left(1 - e^{-0.115 H}\right).
$$

Between $E_w$ and $E_d$ the moisture does not change. Outside that range it approaches the nearer one,
$E$, over one hour:

$$
m = E + (m_r - E)\,10^{-k}, \qquad
k = 0.1158\,e^{0.0365 T}\left[0.424\,(1 - \eta^{1.7}) + 0.0694\sqrt{W}\,(1 - \eta^{8})\right],
$$

with $W$ the 10 m wind (km/h), $\eta = H/100$ when drying and $(100 - H)/100$ when wetting.

**Duff moisture.** With effective rain $r_P$ and the previous code $P_0$:

$$
m_r = m_0 + \frac{1000\,r_P}{b\,r_P + 48.77}, \qquad
b = \begin{cases} 100/(0.3 P_0 + 0.5) & P_0 \le 33 \\ 14 - 1.3\ln P_0 & 33 < P_0 \le 65 \\ 6.2\ln P_0 - 17.2 & P_0 > 65 \end{cases}
$$

Between sunrise and sunset the layer then dries towards 20 %:

$$
m = 20 + (m_r - 20)\,\exp\!\left[-\,\frac{2.22\times10^{-4}\,\max(T,0)\,(100 - H)}{43.43}\right], \qquad m \le 300 .
$$

**Drought moisture.** $m_r = \min(m_0 + 3.937\,r_D/2,\ 400)$; between sunrise and sunset, when
$T > 0$,

$$
m = m_r \exp\!\left[-\,\frac{0.015\,T + 3/16}{400}\right].
$$

At night both layers keep $m_r$.

**Indices.** Initial spread index $S$, buildup index $U$ and FWI:

$$
S = 0.208\,f_W\,91.9\,e^{-0.1386\,m_F}\left(1 + \frac{m_F^{5.31}}{4.93\times10^{7}}\right), \qquad
f_W = \begin{cases} e^{0.05039 W} & W < 40 \\ 12\left(1 - e^{-0.0818\,(W - 28)}\right) & W \ge 40 \end{cases}
$$

($W$ is rounded to a whole number for the choice of branch),

$$
U = \frac{0.8\,D P}{P + 0.4 D}, \quad\text{and if } U < P:\quad
U = P - \left[0.92 + (0.0114 P)^{1.7}\right]\frac{P - U}{P}, \quad U \ge 0,
$$

$$
B = \begin{cases} 0.1\,S\,(0.626\,U^{0.809} + 2) & U \le 80 \\[2pt] \dfrac{100\,S}{25 + 108.64\,e^{-0.023 U}} & U > 80 \end{cases}
\qquad
\text{FWI} = \begin{cases} B & B \le 1 \\ \exp\!\left[2.72\,(0.434\ln B)^{0.647}\right] & B > 1 \end{cases}
$$

Sunrise and sunset follow the solar equations of `util.py` (zenith angle 90.833°).

**Weather and season start.** The moisture codes are a running account, so they need the weather
since a date when the ground was wet, or for long enough that the start no longer matters. Argus starts on 1 January of the year before (south of the
equator, 1 July one year before the latest one), so one to two years back, with the start-up values of the official code, FFMC 85, DMC 6 and DC 15. The date is a choice
of Argus for temperate climates, not a published rule; the report asks only that the deeper codes
start once the ground is no longer frozen (Appendix C). A start on 1 January of the same year was tested and rejected (Table 4.6-S).

*Table 4.6-S. Drought Code at noon, difference from a count that never stops (from 2000), 2002 to 2024, reanalysis weather. Median and, in brackets, the largest.*

| Start | Place | January to March | April to June | July to September | October to December |
|---|---|---|---|---|---|
| 1 January, same year | Lousã | 0 (363) | 0 (104) | 0 (54) | 0 (24) |
| | Hills north of Tavira, Algarve | −211 (900) | −89 (336) | −61 (237) | −4 (237) |
| 1 January, year before | Lousã | 0 (1) | 0 (0) | 0 (0) | 0 (0) |
| | Hills north of Tavira, Algarve | −1 (6) | 0 (3) | 0 (2) | 0 (1) |

On 1 March 2005, 2012, 2019 and 2022 the code in the Algarve was 536, 667, 498 and 537, against 162, 214, 173 and 187 with the count started that January: winter rain there does not always refill the deep layer.

Hourly temperature, humidity, 10 m wind and
rain come from the Open-Meteo Historical Forecast API (the last weeks of a later visit from its
Forecast API; see WEATHER.md 4.1), which is model output, not station
observations (always one named model per calculation, ICON by default; the Fire tab can show the three side by
side, see "Sensitivity to the rain" below). All points within a square of about 0.1° share one series. The browser saves the state
of the moisture codes at the end of the last finished days and downloads only later days; a
continued calculation gives the same values as one run from the start.

**Sensitivity to the rain.** The codes DMC and DC add up weather over weeks to months, and models disagree most
about rain. At Évora (a square of 0.1°), counting from 1 March 2025 or from 1 January 2026 (the same result), the
drought code on 16 December 2026 at 12:00 UTC was 225 with ECMWF IFS weather and rain, 351 with ERA5, 474 with
ICON and 536 with GFS; the rain from 1 January to 22 December 2026 was 845, 683 (to 16 December), 595 and 598 mm.
IPMA's daily value for the same place and day (its LSA SAF product, read from IPMA's MF2 service) was 201. The start
date made no difference for any start between March 2025 and March 2026, because the winter rain (369 mm in
January to March 2026 with ICON) removes the start-up values; in drier places it does not (Table 4.6-S). These are one place and one season: they show that the
DC and the BUI of a place depend on the model that supplies the rain, not which model is closer to the ground.

**Classes.** IPMA, the Portuguese weather service, classes the daily FWI as follows (kept in
`regions/portugal/fwi-classes.json`, with IPMA's description of each class):

| FWI | Class |
|---|---|
| below 8.2 | Low (Baixo ou Reduzido) |
| 8.2 to 17.2 | Moderate (Moderado) |
| 17.2 to 24.6 | High (Elevado) |
| 24.6 to 38.3 | Very high (Muito Elevado) |
| 38.3 to 50.1 | Maximum (Máximo) |
| 50.1 to 64 | Extreme (Extremo) |
| 64 and above | Exceptional (Excecional) |

These limits belong to IPMA's daily values, computed from observations at midday and from forecasts
adjusted to stations. Applying them to hourly FWI2025 from model weather is an approximation, and the
two can differ for the same place and day.

The results page gives a run the class of its **highest hourly FWI** inside the run (the worst case),
and shows the 12:00 UTC value of that day beside it, since 12:00 UTC is the value IPMA classes. IPMA's own
FWI uses station observations and forecast models; Argus uses Open-Meteo model weather and does not use
IPMA's values. The English class names and descriptions are Argus's own translation of IPMA's Portuguese text.

### 4.7 Choice of the dead fuel moisture estimate: test against measurements

> **In plain words.** The moisture tables of section 4.2 are from the United States and from 1983. Newer
> methods exist. They were compared with moisture measured in dead pine and eucalyptus leaves at Lousã (25 years), cured grass in
> central Spain, shrubs, grass and litter in the United Kingdom, and grass and litter in Hawaii by day and night.
> Under trees the tables, read as "shaded", do best among the published methods. In shrubs and grass a simple Australian formula (MK5) is as good as the tables by day,
> better on cool dry nights, and has no jump between day and night. Both are too dry after rain and at night.
> A calibration of these methods was then tried, and judged only on data it had not seen. Most of it did not hold in other years, species
> or countries and was rejected. One part held: a correction for recent rain in forest litter, which also worked, unchanged, in Australia.
> In damp air, common in winter, the tables are far too dry under trees; there Argus uses the Fine Fuel Moisture Code instead (4.7.12). Both are published;
> the switch between them is Argus's own.

**4.7.1 Objective.** The tables of section 4.2 had not been evaluated in Portugal for this document. The
objective is to decide which published estimate of 1-h dead fuel moisture should drive a run in Argus mode, by
comparison with field measurements.

**4.7.2 Data.** *Pine, Portugal.* Moisture of dead *Pinus pinaster* needles from the surface litter at Chã do
Freixo, Lousã (40.140° N, 8.240° W, 170 m, south aspect, 30% slope), sampled between 12:00 and 14:00 local
standard time from 2014 to 2023 and oven-dried (Viegas et al. 2024; Alves et al. 2024): 1018 days, one value per
day. *Weather.* Hourly temperature, relative humidity, wind, rain and cloud cover for the site from the ERA5
reanalysis family (Open-Meteo Historical Weather API, `era5_seamless`), not from a station. *Selection.* Days from 15 May to 15
October with a measured moisture of 35% or less, the limit used by Rodrigues et al. (2024) as the saturation
point: 675 days, mean 11.2%.

*Pine and eucalyptus, unseen years.* The later file of the same group (Viegas et al. 2025) has dead leaves of *Pinus pinaster* and *Eucalyptus
globulus* from the same place and hours for 2000 to 2024. Its pine values agree with the first file on 1005 of the 1012 days in common. The
years 2000 to 2013 and 2024 were not used to choose or fit any method, and serve as an independent test, with the same season, limit of 35% and weather source.

*Day and night, Hawaii.* Dead grass, fern and litter sampled hourly in campaigns of about four days from 1999 to 2001, dried at 85 °C, with temperature and
humidity read at the sample (Weise and Corcoran 2026). Live samples, records without moisture or weather, and values above 35% were left out:
963 hours of grass and fern at 14 sites and 211 hours of pine and eucalyptus litter at 2 sites.

*Forest litter, south-east Australia.* Litter and dead fuel suspended in shrubs, at 16 forest and woodland sites, 2012 to 2014 (Nolan et al. 2025). The
litter sample is the whole layer down to the soil, without duff. The hour of sampling is not stated. Used only in 4.7.9, as the last test.

*Shrubs, grass and litter, United Kingdom.* The UK-wide file of Ivison et al. (2024): samples taken by day at sites across
the country from 2021 to 2023, dried for 48 h at 80 °C, with air temperature and relative humidity
measured at the site during sampling. Five dead fuels were used: gorse canopy (*Ulex europaeus*), heather canopy
(*Calluna vulgaris*), bracken leaves (*Pteridium aquilinum*), moor grass (*Molinia caerulea*) and litter under conifers. Samples
marked as outliers by the authors, without weather or time, or above 35% were left out. The main comparison is for
dry air, with a deficit of 1 kPa or more, which is a choice by weather and not by the measured moisture: 68 gorse and 104
heather samples, on average at 27 °C and 44% relative humidity. No open file of dead shrub moisture measured in Portugal was found.

*Cured grass, Spain.* Grass moisture at three plots in Cabañeros (39.3° N, 4.4° W) from 1996 to 2007 (Chuvieco et al. 2011), as distributed in
Globe-LFMC 2.0, dried for 48 h at 60 °C. The samples are of whole grass, which is dead fuel only once it has cured. July to September, plot means of 35% or less
and no rain in the previous 48 hours: 199 plot-days, 396 samples, on average at 30 °C and 26% relative humidity. Weather from the same reanalysis as for Lousã,
at the sampling hour where it is given and otherwise the mean of 11:00 to 13:00 UTC.

**4.7.3 Methods compared.** For the pine data, each estimate is the mean of its values at 12:00, 13:00 and 14:00 UTC. For
the United Kingdom, it is the value for the weather, time, slope and aspect of the sample.

- *Tables* (4.2), for a 30% south slope at the level of the weather source, read in three ways: shaded, exposed, and shaded only when cloud cover is 50% or more.
- *VPD equation*, the form recommended by Rodrigues et al. (2024) after a comparison of models on 1603 samples
  from 21 countries, introduced by Resco de Dios et al. (2015):

$$
M = M_0 + M_1\,e^{-kD},
$$

with $M$ in percent and $D$ the vapour pressure deficit (kPa). The three coefficients were fitted here, for each year, on all
days of the other nine years with a moisture of 35% or less, so that no year is estimated with its own data. They
varied little: $M_0$ 6.3 to 7.0, $M_1$ 25.3 to 26.8, $k$ 0.90 to 1.00 kPa⁻¹. For the United Kingdom the equation was used
  twice: with the coefficients fitted to all years at Lousã (6.52, 25.84, 0.95), and fitted to the same fuel at all other sites.
- *VPD equation, published coefficients* of Resco de Dios et al. (2015, Table 2): 5.43, 52.91 and 0.64. They were calibrated on wooden
  dowels 19 mm thick (10-h fuel) in Australia, and give the lowest moisture of the day from the highest deficit of the day.
  At Lousã they were used in that way.
- *MK5*, the moisture equation of the McArthur Mark 5 grassland meter (Noble et al. 1980, p. 202), with $T$ in °C and $H$ in %:

$$
M = \frac{97.7 + 4.06\,H}{T + 6} - 0.00854\,H .
$$

  The original has a further term, $3000/C - 30$, with $C$ the degree of curing in %. It is zero for fully cured grass, the case used here for
  dead fuel. The equation was made for pasture; its use in shrubland is an extension that rests on the results of 4.7.6.

- *FWI2025 litter*: the hourly fine fuel moisture of section 4.6, started on 1 January of each year.
- *Fixed scenario D2* (4.1): 6% on every day.

The FWI2025 litter moisture was not computed for the United Kingdom, because it needs the weather of the preceding weeks.

**4.7.4 Measures of agreement.** With $o$ the measured and $p$ the estimated values: mean absolute error (MAE); bias
(mean of $p - o$; negative = too dry); root mean square error (RMSE), which weighs large errors more; the
efficiency $1 - \sum(p-o)^2/\sum(o-\bar o)^2$, which is 1 for a perfect estimate and 0 for one no better than the
measured mean; the concordance coefficient $2\,s_{op}/(s_o^2+s_p^2+(\bar o-\bar p)^2)$, which is 1 only when the
values themselves agree, not just their ordering; the rank correlation; and the share of days within 2 points. The difference between two
methods is given with a 95% interval from 1000 resamples of whole years, since days of the same year
are not independent. For the United Kingdom, whole sites are resampled.

The *speed error* is the mean absolute difference between the head rate of spread computed with the estimated and with the
measured moisture, for fuel model M-PIN on flat ground with a midflame wind of 5 km/h, larger fuels as in 4.3
and live scenario L2. The mean rate with the measured moisture is 4.9 m/min.

**4.7.5 Results: pine needles, Portugal.**

**Table 4.7-1.** Agreement on the 675 fire season days. MAE, bias and RMSE in points of moisture.

| Method | MAE | Bias | RMSE | Efficiency | Concordance | Rank correlation | Within 2 points | Speed error (m/min) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| VPD equation, fitted | 2.87 | +0.32 | 3.96 | 0.35 | 0.55 | 0.56 | 46% | 0.34 |
| Tables, shaded | 2.88 | −1.20 | 4.49 | 0.16 | 0.27 | 0.54 | 52% | 0.34 |
| MK5 | 3.29 | −2.65 | 4.76 | 0.06 | 0.38 | 0.58 | 43% | 0.41 |
| Tables, cloud decides | 3.63 | −3.12 | 5.20 | −0.12 | 0.31 | 0.55 | 40% | 0.47 |
| Tables, exposed | 4.23 | −4.03 | 5.92 | −0.46 | 0.18 | 0.53 | 32% | 0.55 |
| Fixed scenario D2 | 5.29 | −5.20 | 7.15 | −1.12 | 0.00 | – | 23% | 0.73 |
| FWI2025 litter | 5.98 | +5.33 | 10.46 | −3.54 | 0.35 | 0.58 | 20% | 0.58 |
| VPD equation, published coefficients | 9.49 | +9.36 | 11.10 | −4.11 | 0.26 | 0.57 | 10% | 1.10 |

**Table 4.7-2.** The two best methods by condition: MAE / RMSE in points of moisture. Rain is 0.5 mm or more in the
previous 48 hours.

| Days | n | Measured mean | VPD equation, fitted | Tables, shaded |
|---|---:|---:|---:|---:|
| No rain | 530 | 10.0% | 2.52 / 3.24 | 2.22 / 3.06 |
| Rain | 145 | 15.4% | 4.16 / 5.88 | 5.29 / 7.74 |
| Dry air, deficit of 2 kPa or more | 284 | 8.8% | 1.82 / 2.44 | 1.82 / 2.43 |

![Moisture by dryness of the air](docs/figures/dead-moisture-lousa.svg)

**Figure 4.7-1.** Mean measured and estimated moisture by class of vapour pressure deficit, fire season days.

*VPD equation against shaded tables.* The difference in MAE (−0.25 to +0.25 points), in rank correlation (−0.03 to +0.06) and in
speed error (−0.02 to +0.03 m/min) includes zero. The VPD equation is better in RMSE (−0.84 to −0.24
points), efficiency (+0.09 to +0.28) and concordance (+0.23 to +0.32). The shaded tables are better in the median absolute error
(1.89 against 2.24 points; difference +0.07 to +0.57) and in the share of days within 2 points (difference −10 to −1
percentage points). The advantage of the VPD equation comes from moist days. After rain its MAE is lower by 0.54 to 1.65 points
and its RMSE by 1.39 to 2.38; without rain the shaded tables have the lower MAE, by 0.10 to 0.51 points, and the RMSE does
not differ (−0.04 to +0.43). The shaded tables average 12.1% where the
deficit is under 1 kPa, against 19.4% measured.

*Very dry air.* All methods lose their skill at ordering days when the deficit is 2 kPa or more: the rank correlation is
0.38 or less. The VPD equation cannot give less than its $M_0$, about 6.5%.

*Hours not measured.* The methods differ most at night. For July and August the shaded tables average 22.1% at 06:00 UTC and
the VPD equation 28.5%; at 15:00 UTC they average 9.4% and 10.2% (flat ground).

**4.7.6 Results: shrubs, grass and litter, United Kingdom.**

**Table 4.7-3.** Dry air, deficit of 1 kPa or more: MAE (bias) in points of moisture. "Same fuel" is the VPD equation fitted to that
fuel at the other sites.

| Dead fuel | n | Measured mean | Tables, exposed | Tables, shaded | MK5 | VPD, Lousã fit | VPD, same fuel | Fixed D2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Gorse canopy | 68 | 7.7% | 2.28 (−0.76) | 3.26 (+2.04) | 2.27 (+0.77) | 4.47 (+3.74) | 2.08 (−0.12) | 2.93 (−1.68) |
| Heather canopy | 104 | 8.4% | 2.41 (−1.27) | 2.84 (+1.54) | 1.89 (+0.16) | 3.62 (+3.14) | 1.95 (−0.42) | 3.61 (−2.39) |
| Moor grass | 64 | 7.8% | 3.03 (−0.77) | 3.90 (+1.95) | 2.96 (+0.82) | 5.09 (+3.89) | 2.71 (−0.35) | 3.74 (−1.77) |
| Bracken leaves | 96 | 10.6% | 3.74 (−3.41) | 2.66 (−0.57) | 2.45 (−1.80) | 2.57 (+1.18) | 2.22 (−0.06) | 4.97 (−4.56) |
| Conifer litter | 60 | 12.7% | 6.07 (−5.92) | 4.33 (−2.95) | 4.71 (−4.35) | 3.52 (−1.42) | 3.59 (+0.50) | 7.02 (−6.72) |

![Moisture of dead gorse and heather by dryness of the air](docs/figures/dead-moisture-shrubs.svg)

**Figure 4.7-2.** Mean measured and estimated moisture of dead gorse and heather by class of vapour pressure deficit. The estimates are
means over both shrubs.

*Exposed or shaded.* In dry air the exposed reading has the lower MAE in gorse (by 0.53 to 1.45 points), heather (0.19 to 0.75) and moor grass
(0.32 to 1.40). The shaded reading has the lower MAE in bracken (0.59 to 1.49) and conifer litter (1.03 to 2.35), the latter in agreement with the
pine needles of Lousã.

*Very dry air.* With a deficit of 2 kPa or more (26 gorse and 39 heather samples, mean 33 °C), both shrubs average 4.9%. The exposed tables have
a MAE of 1.84 points in gorse and 1.54 in heather and are 0.7 points too moist; the shaded tables are 3.5 points too moist and the VPD equation with the
Lousã coefficients 3.2.

*MK5 and the VPD equation.* Against the exposed tables, MK5 is better in heather (by 0.20 to 0.79 points) and not different in gorse (−0.31 to
+0.32) or moor grass (−0.46 to +0.37). The VPD equation fitted to the same fuel is better in heather (0.17 to 0.71) and not shown to be
different in gorse (−0.49 to +0.13).

*Moist air.* Below 1 kPa both readings of the tables are too dry in shrubs: by 4.9 (exposed) and 2.3 points (shaded) in gorse, and by 7.6 and 4.9 in heather,
where 46 of 199 samples were also left out for being above 35%.

*Cured grass at Cabañeros.* The measured median is 4.4%, against 5.0% for the exposed tables, 7.0% for the shaded tables and 5.3% for MK5. The median absolute
error is 2.1 points exposed and 4.2 shaded (difference 1.68 to 2.33, whole years resampled), and 2.5 for MK5. In 1997 and 1998 the medians are 20% and 13% in equally
dry air, which indicates grass not fully cured; medians are used here for that reason. Without 1997, 1998 and 2007 (two plot-days, also moist) the MAE is 2.42 points
exposed, 4.12 shaded and 2.65 for MK5. No method orders the days well (rank correlation 0.33 or less).

*Other work.* In dead gorse in New Zealand, Anderson (2009, Table 5.3) found the moisture derived from the Canadian fine fuel moisture code too high by 11.8 points
(RMSE 18.1, 42 samples), and a response time of 77 minutes to the weather measured in the open.

**4.7.7 Results: unseen years and eucalyptus, Portugal.**

**Table 4.7-4.** Years 2000 to 2013 and 2024, 15 May to 15 October: MAE (bias) in points of moisture. The VPD equation has the coefficients fitted
to the pine data of 2014 to 2023.

| Dead leaves | n | Measured mean | Tables, shaded | Tables, exposed | MK5 | VPD equation | Fixed D2 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Pine | 1006 | 13.2% | 3.98 (−3.43) | 6.30 (−6.23) | 5.21 (−4.99) | 3.51 (−2.05) | 7.26 (−7.21) |
| Eucalyptus | 1025 | 10.8% | 2.94 (−0.95) | 4.00 (−3.75) | 3.29 (−2.48) | 3.24 (+0.48) | 4.91 (−4.77) |

The shaded reading is better than the exposed reading in pine (by 2.12 to 2.53 points) and in eucalyptus (0.77 to 1.39), and better than MK5 (1.06 to 1.40 and 0.10 to
0.61). The VPD equation is better than the shaded tables in pine (0.21 to 0.70), the fuel it was fitted to, and worse in eucalyptus (0.11 to 0.51). On
the same day, pine needles hold on average 2.4 points more water than eucalyptus leaves, a difference that no method here represents.

*Rain.* The shaded tables become too dry with the rain of the previous 48 hours. For all years, the bias in pine is −1.6 points below 0.1 mm, −4.4 from 1 to 3 mm,
−7.3 from 3 to 10 mm and −10.2 above 10 mm; in eucalyptus it is +0.5, −1.5, −4.6 and −7.8.

**4.7.8 Results: day and night, Hawaii.**

**Table 4.7-5.** MAE (bias) in points of moisture. Night is 20:00 to 08:00 solar time, when the tables do not distinguish shade. The VPD equation has the pine
coefficients of 2014 to 2023.

| Fuel and hours | n | Sites | Measured mean | Tables, exposed | Tables, shaded | MK5 | VPD equation | Fixed D2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Grass and fern, day | 573 | 14 | 13.1% | 3.88 (−2.5) | 3.98 (−0.4) | 4.08 (−1.1) | 5.48 (+3.7) | 7.33 (−7.1) |
| Grass and fern, night | 390 | 12 | 20.5% | 6.23 (−5.6) | 6.23 (−5.6) | 5.36 (−3.8) | 4.24 (+1.7) | 14.50 (−14.5) |
| Night, humidity below 80%, above 1200 m | 123 | 6 | 19.3% | 8.26 (−8.2) | 8.26 (−8.2) | 4.11 (−0.6) | 4.54 (+2.2) | 13.27 (−13.3) |
| Night, humidity below 80%, lower sites | 132 | 6 | 17.9% | 5.11 (−4.8) | 5.11 (−4.8) | 5.41 (−5.1) | 3.46 (+0.5) | 11.86 (−11.9) |
| Pine and eucalyptus litter, night | 101 | 2 | 20.9% | 4.97 (−4.2) | 4.97 (−4.2) | 5.45 (−2.2) | 4.92 (+3.2) | 14.95 (−14.9) |

In grass and fern, MK5 and the exposed tables do not differ by day (−0.18 to +0.71 points, whole sites resampled) or over all nights (−2.67 to +0.58). On nights with a humidity
below 80% MK5 is better (by 0.14 to 3.84); the advantage comes from the cool sites above 1200 m (mean 11 °C) and is absent at the lower, warmer ones. In litter
at night the tables and MK5 do not differ. The VPD equation has the lowest MAE in grass and fern over all nights and the highest of the hourly methods by day (4.7.9).
The tables and MK5 are too dry at night, and 61 of the 451 night values of grass and fern were left out for being above 35%.

*Change of table.* The tables change from day to night values at 20:00 solar time. In dry air this gives a false fall in moisture: for July and August at Cabañeros the
mean of the shaded tables goes from 9.1% to 6.2% between 20:00 and 21:00 UTC, and that of the exposed tables from 7.6% to 6.2%, while the humidity of the air rises. At Lousã,
where evenings are moister, there is no fall. MK5 rises steadily in both.

**4.7.9 Calibration.** *Aim.* To find whether the published estimates can be improved by fitting them to the measurements, in a way that holds elsewhere.

*Rules.* The acceptance rule was written before the fits: on data not used in the fit, the MAE must be lower than that of the published methods (tables shaded in
forest, MK5 in open vegetation), with the 95% interval of the difference below zero, and must not be more than 0.5 point higher in a test at another place. All days
count, wet ones included; measured and estimated values are capped at 35%.

*Round 1.* Two forms were fitted: the published estimate with a new level, slope and rain term; and a vapour exchange form, with the
equilibrium moisture linear in the logarithm of the Gibbs free energy (Nelson 1984, as given by Anderson 2009), a response time and a rain term.

**Table 4.7-6.** Round 1: MAE in points of moisture on data not used in the fit, and 95% interval of the difference from the published method.

| Fitted on | Tested on | Published | Corrected level and slope | Vapour exchange |
|---|---|---:|---:|---:|
| Lousã 2014–2023 | Lousã, other years | 4.95 | 4.04 [−1.29, −0.43] | 4.02 [−1.30, −0.46] |
| Lousã, other years | Lousã 2014–2023 | 3.66 | 3.89 [−0.24, 0.59] | 3.94 [−0.19, 0.66] |
| Pine | Eucalyptus | 3.98 | 4.55 [0.11, 1.00] | 4.52 [0.08, 0.97] |
| Eucalyptus | Pine | 4.91 | 3.97 [−1.18, −0.65] | 3.94 [−1.20, −0.67] |
| Open, without Spain | Grass, Spain | 3.05 | 5.87 [2.23, 3.44] | 4.31 [0.52, 2.21] |
| Open, without the UK | Shrubs and grass, UK | 5.33 | 5.82 [0.21, 0.76] | 6.47 [0.59, 1.70] |
| Open, without Hawaii | Grass and fern, Hawaii | 5.62 | 6.37 [0.29, 1.19] | 5.04 [−2.19, 0.63] |

Both forms fail the rule and are rejected. One reason is visible at Lousã: on days without rain the bias of the shaded tables in pine goes from −2.8 points in 2000 to 2004
to +0.1 in 2020 to 2024, and in eucalyptus from −1.0 to +1.7. The cause of this change is not known. A level fitted to one period is therefore wrong in the other.

*Round 2.* The rain term had nearly the same size in every forest fit. It was tested alone, a choice made after round 1 was seen:

$$
M = M_{\text{tables, shaded}} + r \ln(1 + R), \qquad R = \sum_i P_i \, e^{-a_i/\tau} ,
$$

with $P_i$ the rain of each past hour (mm) and $a_i$ its age (h). The fit on all data of Lousã gives $r = 7.54$ and $\tau = 24$ h; leaving out one year at a time, $r$ stays between
7.37 and 8.01. The term is better in the first and fourth tests of Table 4.7-6 and not distinguishable in the second and third. It was not accepted on this evidence.

*Round 3.* The equation was then frozen, with its two coefficients and an acceptance rule, and applied without any fit to the Australian litter. The
rule: lower MAE on all days and on days with $R \geq 3$ mm, both intervals below zero, and no loss above 0.2 point on dry days.

**Table 4.7-7.** Round 3, forest litter, south-east Australia: MAE (bias) in points of moisture. The months were shifted by six for the tables; whole sites were resampled.

| Days | n | Sites | Measured mean | Tables, shaded | With rain term | Difference in MAE, 95% interval |
|---|---:|---:|---:|---:|---:|---:|
| All | 100 | 16 | 18.3% | 9.73 (−8.66) | 7.54 (−4.33) | [−3.40, −1.04] |
| $R$ < 0.1 mm | 32 | 11 | 11.9% | 5.25 (−3.28) | 5.23 (−3.18) | [−0.08, 0.04] |
| $R$ ≥ 3 mm | 18 | 11 | 29.3% | 19.22 (−19.22) | 9.01 (−5.66) | [−13.82, −6.17] |

The rain term meets the three conditions and is accepted for forest litter. It is not accepted for other fuels: in the dead fuel suspended in shrubs of the same sites the difference is not
distinguishable from zero (−1.15 to 1.50), and in the open vegetation of the United Kingdom it makes the MAE higher (by 0.33 to 1.30).

*The VPD equation on equal terms.* The equation was fitted again in the same way as the calibrated forms, and compared on data not used in its fit with the methods chosen above:
in forest the shaded tables with the rain term, fitted on the same days; in open vegetation MK5. The rule for replacing them: a lower MAE with the interval below
zero in at least one test at another place, and nowhere more than 0.5 point higher.

**Table 4.7-8.** Chosen method against the VPD equation: MAE in points of moisture and 95% interval of the difference (negative = the VPD equation is better).

| Fitted on | Tested on | Chosen method | VPD equation | Difference, 95% interval |
|---|---|---:|---:|---:|
| Lousã 2014–2023 | Lousã, other years | 4.06 | 4.46 | [0.16, 0.62] |
| Lousã, other years | Lousã 2014–2023 | 3.50 | 4.57 | [0.76, 1.32] |
| Pine | Eucalyptus | 3.99 | 4.99 | [0.67, 1.27] |
| Eucalyptus | Pine | 3.85 | 4.20 | [0.19, 0.48] |
| Lousã | Forest litter, Australia | 7.54 | 7.85 | [−1.23, 1.86] |
| Lousã | Conifer litter, UK | 11.93 | 6.72 | [−6.49, −4.14] |
| Lousã | Litter, Hawaii, day | 7.64 | 4.91 | 2 sites |
| Lousã | Litter, Hawaii, night | 5.46 | 7.64 | 2 sites |
| Open, without Spain | Grass, Spain | 3.05 | 3.36 | [0.12, 0.50] |
| Open, without the UK | Shrubs and grass, UK | 5.33 | 5.51 | [−0.13, 0.53] |
| Open, without Hawaii | Grass and fern, Hawaii, day | 4.75 | 4.85 | [−1.01, 0.90] |
| Open, without Hawaii | Grass and fern, Hawaii, night | 6.77 | 5.21 | [−2.98, −0.53] |

*Forest.* The VPD equation is better in litter that is moist on average (UK conifer, 26.8% measured; Hawaii by day, 20.5%) and worse in all four tests at Lousã and at night in Hawaii,
where the loss is above the limit. It does not meet the rule. The rain record of the UK data is only the 24-hour sum, and the Hawaii data have none, so the rain term could not
act fully there. With a rain term of its own the VPD equation is still worse in three of the four tests at Lousã and not distinguishable in the fourth.

*Open vegetation.* Here the VPD equation meets the rule, because of the nights in Hawaii. It was therefore given a last test, with the conditions written before it: the equation
fitted on the three open data sets together ($M_0$ = 3.06, $M_1$ = 28.99, $k$ = 1.00) and applied without change to the dead fuel suspended in shrubs in Australia; adopted only with a
lower MAE there and, in dry air, nowhere more than 0.2 point worse than MK5.

**Table 4.7-9.** Last test in open vegetation: MAE (bias) in points of moisture. Dry air: deficit of 2 kPa or more; Spain, the UK and Hawaii each with the equation fitted without them.

| Data | n | Measured mean | MK5 | VPD equation | Difference in MAE, 95% interval |
|---|---:|---:|---:|---:|---:|
| Suspended in shrubs, Australia, all days | 101 | 13.3% | 3.67 (−3.46) | 3.95 (−3.48) | [0.08, 0.46] |
| The same, dry air | 36 | 8.5% | 2.55 (−2.43) | 3.40 (−3.40) | [0.65, 1.03] |
| Grass, Spain, dry air | 157 | 4.4% | 2.65 (+0.97) | 2.91 (+1.30) | [0.11, 0.42] |
| Shrubs and grass, UK, dry air | 88 | 4.8% | 1.81 (+1.02) | 1.46 (−0.34) | [−0.66, −0.10] |
| Grass and fern, Hawaii, dry air | 39 | 8.6% | 2.70 (−1.32) | 3.79 (−3.05) | [0.40, 1.68] |

It fails both conditions, and MK5 is kept. The fitted coefficients also depend on the place: $k$ is 0.70 with the Spanish data alone, 0.95 with those of Hawaii and 1.50 with those of the UK.

**4.7.10 Origin of each part.** The estimate combines published methods, so the source of every part is stated here, with the reason for it. "Argus" marks what is not published elsewhere.

**Table 4.7-10.** The dead fuel moisture estimate of Argus mode, part by part.

| Part | Origin | Changed by Argus? | Why it is used | Evidence |
|---|---|---|---|---|
| Forest, base value | Rothermel (1983), Tables A–F | Values unchanged. Always read as *shaded*: Argus choice; the original decides by cloud and canopy shading of 50% | Lowest error of the published methods in pine and eucalyptus | 4.7.5, 4.7.7 |
| Forest, rain term | Argus. Form $r \ln(1 + R)$; $r = 7.54$ and $\tau = 24$ h fitted on Lousã data (Viegas et al. 2025) | — | The tables have no input for rain | 4.7.9, confirmed on data of Nolan et al. (2025) |
| Forest, evening rule | Argus | — | Removes a false fall at the change from day to night table | 4.7.8; not tested against measurements |
| Forest, damp air | Moisture of the FFMC: FWI2025 (4.6). The switch to it by vapour pressure deficit, from 1 to 0.5 kPa: Argus | FFMC equations unchanged | The tables have no memory of damp days and are far too dry in damp air | 4.7.12; nights after rain not settled |
| Shrubland and grassland | MK5: McArthur's Mark 5 grassland meter, equation of Noble et al. (1980) | Equation unchanged, at full curing. Use in shrubland: Argus extension | By day as good as the exposed tables or better; no false fall; best in dry air | 4.7.6, 4.7.8, 4.7.9 |
| Division into forest and open vegetation | Argus | — | No single published method was best in both | 4.7.5 to 4.7.9 |
| Warning after rain, shrubs and grass | Argus, from 1 mm in 48 hours | — | MK5 has no input for rain | 4.7.7 |
| Weather | Hourly forecast (9.4) | — | — | — |
| Weather at the height of each cell | Argus: forecasts of real places at several heights, interpolated | — | The tables correct up to 610 m in three classes; MK5 has no correction | 4.8 |

The combination was not chosen by taking the best method in each data set: that would give a different method for every place and would not hold elsewhere. One method is used for each of the two
vegetation groups in dry air, and in the tests of 4.7.9 a method was replaced only by one that met a rule written beforehand on data it was not fitted to. **The damp air part does not meet that standard:** no rule was written before its test, its limits were
chosen after seeing the data, and the independent data are few (4.7.12). It is used because the error it corrects is large. The first division, from the data of 4.7.5 and 4.7.6, was made after those results were seen;
the data of 4.7.7 to 4.7.9 came later and tested it. **Reference mode** uses none of the Argus parts.

**4.7.11 Conclusions.**

1. A weather-driven estimate is closer to the measurements than the fixed scenario D2 in every fuel tested, by day and, by a wide margin, at night.
2. *Forest:* the tables (4.2), read as *shaded*, are the estimate supported for Argus mode. They hold in years and in a species not used to
   choose them. The rain term of 4.7.9 is added, and in damp air the FFMC takes over (4.7.12); this combination is an Argus calibration, not a published method.
3. *Shrubland and grassland:* MK5 is the estimate supported. By day it is not distinguishable from the exposed tables in gorse and grass and is better in heather and bracken
   (4.7.6); at night it is as good or better; and it has no false fall in the evening. It takes no account of slope or aspect.
4. The VPD equation is not used, although it is better in some conditions: in pine in unseen years against the tables without rain term, in moist litter in the UK and in Hawaii
   by day, and in grass at night. It is worse in eucalyptus, worse than the tables with the rain term in all tests at Lousã, and worse than MK5 in dry air in three of four places, which are the
   conditions in which fires spread fastest. Its coefficients depend on the fuel and place; those published for 10-h dowels are 9.4 points too moist for pine needles. Its
   better values in grass at night rest on one data set; more night measurements could change this conclusion.
5. After rain, MK5 has no correction and is too dry: with 1 mm or more in the previous 48 hours, runs with shrubs or grass need a warning. In forest the
   rain term removes most of the error, but the values remain uncertain by about 7 to 9 points after 3 mm or more.
6. The FWI2025 litter moisture is not used as a fuel moisture for spread in dry air: it is 5.3 points too moist at midday at Lousã from May to October. In damp air it is better than the tables and is used in forest (4.7.12). This does
   not judge the index as a measure of fire danger.
7. At the evening change of table in forest, the moisture is to be kept from falling unless the air itself becomes drier. This rule is an Argus choice made to remove the
   false fall described in 4.7.8; it is not published and was not tested against measurements.

**4.7.12 Damp air in forest.** The tests above leave out the days from 16 October to 14 May and the samples above 35%. The estimate was therefore tested again at Lousã on 2524 days of all months from 2000 to 2024
(Viegas et al. 2025; ERA5 weather at 13:00 UTC), with the wet samples kept. Values above 60% count as 60%, since nothing burns there.

*Table 4.7-12a. Dead leaves at Lousã, all months: mean absolute error and, in brackets, bias, in points of moisture.*

| Vapour pressure deficit | Days | Pine, tables | Pine, FFMC | Pine, combined | Eucalyptus, tables | Eucalyptus, FFMC | Eucalyptus, combined |
|---|---|---|---|---|---|---|---|
| 1 kPa and over | 1756 | 4.3 (−2.3) | 5.1 (+1.5) | 4.3 (−2.3) | 3.9 (+0.2) | 6.3 (+4.0) | 3.9 (+0.2) |
| 0.5 to 1 kPa | 472 | 12.7 (−10.2) | 11.9 (+1.2) | 11.2 (−3.2) | 11.2 (−6.3) | 13.2 (+5.2) | 11.5 (+0.8) |
| under 0.5 kPa | 296 | 19.7 (−17.6) | 11.0 (+2.6) | 11.0 (+2.6) | 18.0 (−15.0) | 11.4 (+5.1) | 11.4 (+5.1) |

"Tables" is the estimate of Table 4.7-10 with its rain term and evening rule, limited to 35%. From November to March its median is 17% where 32% (pine) and 26% (eucalyptus) were measured. Each method is the better one in its own range, so Argus combines them.
Both are published; **the switch between them, and its limits of 1 and 0.5 kPa, are not**. The limits are round numbers chosen after looking at the data of this table, and were not fitted.

*Checks on other data.* In the Australian litter of 4.7.9, with a wind of 10 km/h assumed, the error on the 12 damp samples (0.5 to 1 kPa) falls from 13.2 to 12.1 points, and in suspended fuel (12 samples) from 6.5 to 6.0: the same direction, but few samples.
At night, in the litter of Hawaii (108 hours, 2 sites), the combined estimate is much worse, 19.8 points against 7.6, when it is given the rain of the reanalysis (12 and 36 mm during the sampling at the two sites). Without that rain the two are equal
(6.3 and 6.4). The true rain at the sites is not known, so the nights after rain are not settled.
In 13 real fires of August 2025 the combined estimate changes the size at 12 hours by less than 0.2% in every fire and the mean overlap with the final outline not at all (section 12.4).

*Effect.* On a damp evening without recent rain (12 °C, humidity 84 to 94%) the needles in a run near Sintra go from 16–17% to 24%, and the area after 6 hours from 59 to 40 ha. On similar days at Lousã (deficit under 0.5 kPa, no rain for 120 hours, 16 days) the median
measured was 30% in pine and 23% in eucalyptus, so pine may still be too dry.

**4.7.13 Limitations.** The Portuguese data are from one site around midday. No open data of dead *Cistus*, *Erica* or other Mediterranean shrubs were found; the shrub data
are of gorse and heather from the United Kingdom, where 61 of the 65 samples with a deficit of 2 kPa or more are from July and August 2022. The night data are from
Hawaii, with other species and climate, and only two sites have litter. None of the data sets states
the shade at the sample, so that the reading of the tables was first selected by its agreement; it was then confirmed on other data. The effect of cloud on
shrubs is not tested. The grass at Cabañeros was dried at 60 °C, which can leave some water in the sample and give values that are too low; 14% of its samples are below 2%.
The rain term
is fitted at one site and confirmed on 18 wet days at 11 sites, by day only; in the shaded values at night it is an extrapolation.
The weather at Lousã, Cabañeros and the Australian sites is a reanalysis, and its errors are part of every result. The speed error is for one fuel model and one wind.

### 4.8 Weather at several heights: test against station measurements

> **In plain words.** A forecast is made for one place. On a mountain the air higher up is different, and at night it is often drier than in the valley. Argus therefore asks for the
> forecast of several real places at different heights around the fire. This was tested on 23 mountain stations over one summer. With the ICON model the error became clearly smaller. With GFS it helped less.

**4.8.1 Objective.** The tables correct for height in three classes, up to 2000 ft (610 m) from the weather source (4.2), and MK5 has no correction. The question was which use of a forecast is nearest to the
air measured by a station at least 300 m above the point of the run.

**4.8.2 Data.** Hourly temperature and dew point from 15 June to 15 September 2023 (NOAA global hourly data), at 23 high stations in southern Europe (36 to 45° N), each paired with the nearest station at
least 300 m lower within 60 km: 15,572 daytime hours (10 to 18 UTC). Three pairs are in the Iberian Peninsula and none in Portugal. Forecasts: Open-Meteo Historical Forecast API, ICON and GFS; it returned no ECMWF IFS 0.25°
values for that period. A second set has 17 pairs of IPMA stations in mainland Portugal within 25 km, for the 24 hours to 14:00 UTC on 28 December 2026.

**4.8.3 Methods.** Four uses were compared: (a) the forecast at the low station; (b) the same with the height class of the tables; (c) the forecast at the low station, requested for the height of the high
one; (d) the forecast at another real place, 5 to 12 km from the high station, with the ground height nearest to its own. The station's own place was not allowed in (d). The moisture (MK5, and the tables read as shaded) was
computed from the forecast air and from the measured air, and the two were compared. The rule of decision was written before the scores: (d) is adopted if by day its moisture error is lower than (a) for MK5 and
lower than (b) for the tables, in the median and in more than half of the pairs, and not worse by more than 0.5 points at night.

**4.8.4 Results.**

**Table 4.8-1.** Median over the pairs of the mean absolute error, summer 2023. Temperature in °C, humidity and moisture in percentage points.

| Model, hours | Variable | (a) One point | (b) Table class | (c) One point, other height | (d) Real place at the height | Pairs where (d) is better |
|---|---|---|---|---|---|---|
| ICON, day | Temperature | 3.62 | – | 2.28 | 1.28 | – |
| ICON, day | Relative humidity | 14.31 | – | 13.30 | 9.09 | – |
| ICON, day | Moisture, MK5 | 2.57 | – | 2.29 | 1.55 | 23 of 23, against (a) |
| ICON, day | Moisture, tables | 1.71 | 1.80 | 1.64 | 0.99 | 20 of 23, against (b) |
| ICON, night | Moisture, MK5 | 4.33 | – | 4.20 | 2.21 | 21 of 22, against (a) |
| ICON, night | Moisture, tables | 5.24 | 5.24 | 5.22 | 2.78 | 21 of 22, against (b) |
| GFS, day | Moisture, MK5 | 2.46 | – | 2.70 | 2.33 | 20 of 23, against (a) |
| GFS, day | Moisture, tables | 1.67 | 1.64 | 1.55 | 1.73 | 13 of 23, against (b) |
| GFS, night | Moisture, MK5 | 4.61 | – | 3.06 | 3.11 | 19 of 22, against (a) |
| GFS, night | Moisture, tables | 4.68 | 4.68 | 4.61 | 3.66 | 17 of 22, against (b) |

In the 13 pairs more than 610 m apart, by day and with ICON, the error fell from 4.46 to 2.24 points with MK5 and from 2.12 (b) to 1.13 with the tables. The height class of the tables was better than no
correction in 11 of 23 pairs. In the Portuguese set, by day and with ICON, the error fell from 5.24 to 2.96 points with MK5 and from 1.22 (b) to 0.78 with the tables; at night there was no clear change (3.65 to 3.21 and 2.56 to 2.63).

**4.8.5 Conclusions.** With ICON the rule is met, and (d) is used in Argus mode (4.5). With GFS it is not met by day in forest. The method is nevertheless used with every model, so that a change of model does not also change the method.

**4.8.6 Limitations.**
- *Measured air, not measured fuel:* the errors of the moisture formulas themselves are in 4.7.
- *Coarse models:* the squares of ECMWF and GFS can cover a whole mountain. In a check near Loriga on 28 December 2026, ECMWF gave the same relative humidity at six heights from 343 to 1846 m, so only the temperature
  changed with height. The method was not tested with ECMWF.
- *Lower ground:* all stations tested were above the point of the run. Ground below it is not tested.
- *Use in the grid:* the test used one place near the height of the station. The grid interpolates between places; this step was not tested.
- *Few places near Portugal in summer,* as stated in 4.8.2. The Portuguese set is one winter day.

---

## 5. Wind

> **In plain words.** A weather forecast gives the wind 10 m above open ground. The fire feels the
> wind at the height of its flames, which is much slower: the ground, the shrubs and above all a
> forest canopy slow the air near the surface. This section converts the forecast wind into
> *midflame wind* in two steps: first to the 20 ft (6.1 m) height the US models were built on, then
> down to flame height with a *wind adjustment factor* that depends on the fuel depth and on
> whether a canopy shelters the fuel. Some values from the equations of 5.2:
> - shrubs 2 ft (0.6 m) deep in the open: about 0.42;
> - shrubs 6 ft (1.8 m) deep in the open: about 0.55;
> - under a 60 ft (18 m) canopy with 60% cover: about 0.10.
>
> Because spread depends strongly on wind, this step matters as much as the fuel model.

### 5.1 From the forecast height to the reference height

Weather forecasts give wind at 10 m, the World Meteorological Organization standard. The wind
adjustment models used with Rothermel are defined for wind 20 ft (6.1 m) above the vegetation. As in
BehavePlus, the 10 m wind is divided by 1.15 (Andrews 2012, p. 16, after Turner and Lawson 1978):

$$
U_{20} = U_{10} / 1.15 .
$$

### 5.2 Wind adjustment factor

Midflame wind speed is $U = \text{WAF}\cdot U_{20}$. Both models below come from the logarithmic
wind profile of Albini and Baughman (1979), in the form documented by Andrews (2012, eqs. 1–2).

**Unsheltered fuel** (no overstory). The wind is averaged from the top of the fuel bed to twice its
depth:

$$
\text{WAF} = \frac{1.83}{\ln\!\left(\dfrac{20 + 0.36\,\delta}{0.13\,\delta}\right)},
$$

with $\delta$ the fuel bed depth in ft (section 2.1).

**Sheltered fuel** (under a forest canopy):

$$
\text{WAF} = \frac{0.555}{\sqrt{f_c\,H_c}\;\ln\!\left(\dfrac{20 + 0.36\,H_c}{0.13\,H_c}\right)},
$$

with $H_c$ the canopy height in ft and $f_c$ the crown fill portion, the fraction of the volume under the
canopy top filled with tree crowns. The systems differ in how $f_c$ is computed and when the
sheltered form is used (Andrews 2012, pp. 11, 31–32):

| | Crown fill portion | Sheltered form used when |
|---|---|---|
| BehavePlus | $f_c = CR \cdot CC/3$ (CC canopy cover as a fraction, CR crown ratio) | $f_c > 0.05$ |
| FARSITE, FlamMap | $f_c = \dfrac{CC}{100}\,\dfrac{\pi}{12}$ (CC in percent; CR taken as 1) | $CC > 0$ |

Andrews (2012, p. 32) notes that the FARSITE rule gives a sheltered factor higher than the
unsheltered one at very low canopy cover (0.74 at 1% cover), and that sheltered WAF should not exceed
unsheltered WAF.

**Reference mode** uses the FARSITE/FlamMap rule for every fuel model, including the behaviour at
very low canopy cover described above. In the forest classes of the land cover map, $H_c$ and $CC$ are those of the typical stand of the class (section 2.8), except in burnt conifers without trees (section 2.7.1). All other
classes, montado and other land with scattered trees included, have no canopy data and are treated as unsheltered. Published model factors are never used in Reference mode.

**Argus mode** decides for each cell in this order:

1. If the fuel model has a published factor (the Portuguese models; Fernandes and Loureiro 2025,
   section 2.4), that factor multiplies the 10 m wind directly. The division by 1.15 of section 5.1
   is not applied and no canopy correction is added: the choice of model and factor already accounts
   for the stand. F-FOL and M-CAD have a second value for November to April, taken from the month of
   the simulated hour. Model 4 of Anderson, used by the fuel map, is given the factor of section 2.7.1. The V- models have a second value for sparse forest or no trees, taken from
   the land cover class of the cell, or from the fuel map where burnt conifers have no trees. Both inputs are required; if either is missing, no estimate is
   made.
2. Otherwise the BehavePlus rule: the wind is divided by 1.15 and the factor of this section is
   applied, with $CR = 1$ where crown ratio is not known (the FARSITE assumption). The sheltered form
   is used only when $f_c > 0.05$. Andrews (2012) writes "less than 5 percent" in the text (p. 32) and
   "F>5%" in Table 10; the two differ only at exactly 5%, and Argus follows Table 10. Where no canopy
   data are available, all cells are treated as unsheltered.

### 5.3 Wind limit

Rothermel (1972) limited the wind effect above a "maximum reliable wind" that depends on reaction
intensity:

$$
U_{\lim} = 0.9\,I_R \qquad (U \text{ in ft/min},\ I_R \text{ in Btu ft}^{-2}\,\text{min}^{-1}).
$$

FARSITE, FlamMap and Nexus impose it; BehavePlus 6 offered it as an option (Andrews 2018,
pp. 25–26), and BehavePlus 7.1.5 applies none (verified in runs of that version). For fire behaviour it is
generally applied to the effective wind speed, which includes slope (Andrews 2018, p. 106).

Andrews et al. (2013) derived the limit in full, corrected an assumption to obtain
$U_{\lim} = 96.8\,I_R^{1/3}$, and found that both forms are too restrictive: the 1967 Tasmanian grass
fires on which the limit partly rests may not have burned in fully cured, continuous grass, and later
grassfire data do not support a limit. They recommend that neither form be used, and that rate of
spread be limited to the effective midflame wind speed instead. As an example of the effect, for
fuel model GR1 at 8% dead and 100% live moisture, no slope and a 9 mi/h midflame wind, the limit
(1.6 mi/h) reduces the rate of spread from 8.2 to 0.7 ft/min (Andrews 2018, p. 83).

**Neither mode imposes the wind limit.** Wind is not limited in reality, and a limit would hide the
very strong, plume-driven winds in which a fire is most dangerous; the limit also disagrees with
BehavePlus 7. Reference mode therefore uses the unlimited effective wind speed, like BehavePlus 7,
and differs from FlamMap and FARSITE here. **Argus mode** also caps the head rate of spread at the
effective midflame wind speed, $R_H \le U_E$ (both in ft/min), following Andrews et al. (2013).
The original limit is not in the code.

The quantities that depend on the head rate follow these rules:
- **Reference mode:** no limit and no cap; all later steps use the unlimited $U_E$ and the head rate
  of section 6.
- **Argus mode:** when the cap applies, the capped $R_H$ is used for intensity and flame length,
  because fireline intensity is defined from the actual rate ($I_B = H_A R/60$). The
  length-to-breadth ratio still uses the uncapped $U_E$, because the cap limits speed, not the
  wind. The cap never lowers the rate below the no-wind, no-slope rate $R_0$; otherwise a fire in
  calm air, where $U_E = 0$, could not spread at all. Andrews et al. (2013) do not say how the cap
  affects fire shape or intensity, or how it behaves at very low wind; these three rules are Argus
  choices.

---

## 6. Combining wind and slope

> **In plain words.** Fire runs faster uphill and faster downwind. When the wind blows straight up
> the slope the two effects simply add. When they point in different directions, the fire heads
> somewhere in between, and its speed is less than the sum. Argus adds the two pushes as arrows
> (vectors), as BehavePlus, FARSITE and FlamMap do. It then expresses the result as an *effective
> wind*: the wind that, on flat ground, would make the fire spread just as fast.

### 6.1 Wind and slope as vectors

When the wind does not blow straight upslope, the wind and slope effects are added as vectors
(Rothermel 1983; Finney 1998, eqs. 11–12; Andrews 2018, Table 26). With $\omega$ the angle between
the direction the wind blows towards and the upslope direction, and $t$ any time interval:

$$
D_S = R_0\,\phi_s\,t, \qquad D_W = R_0\,\phi_w\,t,
$$

$$
X = D_S + D_W\cos\omega, \qquad Y = D_W\sin\omega, \qquad D_H = \sqrt{X^2 + Y^2},
$$

$$
R_H = R_0 + D_H/t, \qquad \alpha = \operatorname{atan2}(Y, X),
$$

where $R_H$ is the head rate of spread and $\alpha$ the direction of maximum spread, measured from
upslope towards the wind, from $-180^\circ$ to $180^\circ$.

**Direction when the wind blows downslope.** Andrews (2018, Fig. 47) prints
$\alpha = \sin^{-1}(|Y|/D_H)$, which is the same when $X \ge 0$ but cannot pass $90^\circ$. When the
wind blows downslope and is the stronger push ($X < 0$), the fire runs downhill, beyond $90^\circ$.
FARSITE uses the full angle of the resultant vector (Finney 1998, vectoring section), and Rothermel
(1983, chapter IV) says the fire goes in the direction of the stronger vector, for the difference
of the two. Argus uses the full angle in both modes.

The combined effect is expressed as an effective wind factor and an effective midflame wind speed,
the wind that alone would produce the same spread on flat ground:

$$
\phi_E = R_H/R_0 - 1, \qquad
U_E = \left[\frac{\phi_E\,(\beta/\beta_{op})^{E}}{C}\right]^{1/B} .
$$

**No wind and no slope.** If $D_H = 0$ (no wind and flat ground), the angle $\alpha$ is undefined
($0/0$). Then $R_H = R_0$, $\phi_E = 0$, $U_E = 0$, $L/B = 1$, and the direction is irrelevant
because the fire is a circle; $\alpha$ is set to 0. To avoid rounding problems, $D_H$ below
$10^{-9}\,R_0\,t$ is treated as 0.

$U_E$ is the inverse of the wind factor equation of section 3.8. Andrews (2018, Tables 7 and 26)
prints the outer exponent as $-B$; only $1/B$ inverts the wind factor equation, so $1/B$ is used, and
the result is checked against the effective wind speed reported by BehavePlus.

Angles are computed in the horizontal plane, as in BehavePlus. FARSITE converts the wind azimuth to
the local surface plane before vectoring (Finney 1998, p. 6); Argus does not (section 10, C4).

### 6.2 Slope and aspect from the elevation grid

> **In plain words.** The model needs to know how steep each cell is and which way it faces. Argus
> works that out from the elevation grid by comparing each cell with its eight neighbours. *Slope* is
> how much the ground rises for each metre travelled; *aspect* is the compass direction the ground
> faces downhill. Both modes use the same terrain, so any difference between them comes from the fire
> model and not from the map.

FARSITE and FlamMap read slope and aspect as bands of a landscape (LCP) file together with elevation
(Finney 2006); how those bands were made is not stated there. Argus derives both from the elevation
grid when it runs. The method is a 3×3 finite difference with the weights 1-2-1 (Horn 1981, section
IX, the weighted estimates $p_w$ and $q_w$). The same formulas are documented by Esri ("How Slope
works", "How Aspect works") and used by `gdaldem`:

$$
\frac{\partial z}{\partial x} = \frac{(z_{NE} + 2z_E + z_{SE}) - (z_{NW} + 2z_W + z_{SW})}{8\,\Delta x}, \qquad
\frac{\partial z}{\partial y} = \frac{(z_{SW} + 2z_S + z_{SE}) - (z_{NW} + 2z_N + z_{NE})}{8\,\Delta y},
$$

where $z_N$, $z_{NE}$, $z_E$ and so on are the elevations of the eight neighbours of the cell, named by
compass direction, and $\Delta x$, $\Delta y$ are the cell width and height in metres. The slope is
$\tan\varphi = \sqrt{(\partial z/\partial x)^2 + (\partial z/\partial y)^2}$. The aspect is the
downhill direction as a compass bearing, $\operatorname{atan2}(-\partial z/\partial x,\ \partial z/\partial y)$
in degrees clockwise from north; the upslope direction used in this section is the aspect plus
$180^\circ$. Flat cells have aspect 0 (it is not used there).

On the border of the grid the missing neighbours are replaced by the cell's own row or column, and the
difference is divided by the real distance, so a tilted plane has the same slope in every cell, edges
included. This edge rule is Argus's own (section 10, C6). Grids in degrees are converted to metres
before this step, with the east-west spacing shortened by the cosine of the latitude.

**Elevation data.** The page reads elevation from the Mapterhorn terrain tiles (Terrarium encoding),
which are built from the Copernicus DEM GLO-30 worldwide and from the elevation model of the
Direção-Geral do Território in mainland Portugal. The height of a cell is interpolated (bilinear) from
the four pixels nearest its centre, at the coarsest tile zoom whose pixel is no larger than the cell,
and no finer than zoom 12 (pixels of about 15 m at 40° latitude). Where there is no tile, as over open
sea, a cell has no height and cannot burn; for the slope of the cells beside it, it takes the height of
the nearest cell that has one. Otherwise what can burn is decided by the fuel, not by the height. The
page first checks that the browser reads pictures back unchanged, and uses no heights if it does not.

---

## 7. Fire shape

> **In plain words.** Rothermel gives only the speed of the head of the fire. A fire that starts
> from a point grows into an egg-like shape: fast at the head, slower on the flanks, slowest at the
> back. The standard models describe that shape as an ellipse whose length-to-width ratio grows
> with the wind: nearly round in calm air, long and narrow in strong wind. From the head rate and
> the ellipse, the speed in every direction follows.

### 7.1 Length-to-breadth ratio

Anderson (1983, eq. 17) derived fire shape from Fons' experimental fire shapes, as a function of
midflame wind speed $U$ in mi/h:

$$
L/W = 0.936\,e^{0.1147\,U} + 0.461\,e^{-0.0692\,U} .
$$

The data come from fires burning in pine needle beds without variation in wind direction (Anderson
1983, p. 5). The relationship describes one fire in uniform fuel; over a landscape, differences in
fuel and slope between cells still make the fire irregular. Finney (1998, eq. 13) uses it with wind in
m/s and subtracts 0.397, so that a fire with no wind and no slope is circular ($L/B = 1$). Anderson's fit
itself gives 1.397 at zero wind, so the circle is a modelling choice of Finney (1998), not an
experimental result. Finney also truncates the ratio at 8, the maximum of the empirical data
referenced by Alexander (1985):

$$
L/B = 0.936\,e^{0.2566\,U} + 0.461\,e^{-0.1548\,U} - 0.397, \qquad 1 \le L/B \le 8,
$$

with $U$ the effective midflame wind speed in m/s. The coefficients 0.2566 and 0.1548 are Anderson's
0.1147 and 0.0692 converted from mi/h to m/s (×2.237).

BehavePlus uses a different relationship, $L/W = 1 + 0.25\,U_E$ with $U_E$ in mi/h (Andrews 2018,
Table 26).

**Both modes** use the Finney (1998) form for spatial growth, so that growth matches FlamMap and
FARSITE. Point results reported for comparison with BehavePlus use the BehavePlus form, and say so.

### 7.2 Ellipse dimensions and spread in any direction

With the ignition at the rear focus of the ellipse (Alexander 1985; Finney 1998), the head-to-back
ratio and the ellipse dimensions in rate units are (Finney 1998, eqs. 14–17):

$$
HB = \frac{L/B + \sqrt{(L/B)^2 - 1}}{L/B - \sqrt{(L/B)^2 - 1}},
$$

$$
a = \frac{R_H + R_H/HB}{2\,(L/B)}, \qquad b = \frac{R_H + R_H/HB}{2}, \qquad c = b - \frac{R_H}{HB},
$$

where $a$ is the flanking rate, $b$ the semi-major axis and $c$ the offset of the ignition point from
the centre. The rate of spread along a direction at angle $\gamma$ from the head direction, measured
from the ignition point, is the polar equation of the ellipse from its focus (Andrews 2018, Table 26):

$$
R_\gamma = R_H\,\frac{1 - e}{1 - e\cos\gamma}, \qquad e = \frac{\sqrt{(L/B)^2 - 1}}{L/B},
$$

which gives the backing rate $R_B = R_H(1-e)/(1+e) = R_H/HB$. This is identical to the rate along a
transect obtained from the parametric equations of Finney (2002, eqs. 1–4); the equality is checked
by a test (section 12).

---

## 8. Fire behaviour outputs

> **In plain words.** Besides speed, the model gives the numbers used on the fireline:
> - *fireline intensity*: the heat released each second by each metre of fire front;
> - *flame length*: estimated from fireline intensity;
> - *heat per unit area*: the heat released by each square metre as the front passes.
>
> These differ around the fire. The head is the most intense, the back the least, so Argus reports
> all three parts.

Residence time, heat per unit area, fireline intensity and flame length (Andrews 2018, Table 7):

$$
t_r = 384/\sigma \quad [\text{min}] \qquad \text{(Anderson 1969)},
$$

$$
H_A = I_R\,t_r \quad [\text{Btu/ft}^2], \qquad
I_B = \frac{H_A\,R}{60} \quad [\text{Btu ft}^{-1}\,\text{s}^{-1}] \qquad \text{(Byram 1959; Albini 1976a)},
$$

$$
F_B = 0.45\,I_B^{0.46} \quad [\text{ft}] \qquad \text{(Byram 1959)}.
$$

Intensity varies around the perimeter. The rate of spread normal to the fire front at ellipse
angle $\theta$ is (Finney 2002, eq. 5; Catchpole et al. 1982)

$$
r = \frac{a\,(c\cos\theta + b)}{\sqrt{a^2\cos^2\theta + b^2\sin^2\theta}},
$$

and the fireline intensity there is $I_B = H_A\,r/60$.

**Over a simulated area.** Each burnt cell is given the rate $R_\gamma$ with which the fire entered it, along the last
segment of its fastest path (section 9.1), its fireline intensity $I_B = H_A R_\gamma / 60$, the flame length from
that intensity, and its heat per unit area. For each quantity Argus reports the mean over burnt cells, the 95th
percentile and the maximum; the ignition cell has no value. $R_\gamma$ is the rate along the path, not the rate normal
to the front given above: the two are equal at the head and back, and on the flanks $R_\gamma$ is the higher one. Paths
follow a limited set of directions (section 9.3), so where the direction of maximum spread falls between two of them,
values near the head of a long, narrow fire are too low.

**Map layers.** A run can be drawn by hour of arrival, intensity class, rate of spread, flame length or
heat per unit area. Speed is drawn in the classes 5, 15, 20, 50 and 100 m/min, flame length at 1.4,
2.6 and 3.6 m, and heat per unit area in quarters of the values of that run. These classes serve the
display; they are not thresholds of the spread model. **Major travel paths** follow each cell back
along its fastest path (section 9.1) and draw the steps that lead on to at least 5 % of the burnt
cells; this is a display rule of Argus.

**Intensity classes.** Fireline intensity is sorted into five classes, as in the fire danger interpretation used in
Portugal alongside the FWI classes (Fernandes, n.d.): low (below 500 kW/m), moderate (500 to 2 000), high (2 000 to 4 000), very high
(4 000 to 10 000) and extreme (10 000 and above). A value on a limit belongs to the higher class. Burnt area and edge
length are reported for each class. In forest the intensity includes the canopy burnt (section 8.1).

**Head, flanks and back of a simulated fire.** These are defined on the outer edge at the end of the run. Each piece of
edge faces the side on which the surrounding unburnt cells lie (searched up to four cells away). It belongs to the head
where it faces within 45° of the direction of fastest spread of its cells, to the back where it faces more than 135°
away, and to the flanks otherwise. Each part is described by its length and by the length-weighted mean of the rate,
flame length and intensity of its cells. The parts cross different fuel and slope, so on a real landscape the head is
not necessarily the most intense.

**Edge, size and shape.** The outer edge runs half way between burnt and unburnt cell centres (marching squares);
unburnt patches inside the fire are excluded. On a square grid it is a few percent longer than a smooth line. The
distance run is measured from the ignition cell to the farthest burnt cell. The length is the largest extent of the
burnt area over all directions (tried every 2°) and the width is the extent perpendicular to it. The rate quoted for
each hour is the 95th percentile over the cells first reached in that hour.

### 8.1 Crown fire in forest cells

**Status: used by the simulator in both modes** where fuel comes from the national fuel map or the land cover map (`site/js/crown.js`, `site/js/engine.js`). The page does not yet show the type of crown fire of each cell.

> **In plain words.** Three questions are asked in every forest cell. Is the surface fire strong enough to set the crowns
> alight? If so, are the crowns dense enough, and the fire fast enough, for flames to run from crown to crown? And how
> fast, and how intense, is the fire then? The same questions are asked in pine, eucalypt, oak and every other forest
> type. The answers differ because each type has its own fuel model, crown height and crown density.

#### 8.1.1 Objective

To calculate, for every forest class of the land cover map, whether the crowns burn, the type of crown fire, and the
resulting rate of spread and fireline intensity, starting from the surface fire of the Portuguese fuel model of the cell.

#### 8.1.2 Data

- **Surface fire** (sections 3 to 6): head rate $R_s$ (m/min), fireline intensity $I_s$ (kW/m) and heat per unit area
  $H_A$ (kJ/m²), from the fuel model of the class (section 2.7) and its published wind factor (section 2.4).
- **Stand** (section 2.8): height $H$ (m), crown base height $H_b$ (m) and canopy bulk density $\rho$ (kg/m³).
- **Weather**: 10 m open wind $U_{10}$ (km/h) and dead fine fuel moisture $M_1$ (%).
- **Foliar moisture** $M_f$ (%): 100, the value used by Scott and Reinhardt (2001) in their examples. No value by Portuguese species is used.

#### 8.1.3 Method in Argus mode

**Step 1. Start of crown fire.** The crowns ignite when the surface fire reaches the critical intensity of Van Wagner
(1977, eq. 4), in the form of Finney (1998, eq. 21):

$$I_0 = \left[\,0.010\,H_b\,(460 + 25.9\,M_f)\,\right]^{3/2}$$

If $I_s < I_0$ the fire stays on the surface and nothing changes. The surface rate at which $I_0$ is reached is
$R_0 = 60\,I_0/H_A$.

**Step 2. Type of crown fire.** Flames run from crown to crown only above a critical rate of spread, set by a minimum flow of
canopy fuel into the front of 0.05 kg/m² per second (Van Wagner 1977, eq. 7; Finney 1998, eq. 22):

$$R_{ac} = \frac{3.0}{\rho}$$

The rate compared with it, $R_c$, is that of the fire once in the crowns. In **conifer** classes it is the active crown fire rate of Cruz et
al. (2005, eq. 3):

$$R_c = 11.02\;U_{10}^{\,0.90}\;\rho^{\,0.19}\;e^{-0.17\,M_1}$$

In **eucalypt and other broadleaved** classes $R_c = R_s$. If $R_c \ge R_{ac}$ the crown fire is *active* (the whole canopy
burns); otherwise it is *passive* (single trees or groups burn).

**Step 3. Rate of spread.** A passive crown fire moves at the rate of the surface fire that feeds it (Van Wagner 1977; Finney 1998). An
active one moves at $R_c$, never less than $R_s$:

$$R = \begin{cases} R_s & \text{surface or passive crown fire} \\ \max(R_s, R_c) & \text{active crown fire} \end{cases}$$

**Step 4. Share of the canopy burnt.** For an active crown fire $C = 1$. For a passive one (Van Wagner 1993, as given by
Finney 1998, eqs. 25 and 26):

$$C = 1 - e^{-a\,(R_s - R_0)}, \qquad a = \frac{-\ln 0.1}{0.9\,(R_{ac} - R_0)}$$

Where $R_0 \ge R_{ac}$ the equation has no meaning, and $C = 1$ is used: a fire that reaches $I_0$ is then already past the critical rate. This rule is a choice of Argus.

**Step 5. Fireline intensity.** The canopy adds its fuel, $W = \rho\,(H - H_b)$ (kg/m²), with a heat yield of 18 000 kJ/kg (Scott and
Reinhardt 2001, eq. 22):

$$I = \frac{(H_A + 18\,000\,W\,C)\,R}{60}$$

**Flame length.** An active crown fire has the flame length of Thomas (1963), as given by Rothermel (1991, eq. 3), who found that the equation of Byram
seriously underpredicts the flames of crown fires. In metres, with $I$ in kW/m:

$$L = 0.3048 \times 0.2\left(\frac{I}{3.4615}\right)^{2/3}$$

Surface and passive crown fires keep the equation of Byram (section 8), with the intensity of step 5. Using it for passive crown fires is a choice of Argus.

**Slope.** The equation of Cruz et al. has no slope term; the authors suggest an equivalent wind. The slope is
converted to wind with the coefficients of fuel model 10 and a wind factor of 0.4, those of Finney (1998) for the direction of crown
fires. Joining the two is a choice of Argus. 

**Direction and shape.** The tests are applied with the rate and intensity of each spread direction, as
Finney (1998) does, so the flanks and the back can stay on the surface while the head is in the crowns. The crown fire has an ellipse of its own (Finney 1998): its
direction is that of fuel model 10 with a wind factor of 0.4, and its length-to-breadth ratio (section 7.1) is that of half the open wind at 6.1 m added, as a vector, to the wind
equivalent to the slope for the surface fuel. In a given direction $R_c$ is the head rate reduced by that ellipse. In eucalypt and other broadleaved classes the ellipse of the surface fire is kept.

**Growth.** The travel time of a step (section 9.1) uses the rate $R$ of each cell crossed. Every cell is tested by itself: a crown fire that enters a stand where the surface fire is
too weak to set the crowns alight goes back to the surface.

#### 8.1.4 Reference mode: the FARSITE and FlamMap method

FARSITE uses one method for all trees, with no distinction between conifers and broadleaved species (Finney 1998). FlamMap offers a choice between
that method and the one of Scott and Reinhardt (2001) (FlamMap 6 help, technical documentation of crown fire). **Reference mode
uses the method of Finney (1998).** Steps 1, 4 and 5, the flame length and the ellipse are those of section 8.1.3, and passive crown fire also moves at the surface rate. Three things differ from Argus mode.

**Wind under the trees.** The wind factor of the surface fire is the sheltered form of section 5.2, from the canopy cover and height of the stand. The
published factor of the fuel model is not used.

**Rate in the crowns, all species.** The maximum rate is that of Rothermel (1991), where $R_{10}$ is the surface rate of US fuel model 10 with
a wind factor of 0.4 (Finney 1998, eq. 24):

$$R_{\max} = 3.34\,R_{10}\,E$$

$E$ is the rate in the direction considered divided by the head rate, from the ellipse.

**Actual rate and type.** The actual rate rises with the share of canopy burnt $C$ of step 4 (Finney 1998, eq. 23):

$$R_c = R_s + C\,(R_{\max} - R_s)$$

The crown fire is active if $R_c \ge R_{ac}$, and then $R = R_c$; otherwise it is passive, and $R = R_s$.

**The other FlamMap option.** In Scott and Reinhardt (2001), $C$ rises linearly from the start of crown fire to 1 at the
surface rate $R_{sa}$ reached in the wind that makes $R_{\max} = R_{ac}$, and passive crown fires also speed up:

$$C = \frac{R_s - R_0}{R_{sa} - R_0}, \qquad R = R_s + C\,(R_{\max} - R_s)$$

The result therefore depends on the option chosen, and any comparison with a FlamMap run must state it (Table 8.1-4).

#### 8.1.5 Why these equations in Argus mode

**Table 8.1-1.** Basis of the method by forest type.

| Forest type | Fuel model | Start and type | Rate in the crowns | Strength of the evidence |
|---|---|---|---|---|
| Maritime pine, stone pine, other conifers | M-PIN | Van Wagner (1977), from conifer fires | Cruz et al. (2005) | Best: conifer fires, though in boreal species |
| Eucalypt | M-EUC | Same equations, outside the forests they came from | Rate of M-EUC | Medium: M-EUC was adjusted to a eucalypt fire model |
| Cork oak, holm oak | M-ESC | Same equations, outside the forests they came from | Rate of M-ESC | Weak: no crown fire data found |
| Other oaks, chestnut, other broadleaved | M-CAD | Same equations, outside the forests they came from | Rate of M-CAD | Weak: no crown fire data found |
| Acacia | V-MAa | Same equations, outside the forests they came from; estimated stand | Rate of V-MAa | Weak: V-MAa describes shrubs and young acacia, so part of the leaves may be counted twice |
| Carob | F-FOL | Same equations; stand of holm oak | Rate of F-FOL | Weak: no crown fire data found |

- **Conifers: Cruz et al. (2005), not Rothermel (1991).** On 24 experimental active crown fires the mean absolute error of the
  Rothermel correlation was 66%, and on 10 independent ones 84%, always too slow; that of Cruz et al. on the same independent fires was 26%
  (Cruz et al. 2005, Table 4). Their separate equation for passive crown fires is not used: its error was 177%.
- **Eucalypt: the rate of the fuel model.** No experimental fires were available to adjust the Portuguese eucalypt models, so their parameters
  were set to reproduce the rates of the Australian VESTA model for dry eucalypt forest (Fernandes et al. 2011; Gould et al.
  2007). Adding a conifer crown rate on top would have no basis.
- **Oaks, chestnut and other broadleaved trees: the density decides.** Their canopies hold little leaf mass, so $R_{ac}$ is 103 m/min or more. Crowns can burn, but
  the fire does not run through them.

#### 8.1.6 Checks and results

The equations were checked against published examples before use.

**Table 8.1-2.** Published examples recalculated.

| Quantity | Conditions | Published | Recalculated |
|---|---|---|---|
| $I_0$ (kW/m) | $H_b$ 3 m, $M_f$ 100% (Scott and Reinhardt 2001) | 875 | 875 |
| $R_{ac}$ (m/min) | $\rho$ 0.20 | 15.0 | 15.0 |
| $R_c$ (m/min) | $U_{10}$ 50, $M_1$ 4, $\rho$ 0.20 (Cruz et al. 2005) | 137 | 139 |
| $R_c$ (m/min) | $U_{10}$ 75, $M_1$ 4, $\rho$ 0.20 | 196 | 200 |
| $R_c$ (m/min) | $U_{10}$ 74, $M_1$ 9, $\rho$ 0.05 | 63.2 | 65.0 |
| $I_0$ (kW/m) | $H_b$ 1.5 m, $M_f$ 100% (Scott and Reinhardt 2001) | 309 | 309 |
| $I_0$ (kW/m) | $H_b$ 0.9 m, $M_f$ 100% (Scott and Reinhardt 2001) | 144 | 144 |
| $3.34\,R_{10}$ (m/min) | 6.1 m wind 40 km/h, slope 0.2, dead 5, 6, 8%, live 117% (Scott and Reinhardt 2001) | 23.1 | 23.1 |
| $3.34\,R_{10}$ (m/min) | As above, dead 8, 9, 10% | 20.4 | 20.4 |

The small excess in $R_c$ (up to 3%) is consistent with the rounding of the printed coefficients. The tests of the code repeat these
examples, and recalculate every row of Table 8.1-3 and of the Finney columns of Table 8.1-4. The flame length agrees with Table 4 of Rothermel (1991) within 0.5%.

**In the simulator.** On a level, uniform pine forest the arrival time at the head equals the distance divided by the crown fire rate, and at the back the distance divided by the surface
rate. Where the crown fire is passive, arrival times are identical to those of a run without crown fire. On a grid of 299 × 299 cells of hilly ground covered by maritime pine, 12 hours of
wind of 30 to 34 km/h burnt 2.3 times the area of the surface fire alone in Argus mode and the same area in Reference mode.

**Table 8.1-3.** The Argus mode method applied to the typical stands of section 2.8: level ground, 10 m wind of 40 km/h, dead fuel moisture 7, 8 and 8% (1-h,
10-h, 100-h), live fuel 85%, August. The last two columns are the 10 m winds at which the crowns start to burn and at which the crown fire becomes active.

| Forest type | $I_0$ (kW/m) | $R_{ac}$ (m/min) | Type | $R_s$ (m/min) | $R$ (m/min) | $I_s$ (kW/m) | $I$ (kW/m) | Start (km/h) | Active (km/h) |
|---|---|---|---|---|---|---|---|---|---|
| Maritime pine | 1151 | 41 | active | 10.4 | 56.4 | 4320 | 32 702 | 14 | 29 |
| Stone pine | 875 | 43 | active | 10.4 | 55.9 | 4320 | 29 480 | 11 | 30 |
| Other conifers | 588 | 130 | passive | 10.4 | 10.4 | 4320 | 4413 | 7 | over 120 |
| Eucalypt | 2055 | 41 | passive | 13.8 | 13.8 | 5994 | 7273 | 16 | 97 |
| Cork oak | 476 | 273 | passive | 8.1 | 8.1 | 2921 | 2928 | 8 | over 120 |
| Holm oak | 341 | 111 | passive | 8.1 | 8.1 | 2921 | 2968 | 5 | over 120 |
| Other oaks | 588 | 103 | passive | 9.6 | 9.6 | 3256 | 3355 | 9 | over 120 |
| Chestnut | 747 | 158 | passive | 9.6 | 9.6 | 3256 | 3308 | 12 | over 120 |
| Other broadleaved | 832 | 176 | passive | 9.6 | 9.6 | 3256 | 3316 | 13 | over 120 |
| Acacia | 832 | 15 | active | 31.2 | 31.2 | 25 081 | 30 704 | 1 | 22 |
| Carob | 341 | 111 | surface | 2.6 | 2.6 | 333 | 333 | 41 | over 120 |

Active crown fire in maritime pine reaches 56 m/min, 3.4 km/h. A straight line fitted to observed conifer wildfires gives 0.084 times the wind speed,
also 3.4 km/h (Cruz and Alexander 2019).

**Table 8.1-4.** The methods of FARSITE and FlamMap on the same stands and weather as Table 8.1-3. Cover is that of
section 2.8. Rates in m/min; the last two columns are the 10 m winds (km/h) at which the crown fire becomes active.

| Forest type | Cover (%) | $R_s$ | $R$, Finney (1998) | $R$, Scott and Reinhardt (2001) | Active, Finney | Active, Scott and Reinhardt |
|---|---|---|---|---|---|---|
| Maritime pine | 38 | 6.0 | 6.0 | 11.7 | 85 | 65 |
| Stone pine | 36 | 6.6 | 6.6 | 12.6 | 84 | 67 |
| Other conifers | 48 | 5.3 | 5.3 | 7.4 | over 120 | over 120 |
| Eucalypt | 34 | 8.4 | 8.4 | 12.9 | 79 | 65 |
| Cork oak | 28 | 6.5 | 6.5 | 7.5 | over 120 | over 120 |
| Holm oak | 33 | 5.9 | 5.9 | 8.7 | over 120 | over 120 |
| Other oaks | 49 | 5.1 | 5.1 | 7.7 | over 120 | over 120 |
| Chestnut | 54 | 4.6 | 4.6 | 6.0 | over 120 | over 120 |
| Other broadleaved | 77 | 3.4 | 3.4 | 4.3 | over 120 | over 120 |
| Acacia | 60 | 8.2 | 17.5 | 21.1 | 38 | 32 |
| Carob | 33 | 1.9 | 1.9 | 1.9 | over 120 | over 120 |

At 40 km/h acacia is an active crown fire with both methods, carob stays on the surface, and every other type is a passive crown fire. In maritime pine, Argus mode gives an active crown fire at 56.4 m/min and
Reference mode a passive one at 6.0 m/min. The difference comes from the wind under the trees and from the crown fire rate.

**Effect of the wind under the trees in Reference mode.** The surface rate $R_s$ of Table 8.1-4 is the one the simulator gives in Reference mode. With the wind of open ground it would be 22.0 m/min in
maritime pine instead of 6.0, 29.1 in eucalypt instead of 8.4, and 16.6 in cork oak instead of 6.5.

#### 8.1.7 Limitations

- The rate in conifers **jumps** when the active threshold is passed, in the example from 10 to 56 m/min. Finney (1998) accepts the same jump.
- The fires behind the equation of Cruz et al. had canopy densities of 0.12 to 0.48 kg/m³, wind of 5 to 32 km/h and
  fuel moisture of 7 to 12%, on level ground. The typical Portuguese pine stands (0.070 and 0.073 kg/m³), stronger wind and drier fuel are outside that range.
- Fernandes (2009) found that the structure of a stand (height, density, crown base) explains its fire hazard better than its species. With typical stands, the result says only what an average stand would do. Dense pine becomes active in less wind: 16 km/h
  for the mean stand of Gómez-Vázquez et al. (2012), 0.139 kg/m³, against 29 km/h above.
- The stand is the average one of each forest type. The page does not know the height or density of the real trees.
- Table 8.1-1 pairs each forest type with its own fuel model. The national fuel map (section 2.7.1) gives shrub models to open stands and to some burnt ones, and those cells keep the
  average stand of their class unless they are conifers marked as without trees. Shrubs burn with more intensity than litter, so crown fire can start more easily there and, in conifers,
  run through an average stand where the real one is open. This combination was not tested.
- The constant of $I_0$ rests on one set of fires in a red pine plantation.
- Canopy fuel is leaves only. The oils and hanging bark of eucalypts, and burning embers, are not represented.
- Crown fires driven by their own smoke column, instead of the wind, are not covered.

---

## 9. Fire growth: minimum travel time

> **In plain words.** To spread a fire over a real map, Argus divides the landscape into square
> cells, each with its own fuel, slope and weather, and so its own ellipse of spread. It then asks,
> for every cell: what is the fastest route by which fire can get here from the ignition? The time
> along that route is the fire's arrival time at the cell. Drawing lines of equal arrival time gives
> the fire perimeter hour by hour. This is the method FlamMap uses; satnav route-finding works the
> same way, with fire speed in place of road speed.

### 9.1 Method

Finney (2002) showed that fire growth under constant conditions can be computed as the minimum time
for fire to travel between nodes of a lattice, and that the resulting perimeters are essentially
identical to those of perimeter expansion (FARSITE). Each landscape cell holds its precomputed
behaviour: head rate, direction of maximum spread and ellipse dimensions. The time for fire to travel
along a straight segment is the sum, over the cells the segment crosses, of the length in each cell
divided by the rate in that direction in that cell:

$$
\Delta t = \sum_k \frac{\ell_k}{R_{\gamma,k}\,\cos\chi_k},
$$

where $\ell_k$ is the horizontal length of the segment inside cell $k$, $R_{\gamma,k}$ the rate of
spread in cell $k$ along the segment direction (section 7.2), and $\chi_k$ the slope angle of cell $k$
along the direction of travel:

$$
\tan\chi_k = \tan\varphi_k\,\cos(\psi - \lambda_k),
$$

where $\varphi_k$ is the maximum slope angle of cell $k$ (section 6.2), $\lambda_k$ its upslope
direction and $\psi$ the direction of the segment, both as compass bearings. $\chi_k$ is negative
when the segment goes downhill, but $\cos\chi_k = 1/\sqrt{1 + \tan^2\chi_k}$ is always positive.
The slope factor of Rothermel's model (section 3.8) uses the maximum slope $\varphi_k$ and acts
upslope; the wind–slope combination of section 6 gives the rate in each direction. Dividing by
$\cos\chi_k$ converts horizontal distance to distance along the ground, on which the ellipse is
defined (Finney 2002, p. 1421). The arrival time at each node is the smallest cumulative travel time
over all paths from the ignition.

There is no upper limit on slope: a near-vertical cell has a large $\tan\varphi_k$ and a long ground
distance, and Rothermel's slope factor grows with $\tan^2\varphi_k$. No published ceiling for cliffs
is known to the authors; none is applied. No published model describes fire spread on a wall, so the
rates a model gives on slopes steeper than about 70° (a rise of three over one) are formal
extrapolations of the equations, not predictions. Read them as "the fire crosses at once". In Argus
mode the rate cap of section 5.3 limits them, but they stay far above any rate seen in reality.

FlamMap computes travel times between cell corners, on a lattice whose spacing the user chooses
independently of the input data (Finney 2006, p. 215). Argus places nodes at cell centres, with the
spacing of the input grid (section 10, C2).

### 9.2 Non-burnable cells

Because travel time is summed cell by cell along the segment, a segment that crosses a non-burnable
cell (road, water, rock, firebreak) has infinite travel time. Fire therefore cannot step over a
non-burnable cell, however narrow, without a spotting model. This is tested explicitly (section 12).

The cells crossed by each step, and the length $\ell_k$ in each, follow exactly from the geometry
of a straight line between cell centres:

| Step | Cells crossed | Length in each |
|---|---|---|
| One cell along a row or column | start, end | half the step in each |
| One cell diagonally | start, end; the line passes through the corner shared with the two side cells | half in each of start and end, none in the side cells |
| Knight's move (two along, one across) | start, the two cells between, end | a quarter of the step in each of the four |
| Three along, one across | start, the two cells between, end | 1/6, 1/3, 1/3 and 1/6 of the step |
| Three along, two across | start, four cells between, end | 1/6, 1/12, 1/4, 1/4, 1/12 and 1/6 of the step |

The lengths follow from clipping the line against each cell; the engine computes them in this way for every step. A step is blocked if any cell crossed cannot burn. A diagonal step is also blocked when **both** side
cells cannot burn, so that a diagonal line of non-burnable cells touching at their corners holds
fire. It is not blocked by a single non-burnable side cell. This corner rule is a choice made for
Argus; it is needed because the exact line touches the two side cells only at a point.

### 9.3 Search

Arrival times are found with Dijkstra's shortest-path algorithm over a 32-neighbour stencil: the eight
adjacent cells, the eight cells reached by one-by-two steps, and the sixteen reached by three-by-one and
three-by-two steps. The directions are at most 18.4° apart. A 16-neighbour stencil (without the
three-by steps, at most 26.6° apart) can be chosen instead; it takes about half the time. Finney (2002)
places no restriction on path direction or length; the stencil is a concession to computation in a
browser (section 10, C1).

### 9.4 Weather during the run

In **Reference mode** weather and moisture are constant during a run, as in FlamMap minimum travel
time. In **Argus mode** they change hour by hour, also within a segment. With $R_h$ the rate of spread in the direction of the segment
in hour $h$ and $L$ its length on the slope, the fire that leaves at the time $t$ arrives at the time $t'$ for which

$$\int_{t}^{t'} R_{h(\tau)}\,d\tau = L$$

taken in turn over the cells the segment crosses (9.1). Where the fuel is too damp to burn $R_h = 0$: the fire waits there and goes on in the first hour in which it can burn. How long a fire can smoulder
before it goes out is not modelled. The build-up of section 9.6 counts from the ignition, damp hours included. Since the rate depends on the hour and not on when the segment began, a fire that leaves later never arrives earlier,
as the minimum travel time search requires.

**Table 9.4-1.** Burnt area (ha) at the end of each hour: flat ground, fuel model GR4, wind 5 km/h, cells of 30 m, and dead fuel too damp to burn in hours 4 to 7.

| Hour | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Conditions of the hour in which the segment begins, for its whole length | 0 | 1 | 2 | 4 | 6 | 7 | 8 | 9 | 10 | 12 |
| Conditions of each hour (used) | 0 | 1 | 2 | 2 | 2 | 2 | 2 | 4 | 6 | 8 |

On the 13 real fires of section 12.4 the burnt area after 24 hours is 0.4 to 5.4% smaller than with the conditions of the first hour kept for the whole segment.

**Check.** In steady weather, cutting the segments at the hours changes no arrival time. Nothing burns in hours that are too damp, and a segment that crosses into another hour takes the speed of each (`tests/hour-steps.test.mjs`).

**Entered wind.** The user can replace the forecast wind by one speed (0 to 150 km/h at 10 m) and one direction (16 compass points), held for the whole run and the whole
area in both modes. Dead fuel moisture calculated from the weather does not depend on it, and the Fire Weather Index keeps the forecast wind.

**Which forecast drives the run.** The hourly wind (speed and direction at 10 m), temperature and relative
humidity come from one weather model of the user's choice, through the Open-Meteo Forecast API: DWD ICON
(default), ECMWF IFS 0.25° or NCEP GFS. The same request brings the hourly rain and cloud cover and the five days before today, which the
fuel moisture needs (4.5). The run never blends models. The Fire Weather Index shown with the results is
calculated from the same model.

The API's own default, "best match", is a rule by location (not an average of models): regional models are
used where they exist and the global models fill the rest. Where it applies is not published point by point, so it
was tested. On 22 December 2026, at four places in mainland Portugal (Viana do Castelo, Bragança, Faro and
Mértola) over 10 days, best match gave the same temperature, wind speed, wind direction and humidity as DWD ICON in
130 of 133 hours (ICON EU, the first 5 to 6 days) and 178 of 181 hours (ICON seamless, to about 7.5 days) at each
place, and almost never the same as ECMWF IFS, GFS or ARPEGE; AROME France HD returned no data there. ICON is
therefore the default and "best match" is not offered, because in Portugal it would be the same choice under
another name. The test is one forecast run in one month and says nothing about other regions.

The models differ enough to matter. For one point north of Lisbon at 16:00 UTC on 22 December 2026, ICON, ECMWF IFS
and GFS gave 12.6, 13.2 and 12.7 °C, wind of 20.8, 24.9 and 30.1 km/h from about 343°, and humidity of 80, 70 and
76 %. The weather panel (see [WEATHER.md](WEATHER.md)) shows the models side by side.

### 9.5 The area simulated

> **In plain words.** The simulation starts on a square around the ignition. If the fire reaches a side of it, the
> run is repeated on a larger area until the whole fire fits. A fire cut off by the edge of the area is never shown.

The first area is a square centred on the ignition: 6 km wide for 3 h (cells of 25 m), 12 km for 6 h (40 m), 21 km for
12 h (70 m) and 36 km for 24 h (120 m). After the search, the earliest arrival time $t_s$ on each side $s$ of the grid is
read. Where the fire reached a side, the distance $d_s$ from the ignition to that side becomes

$$d_s' = d_s \cdot \min\left(4,\ \max\left(1.5,\ 1.3\,\frac{t_{run}}{t_s}\right)\right)$$

and the run is repeated from the ignition; the other sides stay. This continues until no side is reached. In a
comparison both modes are repeated on the same area. No side is moved more than two cells beyond the box of the region.

- **Cell size.** It is kept while the grid has at most 700 000 cells and 1199 cells a side (360 000 and 799 on a narrow screen).
  Beyond that the cells are enlarged to cover the same ground, which generalises land cover and terrain. The same is done, by
  half, when a run uses up its time budget.
- **Check.** On uniform fuel, a fire that starts on too small a grid ends with the same burnt cells and arrival times as on
  a grid that is large enough from the start (`tests/area.test.mjs`).
- **Limit.** The land cover map ends at the border and at the coast. Ground outside it does not burn, so a fire stops at the border with Spain.

### 9.6 Build-up of a new fire (Argus mode)

> **In plain words.** A fire that has just started from a point is slower than the same fire half an hour later. In Argus mode the
> speed grows to 90 % of its full value in the first 20 minutes. After that the fire stays about 9 minutes behind one that had its full speed from the start.

**Method.** With constant conditions, the rate $R_t$ of a fire $t$ minutes after its ignition at a point is (McAlpine and Wakimoto 1991 and Forestry
Canada Fire Danger Group 1992, as given by Finney 1998, eqs. 29 and 31)

$$R_t = R\,g(t), \qquad g(t) = 1 - e^{-a t}, \qquad D(t) = R\,s(t), \qquad s(t) = t - \frac{g(t)}{a}$$

where $R$ is the full (equilibrium) rate, $D$ the distance covered and $a$ = 0.115 min⁻¹ for a fire from a point. $s$ is the time a fire at full speed
would need for the same distance. As $g$ depends only on the time since the ignition, it is the same for the whole fire, and the search of section 9.3 stays exact: with $s_0 = s(t_0)$
at the start of a step and $\Delta t$ the travel time at full speed (9.1), the step ends at the time $t$ for which $s(t) = s_0 + \Delta t$ (found by Newton's method).

**Behaviour.** The rate of spread and the fireline intensity at arrival are multiplied by $g$; flame length follows from the intensity.

**Crown fire.** The surface intensity $I_s$ and the crown rate $R_c$ grow with the same share, so in a given direction a crown fire that would be active at
full speed starts to carry the fire when

$$g(t) = \max\left(\frac{I_0}{I_s},\ \frac{R_{ac}}{R_c}\right)$$

(symbols of section 8.1; in broadleaved forest $R_c$ is the surface rate). Before that moment the fire moves at the rate of the surface fire. The change is placed at that moment, also inside a cell.

**Choices.**

- **One value for all fuels.** 0.115 min⁻¹ was suggested for Canadian timber (Finney 1998, p. 12). The Canadian system uses the same value for grass, and a lower one, dependent on the
  share of the crowns burnt, in closed conifer stands (`cffdrs`, function `distance_at_time`). That second form is not used, because the share is not calculated in Argus mode where a crown fire is active.
- **No measured value for Portuguese fuels was found.** The shrubland experiments of Fernandes (2001) were lit as lines of 10 to 100 m, which gives no build-up time for a point. In shrubland, fires from lines shorter than 50 m
  spread clearly more slowly than expected (Anderson et al. 2015).
- **Only the start.** A grown fire that meets a faster fuel or a stronger wind takes the new rate at once. FARSITE lets each part of the front build up again.
- **Reference mode** has no build-up, as minimum travel time in FlamMap.

**Effect.** For constant conditions the burnt area is multiplied by $(s(t)/t)^2$.

*Table 9.6-1. Change in burnt area for other build-up times, constant conditions, uniform fuel.*

| Time to 90 % of full speed | 1 h | 3 h | 6 h |
|---|---|---|---|
| 5 min | −7 % | −2 % | −1 % |
| 10 min | −14 % | −5 % | −2 % |
| 20 min (used) | −27 % | −9 % | −5 % |

*Table 9.6-2. Burnt area of a fire in the Sintra hills (maritime pine, shrubland; dead fuel moisture 6, 7 and 8 %), with and without build-up.*

| Wind | Duration | Without (ha) | With (ha) | Change |
|---|---|---|---|---|
| 25 km/h | 3 h | 283 | 240 | −15 % |
| 25 km/h | 6 h | 782 | 749 | −4 % |
| 25 km/h | 12 h | 1817 | 1792 | −1 % |
| 40 km/h | 6 h | 1694 | 1664 | −2 % |

At 3 h the change is larger than in Table 9.6-1, because crown fire also starts later.

**Check.** On uniform fuel every cell burns at the time the equations give from the run without build-up, and crown fire starts at the calculated minute (`tests/build-up.test.mjs`).

### 9.7 Quiet hours set by the user (Argus mode)

> **In plain words.** Many fires go quiet in the evening or at night. The equations slow the fire down when the air is damp and calm, but seldom stop it.
> The user can therefore choose hours in which the fire waits. It goes on afterwards. Nothing is assumed when no hours are chosen.

**Reason.** Low rates of spread added up over a whole night give too much growth. The help of FlamMap 6 gives this as the reason for the burn periods of FARSITE: the models "are not sensitive enough" to mild conditions to give no spread. Quiet hours are the
opposite list: the hours without spread instead of those with it.

**Method.** The user enters two whole hours of the day in mainland Portugal, from $h_1$ up to but not including $h_2$; they can go past midnight. Let $b(t)$ be the minutes up to $t$ that are not in a quiet hour. In a quiet hour the
rate of section 9.4 is zero, so a step begun before the pause is finished after it. With the build-up of section 9.6, $b(t)$ takes the place of the time since the ignition.

**Choices.**

- **No hours are suggested.** No published hours for Portugal were found.
- **The whole fire waits.** Quiet valleys under ridges that still burn are not represented.
- **Weather and moisture go on** during the pause. A step that spans it goes on with the conditions of the hours after it.
- **Reference mode has none**, because its weather is constant. A run that lies wholly in quiet hours is refused.

**Effect on real fires.** The 13 fires of section 12.4 were run again without spread from 22:00 to 08:00, the same hours for all. The mean overlap at about 24 hours rose from 0.14 to 0.20, and at the final size it fell from 0.32 to 0.31.
One set of hours does not fit every fire.

**Check.** In constant weather every cell burns at the time of the run without a pause, later by the length of the pause where the fire arrives after it, and no cell burns during it (`tests/quiet-hours.test.mjs`).

---

## 10. Concessions for computation in a browser

> **In plain words.** A browser on a phone has far less computing power than a desktop running
> FlamMap. The shortcuts below change *how* the numbers are computed, never *which* physics is
> used. Each shortcut is listed with its effect and with how that effect is measured.

Each concession below changes the numerical method, not the physics, and its effect is measured.

| # | Concession | Reference systems | Effect and how it is measured |
|---|---|---|---|
| C1 | 32-neighbour stencil (16 selectable) | FlamMap: unrestricted transects (Finney 2002) | Spread directions are limited to 32, at most 18.4° apart (16 and 26.6° with the smaller stencil). Shape error is measured against the analytic ellipse on a uniform landscape (12.2): about half that of 16 steps, and still large for very narrow ellipses. |
| C2 | Nodes at cell centres, spaced as the input grid; one fuel, slope and aspect value per cell | FlamMap MTT: nodes at cell corners, spacing chosen by the user (Finney 2006) | Results depend on cell size, which is stated with every result. Compared with FlamMap at the same resolution. |
| C3 | Weather and moisture constant within each hour (Argus mode; 9.4) | FARSITE: continuous time steps; FlamMap MTT: constant conditions | Conditions change in steps at the full hour. Segments that cross an hour take the speed of each hour. |
| C4 | Wind–slope angle in the horizontal plane | FARSITE: surface plane | Differs only where wind direction and aspect are not aligned on steep slopes. Compared with FlamMap runs on real terrain. |
| C5 | Hard limits on grid size, duration and run time | — | Runs that hit a limit stop and say so; no partial result is shown as complete. |
| C6 | Terrain at the grid border: one-sided differences; grids in degrees converted to metres before slope and aspect | `gdaldem` leaves border cells empty, or computes them by another rule (`-compute_edges`) | Affects only the outer ring of cells. A tilted plane is exact everywhere; on one real 30 m tile the border cells differ from `gdaldem -compute_edges` by up to 6° in slope and 18° in aspect (section 12.1). |

---

## 11. Reference mode and Argus mode

> **In plain words.** This table is the summary of the whole document: what each mode does, and
> where the Argus choice comes from. If a result looks surprising, press Compare: the difference
> between the two runs is the effect of everything in which the modes differ.

| Element | Reference mode | Argus mode | Source of the Argus choice |
|---|---|---|---|
| Surface spread | Rothermel (1972) + Albini (1976a) | Same | — |
| Fuel models | Standard 53; regional sets (Portugal: reference document, or simulation-file variant for comparisons) | Same | — |
| Herbaceous curing transfer (dynamic models) | $T = (1.2 - M)/0.9$, not the rounded printed form | Same | Scott and Burgan (2005) end points; BehavePlus 7.1.4 run (2.3) |
| 10 m → 20 ft wind | ÷ 1.15 | Same | — |
| Wind adjustment factor | FARSITE/FlamMap rule, with the typical stand of each forest class (2.8) | BehavePlus rule (sheltered only if $f_c > 0.05$); Portuguese models: published factors | Andrews (2012, p. 32); Fernandes and Loureiro (2025) |
| Crown fire (8.1) | Finney (1998): one method for all trees, rate of Rothermel (1991) | Rate of Cruz et al. (2005) in conifers, of the fuel model in other forests | Van Wagner (1977); Cruz et al. (2005); Fernandes and Loureiro (2025) |
| Wind limit | Not imposed (as BehavePlus 7) | Not imposed; head rate capped, $R_H \le U_E$ | Andrews et al. (2013) |
| Wind–slope | Vector addition; direction of maximum spread is the full angle of the resultant (beyond 90° from upslope when a downslope wind wins) | Same | Finney (1998); Rothermel (1983) |
| Slope and aspect | 3×3 weighted difference of the elevation grid (6.2) | Same | Horn (1981) |
| Travel time over the grid | Sum over the cells crossed, each with its own behaviour and slope along the step; no upper limit on slope | Same | Finney (2002) |
| Speed of a new fire | Full from the first moment | Builds up, 90 % after 20 minutes (9.6) | McAlpine and Wakimoto (1991); Finney (1998) |
| Quiet hours | None | None, unless the user sets them (9.7) | Burn periods of FARSITE (FlamMap 6 help) |
| Fire shape | Finney (1998), capped at 8 | Same | — |
| Dead fuel moisture | Entered, or table estimate at ignition time, constant | Estimate per cell and hour: tables with rain term in forest, giving way to the FFMC in damp air; MK5 in shrubland and grassland | Origin of each part: Table 4.7-10 |
| Live woody moisture | Scenario or entered | Estimate from the Drought Code, scenario or entered | 4.4, fitted on data of Yebra et al. (2024) and Viegas et al. (2025) |
| Weather in time | Constant during the run | Hourly | — |
| Uncertainty | One deterministic run | Same; ensemble over forecast members planned (11.1) | — |
| Label in results | "Reference mode" | "Argus mode" | — |
| Model details (opened from the results) | Equations and options used | Same, plus each change from Reference mode used in the run, with its source | — |

**Comparison of the two modes.** Compare runs both modes for the same starting point, start time, duration, terrain, land cover, live fuel
moisture and forecast. Dead fuel moisture entered by the user applies to both; otherwise each mode makes its own estimate, and so it is for live shrubs when live moisture is taken from the weather (4.4). For a quantity $q$
(burnt area, length of the edge, rate of spread, flame length, intensity), the difference is given relative to Reference mode:

$$\Delta q = 100\,\frac{q_A - q_R}{q_R}$$

It is not given when $q_R$ is zero. The ground in common is the area burnt in both runs divided by the area burnt in at least one, because
two fires of equal area may lie on different ground:

$$s = \frac{|A \cap R|}{|A \cup R|}$$

where $A$ and $R$ are the sets of cells burnt at the end of each run. The comparison shows the combined effect of the rows of the table above in
which the modes differ, not the effect of any one of them, and it does not show which run is closer to a real fire.

### 11.1 Ensembles and conditional burn probability (Argus mode)

**Status: planned.** This section describes the method; no run uses it yet.

Forecast uncertainty is to be represented by running the deterministic model once for each member of an
ensemble weather forecast, where the data source provides one. Each member supplies its own wind,
temperature and humidity, and therefore its own estimated moisture. No random perturbations are
added to inputs or results unless their distribution comes from a published source.

For each cell, the **conditional burn probability** is the fraction of members in which fire reaches
the cell within the simulated duration, given the ignition. The term follows FlamMap. There, burn
probabilities from many random ignitions are "properly interpreted as conditional probabilities",
because they assume that a large fire occurs (Finney 2006, p. 216). In Argus the condition is
narrower: one given ignition, and the weather of the forecast members. Burnt area is reported as the 10th
percentile, median and 90th percentile across members. The area simulated must hold the whole fire of every
member (section 9.5).

---

## 12. Verification

> **In plain words.** A model in code is only as good as the proof that the code does what the
> papers say. Argus checks itself in three ways:
> 1. against worked examples and tables printed in the original reports;
> 2. against mathematical properties the method must have (for example, a one-cell firebreak must
>    stop the fire);
> 3. against BehavePlus and FlamMap, run with the same inputs.
>
> The checks run automatically every time the code changes.

### 12.1 Tests against published values

Each table gives the test, the published or expected value, how closely Argus agrees, and the source.
The inputs of every test are in the `tests/` folder of the repository.

**Fuel models**

| Test | Published or expected value | Agreement | Source |
|---|---|---|---|
| Characteristic surface-area-to-volume ratio, bulk density and relative packing ratio, models 1–13 | Values of Table 8a | Matches the printed values | Andrews (2018, p. 31) |
| Same for the 40 Scott and Burgan models | Values of Tables 8b–8c | Matches the printed values | Andrews (2018) |
| GR1 characteristic surface-area-to-volume ratio and bulk density | 2,054 ft⁻¹ and 0.05 lb/ft³ | Matches | Andrews (2018, Table 8b) |
| Portuguese models: values in the code against the reference table, after unit conversion | Every value of Fernandes and Loureiro (2025, p. 4) | Every value recovered | Fernandes and Loureiro (2025) |
| Portuguese variant: values in the code against the BehavePlus files | Every value in the files | Every value recovered | Fernandes (2025) |

**Rate of spread and fire behaviour at a point**

| Test | Published or expected value | Agreement | Source |
|---|---|---|---|
| GR1, 8% dead, 100% live moisture, no slope, 9 mi/h midflame wind | 8.2 ft/min without wind limit (0.7 ft/min with it; limit value 1.6 mi/h, not applied) | Argus 8.17 ft/min; limit value 1.63 mi/h | Andrews (2018, p. 83) |
| Same case in BehavePlus 7.1.4 (20 ft wind 9 mi/h, wind adjustment factor 1, 8 h) | Spread distance 59.5 ch, i.e. 8.17–8.19 ft/min | Argus is 0.1% below the lower bound of that rounding range | BehavePlus 7.1.4 |
| 13 cases: Anderson (1982) and Scott and Burgan (2005) fuel models; flat and sloping ground, wind blowing upslope; one case above the moisture of extinction | Rate of spread, fireline intensity and flame length printed by BehavePlus | Rate within 1% (0.01 ft/min); intensity within 2% (1 Btu/ft/s); flame length within 0.55 ft (BehavePlus prints whole feet) | BehavePlus 7.1.5 runs, inputs in `tests/fixtures/behaveplus-golden.json` |
| Wind blowing downslope: strong wind; weak wind on a steep slope; opposing rates | Strong wind runs the fire downhill (180° from upslope); weak wind on a steep slope runs it uphill; the head rate rises by the difference of the wind and slope increments | Matches | Rothermel (1983, chapter IV); Finney (1998) |

**Fuel moisture**

| Test | Published or expected value | Agreement | Source |
|---|---|---|---|
| Daytime 1-h moisture: 80 °F, 20% RH, 35% north slope, exposed, August, 13:00 | 6%; 4% at 1200 ft lower on an east slope; 7% if shaded | Matches | Rothermel (1983, p. 20) |
| Nighttime 1-h moisture: 60 °F, 50% RH, north aspect, 23:00 | 10%; 9% on a south slope 700 ft higher, weather site on a north aspect, inversion stated (Table F aspect change); 22% at 1500 ft lower under an inversion | Matches | Rothermel (1983, p. 20) |
| Hourly series: UTC times moved to mean solar time (longitude ÷ 15 h); month taken from the solar date; hours outside the tables marked without a value | The same result as a direct table lookup for the same solar hour and month | Equal | — |

**Wind**

| Test | Published or expected value | Agreement | Source |
|---|---|---|---|
| Unsheltered wind adjustment factor from fuel bed depth, models 1–12 | BehavePlus values of Table 9 | Within 0.002 | Andrews (2012, Table 9) |
| Crown fill portion from canopy cover and crown ratio; plain-language examples of section 5 | Tables 2 and 3; about 0.42, 0.55 and 0.10 | Within rounding | Andrews (2012, Tables 2–3) |

**Fire shape**

| Test | Published or expected value | Agreement | Source |
|---|---|---|---|
| Length-to-breadth ratio with no wind | 1.000 | Exact | Finney (1998, eq. 13) |
| Transect rate from the parametric equations against the polar form of 7.2 | The two forms are identical | Equal to rounding error | Finney (2002, eqs. 1–4) |

**Terrain**

| Test | Published or expected value | Agreement | Source |
|---|---|---|---|
| Hand-worked 3×3 window; tilted planes facing the four directions and both diagonals; unequal cell width and height | Hand-computed values; the same slope and aspect in every cell of a plane, edges included | Exact to rounding | Horn (1981); Esri (How Slope works, How Aspect works) |
| Real 30 m elevation tile (19 × 20 cells), interior cells, against `gdaldem` (Horn algorithm) | `gdaldem` slope and aspect | Slope within 2×10⁻⁶ degrees; aspect within 4×10⁻⁵ degrees (float rounding). Border cells differ from `gdaldem -compute_edges` by design (C6) | `gdaldem` (GDAL); elevation: ASTER GDEM Version 3 (see References) |

**Fire Weather Index**

| Test | Published or expected value | Agreement | Source |
|---|---|---|---|
| Every hour of the official sample season (2007, 2 623 hours): FFMC, DMC, DC, ISI, BUI and FWI | `PRF2007_standard_hourly_FWI.csv` | Within 0.001 | `cffdrs-ng` |
| Sunrise and sunset at the sample site | Same file | Within 0.001 h | `cffdrs-ng` |
| A calculation stopped and continued from its saved state, with rain | One continuous run | Identical | Section 4.6 |

**Grid growth engine**

| Test | Published or expected value | Agreement | Source |
|---|---|---|---|
| Uniform flat grid: arrival time along and against the wind | Distance over the head rate and over the back rate of the point calculation | To 10⁻⁹ | Section 9.1 |
| Behaviour values of burnt cells straight ahead of and behind the ignition; Byram's relation on the back cell | Rate, intensity, flame length and heat per unit area of the point calculation | To 10⁻⁶ (values are stored in 32 bits) | Section 8 |
| Uniform wind-driven fire: head, flanks and back of the edge | Intensity highest at the head and lowest at the back; class lengths add up to the parts | Matches | Section 8 |
| Step across the boundary of two fuels; diagonal and one-by-two steps; a one-by-two step blocked by a cell that cannot burn | Half-and-half sum of the two head rates; √2 and √5 cell lengths over the rate; the blocked step is not used | Matches | Sections 9.1, 9.2 |
| Slope up to a rise of 1000 over 1 (cliffs); hourly weather in Argus mode; moisture series in Reference mode | Finite arrival times; Argus faster than Reference after the wind rises; Reference refuses the series | Matches | Sections 9.4, 11 |
| Uniform flat grid at $L/B$ about 1, 2, 4 and 8: arrival time along each of the 16 step directions, against distance over the rate of the polar ellipse (7.2) | The exact ellipse | To 10⁻⁹; no cell is reached faster than the ellipse allows | Section 7.2; Finney (2002) |
| Uniform flat grid with wind: arrival time along each of the 32 step directions; a 3×1 step across two fuels; shares of the cells crossed | The exact ellipse; unequal shares (1/6, 1/3, 1/3, 1/6) | To 10⁻⁹; 16 steps cannot reach the cell, 32 steps do; never slower than 16 steps | Sections 7.2, 9.2 |
| Tilted plane (rise 12 m per 30 m cell), wind across the slope: the same, along the 16 step directions, with the ground length of 9.1 | The exact ellipse on the ground | To 10⁻⁶ (slope is stored in 32 bits) | Sections 7.2, 9.1 |
| Very steep ground (rise of 3 over 1; a wall of 8000 m between two cells), GR7, dry fuel, no wind: Argus against Reference | Argus capped at the effective wind (5.3), Reference not | Argus arrives later than Reference; all times finite; the fire crosses the wall | Section 5.3; Andrews et al. (2013) |
| Reference and Argus modes on a Portuguese model with its own wind adjustment factor | Each mode runs on the rate of its own point calculation | To 10⁻⁹; the two modes differ | Sections 5.2, 11 |

### 12.2 Tests of the growth method

Done (section 12.1):
- uniform fuel, flat ground, constant wind: arrival time along and against the wind equals the distance
  over the head and back rate of the point calculation;
- steps across the boundary of two fuels, diagonal steps and one-by-two steps;
- a non-burnable cell stops the fire, and stops a one-by-two step that crosses it;
- arrival times along the 16 step directions equal the exact ellipse, flat and tilted ground; along all 32 with the larger stencil.

Shape error of the stencil (C1). Uniform flat grid of 141 × 141 cells of 30 m, one ignition at the
centre, fuel GR4, Reference mode. For every cell between 10 and 65 cells from the ignition, reached
within 80% of the simulated time, the relative difference between the engine's arrival time and the
exact time of the ellipse (distance over the rate of section 7.2) is taken. The engine is never faster
than the ellipse.

| $L/B$ | 10 m wind (km/h) | 16 steps: largest / mean | 32 steps: largest / mean |
|---|---|---|---|
| 1.00 | 0 | 2.7% / 1.4% | 1.3% / 0.5% |
| 2.00 | 31.5 | 17.9% / 3.0% | 9.1% / 1.1% |
| 3.99 | 58 | 56% / 6.4% | 32% / 2.5% |
| 8.00 | 84.25 | 145% / 16% | 89% / 7.4% |

The error grows with $L/B$: the narrower the ellipse, the faster the rate changes with direction, and
steps up to 26.6° (16 steps) or 18.4° (32 steps) apart follow it badly. The wind speeds for $L/B$ of 4
and 8 are extreme; 8 is the upper limit of the Finney ratio (section 7.1). The 32-step stencil roughly
halves the error; a fire this narrow would need a method that is not limited to a grid of directions
(section 14).

Run time on a 1000 × 1000 grid (the engine's limit) over 72 hours of hourly weather in Argus mode,
measured in Node.js on a desktop computer: about 5.2 s with 32 steps and 2.7 s with 16. On 141 × 141
cells: 0.06–0.08 s with 16 steps and 0.09–0.15 s with 32. The time is mostly the fire behaviour
calculation and the search; both scale with the number of cells.

Planned:
- more wind never gives a smaller fire, other inputs equal.

### 12.3 Comparison with BehavePlus and FlamMap

The point calculation is compared with 13 BehavePlus 7.1.5 runs in Reference mode (12.1); the
tolerances are those of 12.1, set by the precision BehavePlus prints. Cases with wind and slope in
different directions are still to be added. Spatial runs on a real landscape will be compared with
FlamMap minimum travel time under the same inputs; differences will be reported in this section, not
hidden. Portuguese fuel models are compared using the simulation-file variant (section 2.4), because
those are the values BehavePlus and FlamMap load.

### 12.4 Comparison with real fires

> **In plain words.** Thirteen large fires of August 2025 were simulated and compared with what really burned. The simulated fires grew too fast and came out
> too round, and only about a third of the ground was the same. Nobody fights the simulated fires, so part of the excess is expected; how much is not known.

**Objective.** To see how far the size, shape and place of a simulated fire agree with real ones. Nothing was adjusted to these fires.

**Data.** Fires of 10 to 28 August 2025 in mainland Portugal with more than 300 ha in the burnt areas of ICNF for 2025, whose first satellite detections (VIIRS) came on the first day and were less than 2.6 km across: 13 fires, with main parts
of 342 to 13 206 ha. The weather is the archived ICON forecast (Open-Meteo Historical Forecast API).

**Method.** Each fire was started from the cells of the first detections, at the hour of that satellite pass, and run for 24 hours in cells of 50 m, with the fuel map of 1 August 2025, typical stands and moisture from the weather. Live shrubs
follow the Drought Code in Argus mode and scenario L2 in Reference mode. Three measures are used: the ratio of length to width; the overlap, which is the ground burnt in both divided by the ground burnt in either; and the area at about 12 and 24 hours against the
area seen by the satellites until then. For the first two the run is stopped when it reaches the size of the real fire, or at 24 hours. Unlike on the page, burnt conifers kept their trees; in an earlier version of the test taking the trees away made no real difference.

**Table 12.4-1.** Simulated against real fires.

| Measure | Fires | Real | Argus mode | Reference mode |
|---|---|---|---|---|
| Length to width at the final size, median | 11 | 1.93 | 1.40 | 1.53 |
| Overlap with the final outline, mean | 13 | 1 | 0.32 | 0.28 |
| Area at about 12 h, times the real one: median (range) | 12 | 1 | 6.1 (1.0 to 31) | 7.2 (0.4 to 59) |
| Area at about 24 h, times the real one: median (range) | 10 | 1 | 10.0 (1.4 to 79) | 13.3 or more (0.4 to 156) |
| Direction from the start at about 12 h, median error | 12 | – | 23° | 26° |

In Reference mode five of the ten runs of 24 hours reached the edge of the grid, so their area is a minimum.

*Causes examined.* In an earlier version of the test, with fuel from land cover alone and fixed live moisture, the run was repeated with one thing changed at a time. A steady wind direction, flat ground, one fuel everywhere, no crown fire and no build-up left the area at
12 hours nearly the same (4.3 to 4.7 times against 4.4). The formula of the fire shape made a difference: with those of BehavePlus and of the Canadian system it fell to 2.8 times, and the fires were less round. The Canadian formula was not adopted,
because no validation of it together with the Rothermel model was found; the shape of section 7 is kept. Live shrubs from the Drought Code (section 4.4) raised the excess, from 4.7 to 6.4 times, and the overlap a little, from 0.28 to 0.32.

Two more were examined with the fuel map and live moisture of the table, before the hourly steps of section 9.4. Wind calculated over the terrain by conservation of mass (`tools/terrain-wind/`) changed the mean overlap by +0.006 at 12 hours and
+0.003 at 24 hours, and the median area from 6.4 to 5.5 and from 10.2 to 9.5 times the real one; the winds were light. Each fire was also run with 12 older forecasts of the same hours (ICON, ECMWF and GFS, 0 to 3 days old): at 24 hours all 12 runs of all ten fires were larger than the real fire, so
the uncertainty of the forecast does not explain the size. The share of runs that reached each place was no better a guide to where it burned than the same calculation with the wind differences of another fire.

**Limitations.** Firefighting is not in the runs. Satellites miss ground that burns between two passes, so the real area at 12 and 24 hours is underestimated. The start is the first satellite pass and not the alert. The wind is that of one coarse model, without the effect of
the terrain, and embers are missing. Thirteen fires of one month are few, and they do not show how much of the excess comes from each cause.

---

## 13. Limitations

> **In plain words.** Every model leaves things out. These are the main things this one leaves out,
> and the situations in which its answers are most likely to be wrong.

- **Size and shape.** Against 13 real fires, simulated fires were several times too large after 12 hours and too round (section 12.4). The cause is only partly known.
- **Terrain** comes partly from a surface model (Copernicus DEM GLO-30), which includes trees and
  buildings; edges of forest can then read as slopes.
- **Crown fire** is calculated for the average stand of each forest type, with equations from conifer fires (limits in section 8.1.7).
  The rate changes abruptly at the wind where crown fire becomes active, and one stand per type puts that change at the same wind everywhere.
- **Spotting** is not modelled. Where embers carry the fire ahead, the results underestimate spread.
- **Build-up of a new fire.** Reference mode has the steady rate from the first moment. Argus mode builds up with one value from Canadian timber for
  every fuel (section 9.6); if shrubland is faster, the first hour is underestimated there. Fire that keeps accelerating in canyons is not modelled.
- **No fire–atmosphere coupling.** The fire does not change the wind.
- **Wind** is the forecast wind adjusted only vertically; terrain effects on wind speed and direction
  are not modelled.
- **Rothermel model.** It was developed from experiments in uniform fuel beds. Empirical models have
  been developed specifically for shrublands, including Portuguese shrublands (Fernandes 2001;
  Anderson et al. 2015).
- **Moisture tables** were developed for conditions in the United States. They have been
  evaluated here in Portugal, Spain, the United Kingdom and Hawaii; after rain, at night and in damp air they are too dry (section 4.7). Argus mode corrects this in forest only, and its result on nights after rain is not settled (4.7.12).
- **Damp, calm weather.** A simulated fire goes on spreading, slowly, until the dead fuel reaches the moisture of extinction of the fuel model, 40% in the maritime pine model M-PIN. Experimental fires in maritime pine often went out by themselves before
  that: from 265 observations, Fernandes et al. (2008) put the limit near 39% for a fire running with the wind and 30% for one backing against it, and the front breaks up above about 27%. Pine litter may also still be too dry in damp air (4.7.12).
  In autumn and winter forest fires are therefore probably too large, which matters for prescribed fire.
- **Live fuel moisture** in Argus mode is one value for all shrubs of the area, with a mean error of about 14 points in places not used in the fit, and too
  moist for the driest shrubs and in winter (section 4.4), which matters for prescribed fire. Grass has a fixed value.
- **Fire shape** comes from experimental fires in pine needle beds with steady wind direction
  (Anderson 1983).
- **Fuel models** describe typical fuel beds; real fuel varies within any mapped class.
- **Fire Weather Index** values come from model weather for a square of about 10 km and from a count
  that starts one to two years before, and were developed for a Canadian pine stand. They are not IPMA's official values. The drought
  code and the buildup index depend strongly on which model supplies the rain (section 4.6).

---

## 14. Future work

Each item is added only after its source has been read and its equations checked, and each is
switchable and listed in the results when used.

- **Continuous dead fuel moisture** from the hourly weather history, with the models FARSITE uses
  (Rothermel et al. 1986; Bradshaw et al. 1984).
- **Damp nights in forest:** hourly litter moisture with rain measured at the site, to test the damp air part of the estimate at night (4.7.12).
- **Fires that go out by themselves in damp weather:** a published condition for sustained spread, by direction, first in maritime pine (Fernandes et al. 2008), with the moisture of pine litter in damp air tested again (4.7.12).
- **Dead fuel moisture from the vapour pressure deficit** (Resco de Dios et al. 2015) as a second,
  selectable estimate, if coefficients for fine fuel by vegetation type are published (section 4.7).
- **Live moisture by place and vegetation**, from satellite pictures together with the Drought Code (section 4.4).
- **Grass curing and the FWI2025 grassland indices**, once a source for the degree of curing in
  Portugal has been read. The default curing calendar of the official code describes Canadian plains
  and is not used.
- **Crown fire with measured trees:** canopy height, base and density of the real stand in place of the average of its type (section 2.8), foliar moisture by species, and the
  option of Scott and Reinhardt (2001) in Reference mode for comparisons with FlamMap.
- **National fuel map** (section 2.7.1): height maps of the whole mainland, felled forest, storm damage, fires of the current year and the satellite correction of step 5.
- **Fire growth not limited to a grid of directions**, to reduce the shape error of very narrow fires (12.2); perimeter expansion as in FARSITE (Finney 1998) is the reference, and any method used must be fast enough for the browser.
- **Spotting** from burning trees (Albini 1979).
- **Shrubland spread models** run alongside Rothermel, never replacing it silently: the generic
  shrubland model of Anderson et al. (2015), developed from experimental fires in Australia, New
  Zealand, Europe and South Africa; and the Portuguese shrubland model of Fernandes (2001), whose
  author restricts its use to mild to moderate burning conditions.
- **Grassland spread model:** the CSIRO grassland fire spread model, as an alternative for grass
  fuels, run alongside Rothermel in the same way.
- **Balbi operational model** (Balbi et al. 2026; Chatelon et al. 2026), a simplified physical model
  with algebraic equations, as a clearly labelled experimental second opinion.
- **Canopy wind:** the canopy wind model of Massman et al. (2017), evaluated by Hung et al. (2024),
  as an alternative to the uniform-canopy assumption of section 5.2.
- **Plausibility check:** Cruz and Alexander (2019) found that the forward spread of wildfires in
  forests and shrublands in dry conditions is roughly 10% of the average 10 m open wind speed. Showing
  this value next to the model result would flag large disagreements.
- **Size of simulated fires:** the causes of the excess found in section 12.4, on fires with observed progress.
- **Calibration on real fires**, as the last step, with part of the fires held back for the test.
- **Data assimilation:** re-weighting ensemble members against satellite fire detections.
- **Terrain-adjusted winds** from a simplified diagnostic wind model in the spirit of WindNinja.
  A calculator exists in `tools/terrain-wind/` and is not used in runs: it brought the wind closer to measurements at one place, but not the fires of section 12.4, and it has not been tested on fires in strong wind.

---

## Glossary

Results are shown in metric units. The equations are computed in the US customary units of the
original reports (section 1.4).

| Term | Meaning |
|---|---|
| **Vapour pressure deficit (VPD)** | How dry the air is: the water vapour it could still take up, as a pressure (kPa). Higher is drier. |
| **Rate of spread** | How fast the fire front advances, in m/min or ft/min. "Head rate" is the speed of the fastest part of the front. |
| **Fuel model** | A set of numbers describing a typical fuel bed (section 2). |
| **Fuel load** | Mass of dry fuel per unit ground area, in t/ha. |
| **1-h, 10-h, 100-h fuel** | Dead fuel by thickness: under 0.6 cm, 0.6 to 2.5 cm and 2.5 to 7.6 cm. The names refer to how fast each class gains or loses water. |
| **Surface-area-to-volume ratio (SAV)** | How fine a fuel particle is. Fine needles have a high ratio and heat up fast; thick twigs have a low one. |
| **Fuel bed depth** | Height of the surface fuel layer. |
| **Packing ratio** | Fraction of the fuel bed volume occupied by fuel. Too loose and the flames cannot reach the next particles; too dense and air cannot get in. The *optimum packing ratio* burns best. |
| **Moisture of extinction** | Dead fuel moisture above which the model says fire will not spread. |
| **Dynamic fuel model** | A model in which part of the live grass and herbs is counted as dead as they cure (dry out) during the season. Static models never move load between live and dead. |
| **Reaction intensity** | Heat released per unit area of the flaming zone, per minute. |
| **Fireline intensity** | Heat released each second by each metre of fire front, in kW/m (Byram's intensity). |
| **Heat per unit area** | Heat released by each square metre of ground as the flaming front passes. |
| **Midflame wind** | Wind speed at the height of the flames, lower than the forecast wind. |
| **Wind adjustment factor (WAF)** | Number that converts the 20 ft wind (or, in some tables, the 10 m wind) into midflame wind. |
| **Effective wind** | The wind that, on flat ground, would produce the same spread as the actual wind and slope together. |
| **Wind limit** | An upper bound on the wind effect proposed by Rothermel (1972), now considered too restrictive (section 5.3). |
| **Length-to-breadth ratio** | Ratio of fire length to fire width; describes how elongated the fire is. |
| **Slope** | How steeply the ground rises: rise over horizontal distance (0.5 is a 50% slope, about 27°). |
| **Aspect** | The compass direction a slope faces downhill (0° north, clockwise). |
| **Upslope** | The direction straight up the slope: the aspect plus 180°. |
| **Eccentricity** | How stretched the fire ellipse is: 0 is a circle, close to 1 a long narrow ellipse (section 7.2). |
| **Minimum travel time (MTT)** | Method that computes fire growth as the fastest route from the ignition to every point (section 9). |
| **Conditional burn probability** | Share of simulations in which a place burns, assuming the ignition and conditions of the run (section 11.1). It is not the chance that a fire happens. |
| **Ensemble** | A set of runs, each with one plausible version of the weather forecast, used to show the range of outcomes. |
| **Reference mode / Argus mode** | Argus copying BehavePlus and FlamMap, or Argus with published improvements (section 11). |

---

## References

- Albaugh, T.J.; Rubilar, R.A.; Maier, C.A.; Acuña, E.A.; Cook, R.L. 2017. Biomass and nutrient mass of *Acacia dealbata* and *Eucalyptus globulus*
  bioenergy plantations. *Biomass and Bioenergy* 97: 162–171. https://doi.org/10.1016/j.biombioe.2016.12.025
- Albini, F.A. 1976a. *Computer-based models of wildland fire behavior: a user's manual.* Ogden, UT:
  USDA Forest Service, Intermountain Forest and Range Experiment Station. 68 p.
- Albini, F.A. 1976b. *Estimating wildfire behavior and effects.* Gen. Tech. Rep. INT-30. Ogden, UT:
  USDA Forest Service, Intermountain Forest and Range Experiment Station. 92 p.
- Albini, F.A. 1979. *Spot fire distance from burning trees — a predictive model.* Gen. Tech. Rep.
  INT-56. Ogden, UT: USDA Forest Service, Intermountain Forest and Range Experiment Station.
- Alves, D.; Almeida, M.; Reis, L.; Raposo, J.; Viegas, D.X. 2024. The role of field measurements of fine dead fuel
  moisture content in the Canadian Fire Weather Index System: a study case in the central region of Portugal.
  *Forests* 15(8): 1429. https://doi.org/10.3390/f15081429
- Anderson, H.E. 1982. *Aids to determining fuel models for estimating fire behavior.* Gen. Tech.
  Rep. INT-122. Ogden, UT: USDA Forest Service, Intermountain Forest and Range Experiment Station.
- Anderson, H.E. 1983. *Predicting wind-driven wild land fire size and shape.* Res. Pap. INT-305.
  Ogden, UT: USDA Forest Service, Intermountain Forest and Range Experiment Station.
- Anderson, S.A.J. 2009. *Fuel moisture and development of ignition and fire spread thresholds in gorse (Ulex
  europaeus).* Master of Forestry Science thesis, University of Canterbury, New Zealand.
- Anderson, W.R.; Cruz, M.G.; Fernandes, P.M.; McCaw, L.; Vega, J.A.; Bradstock, R.A.; Fogarty, L.;
  Gould, J.; McCarthy, G.; Marsden-Smedley, J.B.; Matthews, S.; et al. 2015. A generic,
  empirical-based model for predicting rate of fire spread in shrublands. *International Journal of
  Wildland Fire* 24: 443–460. https://doi.org/10.1071/WF14130
- Andrews, P.L. 2012. *Modeling wind adjustment factor and midflame wind speed for Rothermel's
  surface fire spread model.* Gen. Tech. Rep. RMRS-GTR-266. Fort Collins, CO: USDA Forest Service,
  Rocky Mountain Research Station.
- Andrews, P.L. 2018. *The Rothermel surface fire spread model and associated developments: a
  comprehensive explanation.* Gen. Tech. Rep. RMRS-GTR-371. Fort Collins, CO: USDA Forest Service,
  Rocky Mountain Research Station.
- Andrews, P.L.; Cruz, M.G.; Rothermel, R.C. 2013. Examination of the wind speed limit function in
  the Rothermel surface fire spread model. *International Journal of Wildland Fire* 22: 959–969.
  https://doi.org/10.1071/WF12122
- ASTER GDEM Version 3 (ASTGTM.003). NASA/METI; distributed by the NASA Land Processes Distributed Active
  Archive Center (LP DAAC). https://doi.org/10.5067/ASTER/ASTGTM.003
- Balbi, J.H.; Chatelon, F.J.; Cruz, M.G.; Marcelli, T.; Meradji, S.; Morvan, D.; Rossi, J.L. 2026.
  The Balbi operational model, a simplified physical model for surface fires. Part I – modelling.
  *International Journal of Wildland Fire.* https://doi.org/10.1071/WF25203
- Bradshaw, L.S.; Deeming, J.E.; Burgan, R.E.; Cohen, J.D. (compilers) 1984. *The 1978 National
  Fire-Danger Rating System: technical documentation.* Gen. Tech. Rep. INT-169. Ogden, UT: USDA Forest
  Service, Intermountain Forest and Range Experiment Station.
- Chatelon, F.J.; Cruz, M.G.; Balbi, J.H.; Marcelli, T.; Meradji, S.; Morvan, D.; Rossi, J.L. 2026.
  The Balbi operational model, a simplified physical model for surface fires spread. Part II – model
  parameterisation and evaluation. *International Journal of Wildland Fire* 35: WF25204.
  https://doi.org/10.1071/WF25204
- Chuvieco, E.; Yebra, M.; Jurdao, S.; Aguado, I.; Salas, F.J.; García, M.; Nieto, H.; et al. 2011. *Field fuel
  moisture measurements on Spanish study sites* (FMC_UAH, version 1.1). Department of Geography, University of Alcalá,
  Spain. Data as included in Globe-LFMC 2.0: https://doi.org/10.6084/m9.figshare.25413790
- Cruz, M.G.; Alexander, M.E.; Wakimoto, R.H. 2005. Development and testing of models for predicting crown fire rate of spread in
  conifer forest stands. *Canadian Journal of Forest Research* 35: 1626–1639. https://doi.org/10.1139/X05-085
- Cruz, M.G.; Alexander, M.E. 2019. The 10% wind speed rule of thumb for estimating a wildfire's
  forward rate of spread in forests and shrublands. *Annals of Forest Science* 76: 44.
  https://doi.org/10.1007/s13595-019-0829-8
- Direção-Geral do Território. 2026. *Especificações técnicas da Série 2 da Carta de Uso e Ocupação
  do Solo (COS) de Portugal Continental.* Relatório Técnico. Direção-Geral do Território.
- Fernandes, P.A.M. 2001. Fire spread prediction in shrub fuels in Portugal. *Forest Ecology and
  Management* 144: 67–74.
- Fernandes, P. n.d. *Classes de Perigo de Incêndio Florestal e sua Interpretação*. Table of FWI, fireline intensity
  and flame length classes, made available by the ICNF; date and address not found.
- Fernandes, P. 2025. *Modelos nacionais de combustível: documento de referência e ficheiros para
  simulação* (version v2). Zenodo. Licence CC BY 4.0. https://doi.org/10.5281/zenodo.15031117
- Fernandes, P.M.; Botelho, H.; Rego, F.; Loureiro, C. 2008. Using fuel and weather variables to predict the sustainability of surface fire
  spread in maritime pine stands. *Canadian Journal of Forest Research* 38: 190–201. https://doi.org/10.1139/X07-159
- Fernandes, P.; Gonçalves, H.; Loureiro, C.; Fernandes, M.; Costa, T.; Cruz, M.G.; Botelho, H. 2009.
  Modelos de combustível florestal para Portugal. Conference poster, theme 3, pp. 348–354.
- Fernandes, P.; Loureiro, C.; Palheiro, P.; Vale-Gonçalves, H.; Fernandes, M.M.; Cruz, M.G. 2011. Fuels and fire hazard in blue gum
  (*Eucalyptus globulus*) stands in Portugal. *Boletín del CIDEU* 10: 53–61.
- Fernandes, P.M. 2009. Combining forest structure data and fuel modelling to classify fire hazard
  in Portugal. *Annals of Forest Science* 66: 415. https://doi.org/10.1051/forest/2009013
- Fernandes, P.; Loureiro, C. 2021. *Modelos de combustível florestal para Portugal. Documento de
  referência, versão de 2021.* Vila Real: Universidade de Trás-os-Montes e Alto Douro, Departamento
  de Ciências Florestais e Arquitetura Paisagista.
- Fernandes, P.; Loureiro, C. 2025. *Modelos nacionais de combustível florestal. Documento de
  referência, versão de 2025.* Vila Real: Universidade de Trás-os-Montes e Alto Douro, Departamento
  de Ciências Florestais e Arquitetura Paisagista. Distributed in Fernandes (2025).
- FlamMap 6 help. *Crown Fire (technical documentation).*
  https://owfflammaphelp62.firenet.gov/LegacyFARSITE/Tech_Crown_Fire.htm (read 28 December 2026).
- FlamMap 6 help. *Burn Period File (.BPD).*
  https://owfflammaphelp62.firenet.gov/FileTypes/PU_Burn_Period_File.htm (read 30 December 2026).
- Finney, M.A. 1998 (revised 2004). *FARSITE: Fire Area Simulator — model development and
  evaluation.* Res. Pap. RMRS-RP-4. Ogden, UT: USDA Forest Service, Rocky Mountain Research Station.
- Finney, M.A. 2002. Fire growth using minimum travel time methods. *Canadian Journal of Forest
  Research* 32: 1420–1424. https://doi.org/10.1139/X02-068
- Finney, M.A. 2006. An overview of FlamMap fire modeling capabilities. In: Andrews, P.L.; Butler,
  B.W., comps. *Fuels management — how to measure success: conference proceedings*, 28–30 March 2006,
  Portland, OR. Proceedings RMRS-P-41. Fort Collins, CO: USDA Forest Service, Rocky Mountain Research
  Station. pp. 213–220.
- Gómez-Vázquez, I.; Crecente-Campo, F.; Diéguez-Aranda, U.; Castedo-Dorado, F. 2012. Modelling canopy fuel variables
  in *Pinus pinaster* Ait. and *Pinus radiata* D. Don stands in northwestern Spain. *Annals of Forest Science*.
  https://doi.org/10.1007/s13595-012-0245-9
- Heinsch, F.A.; Andrews, P.L. 2010. *BehavePlus fire modeling system, version 5.0: design and
  features.* Gen. Tech. Rep. RMRS-GTR-249. Fort Collins, CO: USDA Forest Service, Rocky Mountain
  Research Station.
- Copernicus DEM GLO-30. © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018,
  provided under COPERNICUS by the European Union and ESA. https://doi.org/10.5270/ESA-c5d3d65
- DGT. 2024. Modelo Digital do Terreno and Modelo Digital de Superfície, 2 m, national LiDAR survey. Direção-Geral do Território, Centro de Dados.
  https://cdd.dgterritorio.gov.pt (CC BY 4.0)
- DGT. 2026. Carta de Ocupação do Solo Conjuntural (COSc) 2025, 10 m. Direção-Geral do Território.
- CORINE Land Cover 2012 (map service of the Direção-Geral do Território) and 2018 (as distributed with Sá et al. 2023). European Union, Copernicus Land Monitoring Service.
- ICNF. Áreas ardidas, 1975–2025. Instituto da Conservação da Natureza e das Florestas. https://geocatalogo.icnf.pt
- Copernicus Land Monitoring Service. Tree Cover Density 2024, 10 m. European Union.
- Horn, B.K.P. 1981. Hill shading and the reflectance map. *Proceedings of the IEEE* 69(1): 14–47.
- Hung, W.-T.; Campbell, P.C.; Moon, Z.; Saylor, R.; Kochendorfer, J.; Lee, T.R.; Massman, W. 2024.
  Evaluation of an in-canopy wind and wind adjustment factor model for wildfire spread applications
  across scales. *Journal of Advances in Modeling Earth Systems.* https://doi.org/10.1029/2024MS004300
- Mapterhorn. Terrain tiles and their sources. https://mapterhorn.com/attribution
- Massman, W.J.; Forthofer, J.M.; Finney, M.A. 2017. An improved canopy wind model for predicting wind
  adjustment factors and wildland fire behavior. *Canadian Journal of Forest Research* 47: 594–603.
  https://doi.org/10.1139/cjfr-2016-0354
- Nolan, R.; Bradstock, R.; Resco de Dios, V.; Boer, M. 2025. *Dead fine fuel moisture content. 2012-2014. South East
  Australia* (data set). figshare. https://doi.org/10.6084/m9.figshare.28208036.v1
- Nelson, R.M., Jr. 2000. Prediction of diurnal change in 10-h fuel stick moisture content. *Canadian
  Journal of Forest Research* 30: 1071–1087.
- IPMA (Instituto Português do Mar e da Atmosfera). *Perigosidade meteorológica de fogos rurais: sobre
  o projeto e os dados.* https://mf2.ipma.pt/about (consulted 13 December 2026).
- Ivison, K.; Little, K.; Orpin, A.; Lewis, C.H.M.; Dyer, N.; Keyzor, L.; Everett, L.; Stoll, E.; Andersen, R.;
  Graham, L.J.; Kettridge, N. 2024. A national-scale sampled temperate fuel moisture database. *Scientific Data* 11:
  973. https://doi.org/10.1038/s41597-024-03832-w. Data: https://doi.org/10.6084/m9.figshare.26363941
- Natural Resources Canada, Canadian Forest Service. *cffdrs-ng: Canadian Forest Fire Danger Rating
  System, next generation* (source code, Mozilla Public License 2.0).
  https://github.com/nrcan-cfs-fire/cffdrs-ng (consulted 13 December 2026).
- Kutchartt, E.; González-Olabarria, J.R.; Trasobares, A.; et al. 2025. Satellite-based mapping of canopy fuels at the
  pan-European scale. *Geo-spatial Information Science* 28(4): 1465–1493. https://doi.org/10.1080/10095020.2024.2429376
- Nunes, L.J.R.; Meireles, C.I.R.; Pinto Gomes, C.J.; Almeida Ribeiro, N.M.C. 2022. *Acacia dealbata* Link. aboveground biomass assessment:
  sustainability of control and eradication actions to reduce rural fires risk. *Fire* 5(1): 7. https://doi.org/10.3390/fire5010007
- Palacios-Rodríguez, G.; Quinto, L.; Lara-Gómez, M.A.; et al. 2022. Carbon sequestration in carob (*Ceratonia siliqua* L.) plantations under the EU
  afforestation program in southern Spain using low-density aerial laser scanning (ALS) data. *Forests* 13(2): 285. https://doi.org/10.3390/f13020285
- Nunes, L.; Pasalodos-Tato, M.; Alberdi, I.; Sequeira, A.C.; Vega, J.A.; Silva, V.; Vieira, P.; Rego, F.C. 2022. Bulk density
  of shrub types and tree crowns to use with forest inventories in the Iberian Peninsula. *Forests* 13(4): 555.
  https://doi.org/10.3390/f13040555
- Open-Meteo. *Historical Forecast API documentation.* https://open-meteo.com/en/docs/historical-forecast-api
  (consulted 13 December 2026).
- Open-Meteo. *Historical Weather API* (ERA5 reanalysis family). https://open-meteo.com/en/docs/historical-weather-api
  (data obtained 28 December 2026).
- Open-Meteo. *Weather Forecast API documentation.* https://open-meteo.com/en/docs (consulted
  11 December 2026).
- Resco de Dios, V.; Fellows, A.W.; Nolan, R.H.; Boer, M.M.; Bradstock, R.A.; Domingo, F.; Goulden, M.L.
  2015. A semi-mechanistic model for predicting the moisture content of fine litter. *Agricultural and Forest
  Meteorology* 203: 64–73. https://doi.org/10.1016/j.agrformet.2015.01.002
- Rodrigues, M.; Resco de Dios, V.; Sil, Â.; Cunill Camprubí, À.; Fernandes, P.M. 2024. VPD-based models of
  dead fine fuel moisture provide best estimates in a global dataset. *Agricultural and Forest Meteorology* 346:
  109868. https://doi.org/10.1016/j.agrformet.2023.109868
- Rothermel, R.C. 1972. *A mathematical model for predicting fire spread in wildland fuels.* Res. Pap.
  INT-115. Ogden, UT: USDA Forest Service, Intermountain Forest and Range Experiment Station.
- Rothermel, R.C. 1983. *How to predict the spread and intensity of forest and range fires.* Gen.
  Tech. Rep. INT-143. Ogden, UT: USDA Forest Service, Intermountain Forest and Range Experiment
  Station.
- Rothermel, R.C. 1991. *Predicting behavior and size of crown fires in the Northern Rocky
  Mountains.* Res. Pap. INT-438. Ogden, UT: USDA Forest Service, Intermountain Research Station.
- Rothermel, R.C.; Wilson, R.A., Jr.; Morris, G.A.; Sackett, S.S. 1986. *Modeling moisture content of
  fine dead wildland fuels: input to the BEHAVE fire prediction system.* Res. Pap. INT-359. Ogden, UT:
  USDA Forest Service, Intermountain Research Station.
- Sá, A.C.L.; Benali, A.; Aparicio, B.A.; Bruni, C.; Mota, C.; Pereira, J.M.C.; Fernandes, P.M. 2023. A
  method to produce a flexible and customized fuel models dataset. *MethodsX* 10: 102218.
  https://doi.org/10.1016/j.mex.2023.102218
- Scott, J.H.; Burgan, R.E. 2005. *Standard fire behavior fuel models: a comprehensive set for use
  with Rothermel's surface fire spread model.* Gen. Tech. Rep. RMRS-GTR-153. Fort Collins, CO: USDA
  Forest Service, Rocky Mountain Research Station.
- Scott, J.H.; Reinhardt, E.D. 2001. *Assessing crown fire potential by linking models of surface and
  crown fire behavior.* Res. Pap. RMRS-RP-29. Fort Collins, CO: USDA Forest Service, Rocky Mountain
  Research Station. 59 p.
- Soares, P.; Tomé, M. 2001. A tree crown ratio prediction equation for eucalypt plantations. *Annals of Forest Science* 58:
  193–202.
- Van Wagner, C.E.; Pickett, T.L. 1985. *Equations and FORTRAN program for the Canadian Forest Fire
  Weather Index System.* Forestry Technical Report 33. Canadian Forestry Service.
- Viegas, D.X.; Alves, D.; Almeida, M.; Ribeiro, L.M.; Viegas, M.T.; Rodrigues, T. 2024. *Field measurements of
  moisture content of dead leaves of Pinus pinaster (2014-2023)* (dataset, CC BY 4.0). Zenodo.
  https://doi.org/10.5281/zenodo.13147079
- Viegas, D.X.; Alves, D.; Viegas, M.T.; Ribeiro, L.M.; Almeida, M. 2025. *CEIF-ADAI fuel moisture content dataset of
  field measurements of fine fuels* (version 1.0). University of Coimbra. https://doi.org/10.48552/zkbd-4277
- Weise, D.R.; Corcoran, B.M. 2026. *Diurnal dead fuel moisture content for selected Hawaiian fuels 1999-2001.* Fort
  Collins, CO: Forest Service Research Data Archive. https://doi.org/10.2737/RDS-2026-0026
- Van Wagner, C.E. 1977. Conditions for the start and spread of crown fire. *Canadian Journal of
  Forest Research* 7: 23–34.
- Yebra, M.; Scortechini, G.; Adeline, K.; et al. 2024. Globe-LFMC 2.0, an enhanced and updated dataset for live fuel moisture
  content research. *Scientific Data* 11: 332. https://doi.org/10.1038/s41597-024-03159-6. Data (CC0): https://doi.org/10.6084/m9.figshare.25413790

The works cited only as methods of other systems or future work (Albini 1979; Bradshaw et al. 1984; Rothermel et al. 1986) have been obtained in the original. No equation
or value is taken from them yet; each will be checked against the original before use.

Works cited through other sources, without being consulted in the original for this document. The
full citation is as printed in the source named in brackets.

- Albini, F.A.; Baughman, R.G. 1979. *Estimating windspeeds for predicting wildland fire behavior.* Res.
  Pap. INT-221. Ogden, UT: USDA Forest Service, Intermountain Forest and Range Experiment Station.
  12 p. [Andrews 2012]
- Forestry Canada Fire Danger Group 1992. *Development and structure of the Canadian Forest Fire Behavior Prediction System.* Information Report ST-X-3.
  Ottawa: Forestry Canada. [Finney 1998; equations as coded in the R package `cffdrs`, https://github.com/cffdrs/cffdrs_r]
- McAlpine, R.S.; Wakimoto, R.H. 1991. The acceleration of fire from point source to equilibrium spread. *Forest Science* 37(5): 1314–1337.
  [Finney 1998]
- Alexander, M.E. 1985. Estimating the length-to-breadth ratio of elliptical forest fire patterns. In:
  *Proceedings of the 8th Conference on Fire and Forest Meteorology*, pp. 287–304. [Finney 1998]
- Anderson, H.E. 1969. *Heat transfer and fire spread.* Res. Pap. INT-69. Ogden, UT: USDA Forest
  Service, Intermountain Forest and Range Experiment Station. 20 p. [Andrews 2018]
- Burgan, R.E. 1979. Andrews (2018) lists two works of 1979 by this author (Res. Pap. INT-226 on live
  fuel moisture; Gen. Tech. Rep. INT-61 on a calculator manual) and does not say which one Table 7
  credits; not resolved.
- Byram, G.M. 1959. Combustion of forest fuels. In: Davis, K.P., ed. *Forest fire: control and use*,
  chapter 3. New York: McGraw-Hill. [Finney 1998]
- Canadian Forest Service Fire Danger Group 2025. *The 2025 update to the FWI System: structure,
  changes and interpretation.* Information Report GLC-X-42. Natural Resources Canada, Canadian Forest
  Service, Great Lakes Forestry Centre.
- Catchpole, E.A.; deMestre, N.J.; Gill, A.M. 1982. Intensity of fire at its perimeter. *Australian
  Forest Research* 12: 47–54. [Andrews 2018]
- Gould, J.S.; McCaw, W.L.; Cheney, N.P.; Ellis, P.F.; Knight, I.K.; Sullivan, A.L. 2007. *Project
  Vesta: fire in dry eucalypt forest: fuel structure, fuel dynamics and fire behaviour.* Ensis-CSIRO,
  Canberra, and Department of Environment and Conservation, Perth. [Fernandes et al. 2009]
- Noble, I.R.; Bary, G.A.V.; Gill, A.M. 1980. McArthur's fire-danger meters expressed as equations. *Australian
  Journal of Ecology* 5: 201–203. [Rodrigues et al. 2024]
- Nelson, R.M., Jr. 1984. Full citation not taken. [Anderson 2009]
- Thomas, P.H. 1963. The size of flames from natural fires. In: *Proceedings, ninth symposium (international) on combustion*, 27 August–1 September 1962, Ithaca, NY.
  New York: Academic Press: 844–859. [Rothermel 1991]
- Van Wagner, C.E. 1993. Prediction of crown fire behavior in two stands of jack pine. *Canadian Journal of Forest Research* 23: 442–449. [Finney 1998]
- Turner, J.A.; Lawson, B.D. 1978. *Weather in the Canadian Forest Fire Danger Rating System: a user's
  guide to national standards and practices.* Information Report BC-X-177. Victoria, BC: Environment
  Canada, Canadian Forest Service, Pacific Forest Research Centre. [Andrews 2012]
