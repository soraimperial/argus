# Data sources and terms

Each source keeps its own licence. Nothing goes into Argus before it has a row here with its terms checked.
"Checked" says whether someone opened the terms page. Rows marked "to check" are not cleared for release.

| Data | Source | Terms (as understood) | Checked |
| --- | --- | --- | --- |
| Weather (live and history) | Open-Meteo | Free API for non-commercial use (no ads, subscriptions or paid products), under 10,000 calls a day, CC BY 4.0 attribution | Yes, terms page read 2026-12-10 |
| Weather since the season start, for the fire weather index | Open-Meteo Historical Forecast API: hourly temperature, humidity, wind and rain, in squares of about 10 km | As above. A long request counts as several calls (a year as about 10), so the browser keeps the fuel moisture and only downloads new days | Terms as above; access check passed 2026-12-13 |
| Upper-air weather for soundings and charts | Open-Meteo forecast API (ECMWF IFS 0.25°, GFS, ICON): temperature, dew point, wind and height at pressure levels | As the Open-Meteo rows above. A request with more than 10 variables counts as several calls | Yes, documentation and terms read 2026-12-22; reading from a page checked with `tools/probe` the same day |
| Ensemble weather for the meteogram | Open-Meteo Ensemble API (ECMWF IFS 0.25° with 51 members; GFS and ICON ensembles) | As above. Only about three days of past data are kept | Yes, documentation and terms read 2026-12-22; reading from a page checked with `tools/probe` the same day |
| Air quality for the fire tab | Open-Meteo Air Quality API (Copernicus CAMS European forecast about 11 km and CAMS global about 45 km): PM10, PM2.5, carbon monoxide | As the Open-Meteo rows above (CC BY 4.0), plus a clear credit to the CAMS data with the citation text from the API page. Model forecast, not measurement; the page does not say whether fire smoke is included | Documentation and licence read 2026-12-22 (pricing page not read); reading from a page checked with `tools/probe` the same day |
| Forecast fields for weather maps (not used yet) | ECMWF open data, GRIB2 files (pressure, 500 hPa height, 850 hPa temperature, wind), to be cut into small files by a scheduled job | CC BY 4.0 and the ECMWF Terms of Use. Credit has five parts: copyright line, source, licence statement with link, the no-liability disclaimer, and whether the data were modified | Terms read 2026-12-22; a page can read the index files and byte ranges (probe, same day). The files need a decoder, so nothing is used yet |
| Fire detections, polar orbit | NASA FIRMS (VIIRS 375 m) | Open data, free map key needed, credit NASA | To check |
| Fire detections, geostationary | GOES, Meteosat (EUMETSAT), Himawari | Varies by agency | To check |
| Reanalysis weather for calibration | ERA5 (Copernicus), via Open-Meteo | Copernicus licence, credit required | To check |
| Country outlines | Natural Earth 1:10m admin 0 countries, simplified, shipped in `regions/world/countries.geojson`; only used to word the message for a click outside the map | Public domain | Yes, terms page read 2026-12-12 |
| Irrigated land, Portugal | CORINE Land Cover 2012, class 212, DGT WMS; read by the simulator | Service states no fees or access conditions | Yes, service description read 2026-12-12 |
| Land cover, global | ESA WorldCover or CORINE | Open, credit required | To check |
| Land cover, Portugal | COS2025 (DGT), map pictures from its WMS; read by the simulator | Open data on dados.gov.pt | To check licence text |
| Burnt-area perimeters, Portugal | ICNF | Open data, free to use (the ICNF's own terms, not a Creative Commons licence); downloadable or through WMS/WFS. Credit required in the form "ICNF, layer name, URL used, download date". Data are indicative only and may be withdrawn or restricted without notice. A layer may carry its own terms. The terms say nothing on shipping copies: read it live or in the user's own browser, never in this repository, until that is settled | Yes, terms text read 2026-12-20; each layer's own metadata still to check |
| Fire danger classes by FWI (limits and wording), Portugal | IPMA, kept in `regions/portugal/fwi-classes.json`; Argus does not use IPMA's own FWI values | Free to copy or use for personal or public use with no profit-making or offensive purpose; the source must always be named; IPMA's logo is to be shown with a link to IPMA's site wherever its information appears. English wording is Argus's own translation | Yes, IPMA copyright statement read 2026-12-21; logo and credit line not yet on the page |
| Aerial photos, Portugal | DGT Ortofotos 25 cm 2025, WMS (shown, not read) | CC BY 4.0, credit DGT | Yes: dados.gov.pt record read 2026-12-12 |
| Recent satellite pictures, world | NASA GIBS, Harmonized Landsat Sentinel-2 (shown, not read) | NASA open data; acknowledgment requested | Partly: the GIBS page itself not read yet |
| Terrain | Mapterhorn elevation tiles (Copernicus GLO-30 worldwide; DGT for mainland Portugal) | No licence of its own: each source keeps its licence (GLO-30 free with a required notice; DGT CC BY 4.0). Endpoint may be used by other sites, no rate limit, no uptime promise; keeps request data up to 30 days | Partly: Mapterhorn FAQ and Copernicus notice read 2026-12-12; DGT licence to check |

The machine-readable list is in `regions/*/layers.json`; run the access check in `tools/probe` before marking a layer as checked.

Open-Meteo's non-commercial limit is why Argus has no ads and no paid tier.
