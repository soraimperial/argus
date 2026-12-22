# Comparison with IPMA's daily fire indices

Scripts behind section 4.4 of [WEATHER.md](../../WEATHER.md): Argus's FWI2025, driven by the weather of three models, against the
daily indices of IPMA (MF2 service, LSA SAF products), at the places in `places.json`. Node only, no packages.

```
node tools/comparison/fetch.mjs  <datadir>                      # download: one <id>.days.json per place (a few minutes)
node tools/comparison/analyse.mjs <datadir> [--figures docs/figures]   # statistics, tables, figures
```

- `fetch.mjs` reads IPMA through reference days 8 days apart (each answer holds 7 days before, the day, and 3 after) and runs
  `site/js/fwi.js` on the hourly weather of ICON, ECMWF IFS 0.25° and GFS from Open-Meteo's Historical Forecast API, from 1 January
  of the year (`--year`, default 2026). By default the ICON series is asked without naming a model, as in section 4.4; with
  `--named-icon` it is asked for `dwd_icon_seamless`, as the page does.
- `analyse.mjs` writes `stats.json` and `tables.md` (the four tables of section 4.4, as Markdown) into `<datadir>` and the seven
  SVG figures into `docs/figures/`.
- The services are IPMA's and Open-Meteo's; both may change, and a rerun on another day covers a different period. The data
  files are not kept in the repository.
