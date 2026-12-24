# Building outlines for Portugal

Joins the building outlines of OpenStreetMap and Microsoft, without duplicates, and compares them with the LiDAR building map of
mainland Portugal. The method and its results are in [EXPOSURE.md](../../EXPOSURE.md). OpenStreetMap is incomplete in many villages;
Microsoft's outlines are drawn by a computer from aerial and satellite pictures, so some are missing, false or merged.

```
python tools/buildings/fetch.py sources/buildings -7.73 40.28 -7.64 40.36
python tools/buildings/merge.py sources/buildings loriga -7.73 40.28 -7.64 40.36
python tools/buildings/test_buildings.py
```

`fetch.py` needs only Python; the other two need GDAL and shapely. The box is west, south, east, north in degrees.
The first run downloads about 440 MB, nearly all of it the OpenStreetMap file of Portugal, which serves every box.

The LiDAR map is downloaded by hand ([zip, 751 MB](https://geo2.dgterritorio.gov.pt/lidar/MConst_LiDAR2024_PTcont-gpkg.zip)): put
`MConst_LiDAR2024_PTcont.gpkg` in the same folder. Without it that step is skipped. A result that has verdicts is never replaced: choose another name.

The result is `loriga.gpkg`:

| Layer | Field | Meaning |
|---|---|---|
| `buildings` | `src` | `osm`, `microsoft` or `lidar` (shapes that only LiDAR shows; neighbours can be joined, and tanks or chimneys are included) |
| | `kind` | OpenStreetMap's `building` value; `parking` for every car park |
| | `height` | metres, only where the source gives one |
| | `lidar` | share of the outline that LiDAR covers, 0 to 1; 0 = not seen by LiDAR |
| | `part` | 1 = the part of a larger shape that no other source has; it can be a separate building or the edge of one already there |
| | `doubt` | `cemetery`, `green`, `water`, `parking` or `road`: only one source shows the shape, and at least half of it lies on such a place in OpenStreetMap |
| | `check` | 1 = a Microsoft outline that overlaps OpenStreetMap by 5 to 30 % of its area, or a part from Microsoft |
| | `sample` | 1 = one of 50 outlines picked at random from Microsoft, and 50 from LiDAR alone, to compare with a photograph |
| | `verdict` | empty, for the person who checks |
| `removed` | `why` | `same as OpenStreetMap` or `repeated in Microsoft` |

The rules are in `merge.py`. The limit of 30 % is a choice of this tool; the counts for 10, 20 and 50 % are printed with the result.

## The whole mainland

```
python tools/buildings/fetch.py sources/buildings -9.6 36.9 -6.1 42.2
python tools/buildings/fetch_uses.py sources/buildings portugal -9.6 36.9 -6.1 42.2
python tools/buildings/build.py sources/buildings portugal
python tools/buildings/test_build.py
```

Before that, download by hand the land use map COS 2025 ([zip, 876 MB](https://geo2.dgterritorio.gov.pt/cos/S2/COS2025/COS2025v1-S2-gpkg.zip)) into the same folder; it does not need to be unzipped.
The first command downloads about 490 MB more. The second reads the lists of schools, hotels and local accommodation. The build uses only the lists named in `PUBLISHED` (`build.py`), and
local accommodation has no name, because many are homes and the name can be that of a person. The third needs about 10 GB of free disk; it can be stopped and started again, and goes on where it was. To start from zero, delete the folder
`sources/buildings/portugal`. It writes `buildings-portugal.gpkg` (fields as above, with `floors`, `use`, `name`, `capacity`, `places`, and `land`, the kind of area of COS 2025), `tiles/` (map squares for the web page) and `summary.json`.

`python tools/buildings/pack.py sources/buildings/portugal CREDITS` makes the file to publish, `buildings-portugal.gpkg.zip`: corners rounded to about 1 cm and zipped, with the text file CREDITS inside.
The published data are in a repository of their own, `wildfire-exposed-assets`: `tiles/` in its root, the zip in its releases.

## Uses, names and capacity

```
python tools/buildings/fetch_uses.py sources/buildings loriga -7.73 40.28 -7.64 40.36
python tools/buildings/uses.py sources/buildings loriga loriga
python tools/buildings/test_uses.py
```

`fetch_uses.py` reads the lists of schools and tourist lodging for a box into `loriga-places.json`. `uses.py` attaches them, and the places of OpenStreetMap, to the buildings of `loriga.gpkg` and writes
`loriga-uses.gpkg`; the last word is the name of the list, so one national list can serve every area. The first run takes some minutes, to take the places of the whole OpenStreetMap file out once (`osm-places.gpkg`).

| Layer | Field | Meaning |
|---|---|---|
| `buildings` | `use`, `name` | empty = unknown |
| | `capacity` | beds or guests |
| | `use_src`, `use_how` | the source, and the rule by which it was attached (EXPOSURE.md 3.3) |
| | `places` | number of places in the building |
| `places` | `how`, `buildings` | the rule, and to how many buildings it was attached |

## Energy sites, whole country

```
python tools/buildings/fetch_sites.py sources/buildings
python tools/buildings/sites.py sources/buildings
python tools/buildings/test_sites.py
```

The result is `energy-sites.gpkg` (method and numbers: EXPOSURE.md 3.8 and 4.4):

| Layer | Content |
|---|---|
| `areas` | outlines of COS 2025 (`src` = `cos`) with the plants of DGEG on them, then the outlines that only DGEG has and that are licensed to operate (`dgeg`) |
| `planned` | the outlines that only DGEG has, without an operating licence: probably not built |
| `points` | every wind turbine, and plants without an outline |
| `dgeg` | the outlines of DGEG as published |

`operating` is 1 when DGEG records an operating licence and 0 when it does not; empty = no DGEG plant there. `plants` counts the plants on an outline, and
`parts` the outlines that share a plant, whose `power_kva` is that of the whole plant.

## Sources

| Source | Licence | Credit |
|---|---|---|
| [Microsoft GlobalMLBuildingFootprints](https://github.com/microsoft/GlobalMLBuildingFootprints), index of 12 November 2026 | CDLA Permissive 2.0, as stated in its repository | Microsoft |
| [OpenStreetMap](https://www.openstreetmap.org/copyright), daily file of Portugal by [Geofabrik](https://download.geofabrik.de/europe/portugal.html) | ODbL 1.0 | © OpenStreetMap contributors |
| [Mapa de Construções LiDAR 2024](https://dados.gov.pt/pt/datasets/mapa-de-construcoes-lidar-2024) | CC BY | Direção-Geral do Território |
| Schools, `RedeEscolar_mapa` | none stated, and no notice against reuse; reuse of what public bodies publish online needs no authorisation ([Law 26/2016](https://www.pgdlisboa.pt/leis/lei_mostra_articulado.php?nid=2591&tabela=leis), article 21) | Rede Escolar (`agse.esri`), with the date read |
| [Hotels](https://dados.gov.pt/pt/datasets/empreendimentos-turisticos-existentes-6) | CC BY | Turismo de Portugal |
| [Local accommodation](https://www.arcgis.com/home/item.html?id=4e62eb1977564991bd01e61d7aa8266f) | CC BY 4.0 | Turismo de Portugal |
| [COS 2025](https://dados.gov.pt/pt/datasets/carta-de-uso-e-ocupacao-do-solo-cos-serie-2-2018v4-2025v1) | CC BY | Direção-Geral do Território |
| [COS 2025](https://dados.gov.pt/pt/datasets/carta-de-uso-e-ocupacao-do-solo-cos-serie-2-2018v4-2025v1), land use | CC BY | Direção-Geral do Território |
| Energy plants, DGEG: [solar](https://dados.gov.pt/pt/datasets/centrais-solares), [hydro](https://dados.gov.pt/pt/datasets/centrais-hidricas), [wind](https://dados.gov.pt/pt/datasets/centrais-eolicas), [thermal](https://dados.gov.pt/pt/datasets/centrais-termicas), [cogeneration](https://dados.gov.pt/pt/datasets/centrais-de-cogeracao) | CC BY | Direção-Geral de Energia e Geologia |

A file that contains OpenStreetMap data is shared under the ODbL.
