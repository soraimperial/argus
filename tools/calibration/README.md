# Argus calibration

Prepares past fires for comparison with the Argus engine: one file per fire with perimeter, ignition, terrain, land cover and weather. Python 3.10+.

    pip install numpy pandas requests rasterio geopandas shapely pyproj

## 1. Prepare your inputs
- `fires.csv`: id, lat, lon, start_utc, end_utc (end_utc optional; it is only used for the speed stage)
- perimeters file (GPKG/SHP) with an `id` column matching fires.csv
- `dem.tif` (MDT, ground height in metres, one mosaic for the whole country) and one rasterised COS per edition, listed in `editions.csv` (columns year,path)
- Or, if you have an LCP: `--lcp file.lcp` replaces the terrain and land cover inputs (band 1 elevation, band 4 fuel model). If it will not open, convert it first with `gdal_translate file.lcp file.tif`. Add `--lcp-elev-scale 0.3048` if its elevation is in feet.
- Terrain can also come from a GeoTIFF made from your LCP (`--dem file.tif` reads band 1, the elevation). Elevation does not change over time, so this is fine for any fire year. Use `--lcp-elev-scale 0.3048` if it is in feet.
- `editions.csv` may have a third column `crosswalk` (a csv per edition), because COS codes and legends change between editions. Codes missing from a crosswalk are listed as a warning at the end, never silently dropped.
- `crosswalk.csv`: code,class (with an LCP, code = fuel model number). Class 0 = cannot burn, 1..K = fuel classes (K around 4 to 6)

## 2. Build one file per fire (fetches weather from Open-Meteo once, then caches it)
    python prepare.py --fires fires.csv --perimeters per.gpkg --dem dem.tif --landcover-list editions.csv --crosswalk crosswalk.csv --out fires_npz

## 3. Comparison and fitting
`score.py` has the overlap measures (intersection over union, Sørensen, size classes). The fitting and
comparison scripts for the Rothermel engine are not written yet; the earlier fitting script belonged to
a simpler engine that has been removed.
