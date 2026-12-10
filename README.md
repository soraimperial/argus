# Argus

**Open-source wildfire intelligence on one map: weather, fire danger, land and satellite layers, and a lite fire simulator. Free, in your browser. Early warning, news, cameras and radio are on the roadmap.**

> [!WARNING]
> - Argus is an independent personal project. It is not an AGIF, SGIFR or any agency tool, and it uses no internal or restricted information.
> - Everything modelled is **SIMULATION ≠ REALITY**. Results are for exploration and learning, not for operational decisions.
> - Development was assisted by AI (Claude Code in VS Code). Check the results before you trust them.

**Status:** design stage. The screens are drawn and the calibration scripts exist; the website itself is not built yet.

## Why Argus exists

To understand how a fire could behave, you open many tabs: weather models, fire danger indexes, land cover, terrain, satellite detections. Argus puts those layers on one map, worldwide, and adds country-level detail when you zoom in. Portugal is the first region pack.

The layers are the first product. The simulator reads them, so what you see on the map is what drives the "what if". Everything else (alerts, cameras, radio, news) is extra and comes later, see **Where it is going**.

The simulator is a lite, FlamMap-like tool with BehavePlus-like fire behaviour numbers. It runs entirely in your browser. Nothing is sent to a server, so there is nothing to log in to and nothing to pay for.

## What it does

- **Layers:** weather, fire danger (FWI), land cover, terrain, satellite fire detections (VIIRS, geostationary), and fire reports where a country publishes them. Each layer shows its source and age.
- **Point inspector:** click anywhere for a meteotable, FWI with its sub-indices, and a skew-T with a plain-language reading.
- **Your own layers:** add WMS, WMTS and XYZ services or a GeoJSON file. They are saved in your browser and never uploaded.
- **Risk overlay:** weighted layers with a "why is this cell red" breakdown. It is an index, not a probability.
- **Simulator:**
  - spread and fire behaviour numbers, like BehavePlus (average and worst case), and spread by hour like FlamMap or FARSITE, in a lighter form
  - assets and escape routes
  - protect this area: where to treat so fewer fires reach a village, in the spirit of FlamMap's treatment optimisation (TOM)
  - reconstruct a fire start from satellite detection times, with a list of nearby features to look at
  - prescribed burn planner, with a 3D map, houses at risk and a simple smoke estimate (VSMOKE-style)
  - can we hold it: line-building against fire growth
- **Languages and look:** English and Portuguese, dark mode as normal and a light "blinding mode".

## Install

There is nothing to install. Open [link to the GitHub Pages site] in a browser.

On a phone, use "Add to home screen" to install it as an app. It then works offline for the simulator.

Developers: clone the repository, run `npm install`, then `npm start`. Nobody else needs this.

## First-time use

1. Pick a place on the map, or search for one.
2. Open the **Simulate** tab, choose a mode, and click **Run**.
3. Change the wind, moisture or resources and run it again. Every setting you can change is labelled, and the "?" on each panel explains it.

Add your own layers under **Layers**, then **Add service** or **Load file**.

## Where it is going

Not built yet. Argus is inspired by the OSINT dashboards from the crypto and open-source intelligence world, such as OSIRIS and Pizzint, which pull many open signals into one "something could be going down" view. The same idea fits fire:

1. **Early warning, Portugal first:** a "conditions are lining up" view from meteorology and fire danger (FWI from IPMA and similar), which needs no new data beyond the layers above. [Check what IPMA publishes openly.]
2. **News and posts:** open feeds (Mastodon, Bluesky, RSS), matched to a fire only when place, distance and time agree, and always labelled unverified.
3. **Cameras:** open camera networks with view cones, where they exist. Portugal has none that are open.
4. **Radio:** open scanner and WebSDR feeds, subject to each site's terms.
5. **Spotting and crown fire** in the simulator.

The layers and the simulator are built to be useful on their own, so the extras can arrive one at a time.

## Where the data comes from

| Layer | Source |
| --- | --- |
| Fire, polar orbit | VIIRS 375 m, NASA FIRMS |
| Fire, geostationary | GOES, Meteosat, Himawari |
| Weather | Open-Meteo, ECMWF open data, DWD ICON |
| Land cover | ESA WorldCover or CORINE; COS in Portugal |
| Terrain | [source, to confirm] |
| Fire reports | Per country, added on zoom [list sources] |

Each layer shows when it was last refreshed. Data is refreshed by scheduled GitHub Actions, so a layer can be hours old. [Data verified on: date.]

Some things are deliberately not included: asset positions, internal agency data and anything behind a login. Load your own layer in your browser if you have access. Terms for each source are in `DATA.md`.

## What you can change

The settings on the main panel are meant to be changed: wind, moisture, ignition point, duration, crews and the prescription window for a burn. Portugal presets for the prescription come from published guidance, each with its source shown.

A second panel, **Assumptions**, holds the things most people leave alone: treated-ground speed, line-building rates, escape speed and alert delay, smoke emission values, number of runs. Each has a default and a **Reset** button, and anything you changed is marked **Edited**, so a result always says which numbers it used.

The model's core coefficients are fixed on purpose. They are what was calibrated (see `tools/calibration`).

## What the simulator can and cannot do

- It uses a Rothermel-style spread model with an elliptical shape, run many times with varied wind and moisture, on a grid.
- Treated ground burns at 25% speed (editable), and line-building rates are examples. Change them to your own.
- Smoke is a screening estimate on flat ground with steady wind. It gives an order of magnitude, not a forecast.
- Prescription limits in the burn planner are placeholders, not official limits.
- Reconstruct gives leads, not findings. Near is not cause.
- Spotting and crown fire are optional and slower. [Not in version 1.]
- Known issue: wind sensitivity still needs calibration against real fires.

## Supported versions

[List the browsers tested, and the Node.js version for running locally.]

## Contributing and ideas

Ideas and bug reports go in the Issues tab. Parked ideas live there too, with the label `parked`. Please say which place and which fire you tried.

## About

- Author: Soraya Imperial ([@soraimperial](https://github.com/soraimperial)), independent. Not affiliated with any agency.
- Licence: AGPL-3.0. Free and open. If you change Argus and share it, or run your changed version as a website, you share your source under the same licence. See `LICENSE`.
- Data licences: each source keeps its own terms, listed in `DATA.md`. Open-Meteo is non-commercial, CC BY 4.0.
- Credit: [list data and library credits]
