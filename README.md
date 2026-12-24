# Argus

**Open-source wildfire intelligence on one map: weather, fire danger, land and satellite layers, and a lite fire simulator. Free, in your browser.**

> [!WARNING]
> - Argus is an independent personal project. It is not affiliated with any agency, and it uses no internal or restricted information.
> - Everything modelled is **SIMULATION ≠ REALITY**. Results are for exploration and learning.
> - Coding was assisted by AI (Claude Code in VSC).
> - Fire Behaviour is modelled from known and verified equations. There is no AI Slop in fire behaviour, some decisions were made from my own empirical knowledge, only coding was AI-assisted.

**Status:** early development.

## Why Argus exists

To understand how a fire could behave, you open many tabs: weather models, fire danger indexes, land cover, terrain, satellite detections. Suddenly, you have 50 tabs open and need 3 screens to view all information at once. Argus congregates it all in one neat package.

The simulator is a lite, FlamMap/Farsite-like tool. It runs entirely in your browser. There is nothing to log in to and nothing to pay for. Weather, maps and land data come from public services, which your browser asks directly.

## What it does

For now, mainland Portugal only.

- **Vigil, follow real fires:** open wildfires and burns from ANEPC's public list, satellite hotspots (VIIRS), and experimental fire perimeters drawn from them. Each one shows its source and age.
- **Weather desk, in Vigil:** right-click anywhere (tap, on a phone) for meteograms, ensembles, model comparison, a sounding (tephigram or skew-T) with a plain-language reading, and fire danger: FWI with its sub-indices, HDW, C-Haines and IPMA's danger classes. Weather maps and rain radar on the map.
- **Map:** land cover, terrain in 3D, aerial photos, recent satellite pictures, and buildings you can click to see what they are.
- **Ignis, simulate one fire:** spread and fire behaviour numbers, like BehavePlus (average and worst case), and spread by hour like FlamMap or FARSITE, in a lighter form
- **Languages and look:** English and Portuguese, dark mode as normal and a light "blinding mode".

## Install

There is nothing to install. Open it in a browser.

It needs an internet connection.

Developers: clone the repository, run `npm install`, then `npm run check` for the tests. The page is plain files: serve the repository folder with any local web server and open `site/`. Nobody else needs this.

## First-time use

1. In **Vigil**, click a fire, a hotspot or a building to see what it is. Right-click anywhere (tap, on a phone) for the weather there.
2. In **Ignis**, click where the fire starts, choose the settings, and click **Run**.
3. Change the mode, the moisture, the hours or the weather model and run it again.

## Where it is going

Not built yet. Some tabs are already in the menu, in grey, for what comes next:

- assets and escape routes
- protect this area: where to treat so fewer fires reach a village, in the spirit of FlamMap's treatment optimisation (TOM)
- reconstruct a fire start from satellite detection times, with a list of nearby features to look at
- prescribed burn planner, with a 3D map, houses at risk and a simple smoke estimate (VSMOKE-style)
- can we hold it: line-building against fire growth
- risk overlay: weighted layers with a "why is this cell red" breakdown. It is an index, not a probability
- your own layers: WMS, WMTS and XYZ services or a GeoJSON file, saved in your browser and never uploaded
- use on a phone as an app, and offline for the simulator

Argus is inspired by the OSINT dashboards from the crypto and open-source intelligence world, such as OSIRIS and Pizzint, which pull many open signals into one "something could be going down" view. The same idea fits fire:

1. **Early warning:** a "conditions are lining up" view from meteorology and fire danger (FWI from IPMA and similar), which needs no new data beyond the layers above.
2. **News and posts:** open feeds (Mastodon, Bluesky, RSS), matched to a fire only when place, distance and time agree, and always labelled unverified.
3. **Spotting and crown fire** in the simulator.

The layers and the simulator are built to be useful on their own, so the extras can arrive one at a time.

## Where the data comes from

Some things are deliberately not included: asset positions, internal agency data and anything behind a login. Terms for each source are in `DATA.md`.


## What the simulator can and cannot do

- It uses a Rothermel spread model with a Dijkstra shortest-path computation on a grid.
- It models surface fire only: no crown fire, no spotting, no effect of suppression.
- How it works, step by step, with sources and tests: [SPREAD_MODEL.md](SPREAD_MODEL.md). The weather: [WEATHER.md](WEATHER.md). The experimental perimeters: [PERIMETERS.md](PERIMETERS.md). Buildings: [EXPOSURE.md](EXPOSURE.md).


## About

- Author: Soraya Imperial ([@soraimperial](https://github.com/soraimperial)).
- Licence: AGPL-3.0. Free and open. If you change Argus and share it, or run your changed version as a website, you share your source under the same licence. See `LICENSE`.
- Credit: if you share Argus or run a modified version as a website, keep the line "Based on Argus by Soraya Imperial (github.com/soraimperial/argus)" visible in the interface. See `NOTICE`.
- Data licences: each source keeps its own terms, listed in `DATA.md`.

