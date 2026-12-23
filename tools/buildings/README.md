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

| Source | Licence | Credit |
|---|---|---|
| [Microsoft GlobalMLBuildingFootprints](https://github.com/microsoft/GlobalMLBuildingFootprints), index of 12 November 2026 | CDLA Permissive 2.0, as stated in its repository | Microsoft |
| [OpenStreetMap](https://www.openstreetmap.org/copyright), daily file of Portugal by [Geofabrik](https://download.geofabrik.de/europe/portugal.html) | ODbL 1.0 | © OpenStreetMap contributors |
| [Mapa de Construções LiDAR 2024](https://dados.gov.pt/pt/datasets/mapa-de-construcoes-lidar-2024) | CC BY | Direção-Geral do Território |

A file that contains OpenStreetMap data is shared under the ODbL.
