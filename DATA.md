# Data sources and terms

Each source keeps its own licence. Nothing goes into Argus before it has a row here with its terms checked.
"Checked" says whether someone opened the terms page. Rows marked "to check" are not cleared for release.

| Data | Source | Terms (as understood) | Checked |
| --- | --- | --- | --- |
| Weather (live and history) | Open-Meteo | Free API for non-commercial use (no ads, subscriptions or paid products), under 10,000 calls a day, CC BY 4.0 attribution | Yes, terms page read 2026-12-10 |
| Weather since the season start, for the fire weather index | Open-Meteo Historical Forecast API: hourly temperature, humidity, wind and rain, in squares of about 10 km | As above. A long request counts as several calls (a year as about 10), so the browser keeps the fuel moisture and only downloads new days | Terms as above; access check passed 2026-12-13 |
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
