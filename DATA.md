# Data sources and terms

Each source keeps its own licence. Nothing goes into Argus before it has a row here with its terms checked.
"Checked" says whether someone opened the terms page. Rows marked "to check" are not cleared for release.

| Data | Source | Terms (as understood) | Checked |
| --- | --- | --- | --- |
| Weather (live and history) | Open-Meteo | Free API for non-commercial use (no ads, subscriptions or paid products), under 10,000 calls a day, CC BY 4.0 attribution | Yes, terms page read 2026-12-10 |
| Fire detections, polar orbit | NASA FIRMS (VIIRS 375 m) | Open data, free map key needed, credit NASA | To check |
| Fire detections, geostationary | GOES, Meteosat (EUMETSAT), Himawari | Varies by agency | To check |
| Reanalysis weather for calibration | ERA5 (Copernicus), via Open-Meteo | Copernicus licence, credit required | To check |
| Land cover, global | ESA WorldCover or CORINE | Open, credit required | To check |
| Land cover, Portugal | COS (DGT) | Open data on dados.gov.pt | To check licence text |
| Burnt-area perimeters, Portugal | ICNF | Not confirmed as open. Keep in your own browser, never in this repository | To check |
| Fire danger (FWI), Portugal | IPMA | Not confirmed as open | To check |
| Terrain | Mapterhorn elevation tiles (Copernicus GLO-30 worldwide; DGT for mainland Portugal) | No licence of its own: each source keeps its licence (GLO-30 free with a required notice; DGT CC BY 4.0). Endpoint may be used by other sites, no rate limit, no uptime promise; keeps request data up to 30 days | Partly: Mapterhorn FAQ and Copernicus notice read 2026-12-12; DGT licence to check |

The machine-readable list is in `regions/*/layers.json`; run the access check in `tools/probe` before marking a layer as checked.

Open-Meteo's non-commercial limit is why Argus has no ads and no paid tier.
