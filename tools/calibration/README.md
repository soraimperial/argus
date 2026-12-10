# Argus calibration

Fits the Argus lite spread engine to past fires. Python 3.10+.

    pip install numpy scipy numba pandas requests rasterio geopandas shapely pyproj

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

## 3. Fit
    python calibrate.py fires_npz --out calibration.json

Prints held-out overlap before and after, the wind check, and the p10-p90 band coverage. Fires are
split 70/30 at random; the 30% are never used for fitting.

## 4. Test the tool itself on invented fires
    python make_synthetic.py 80 synth 0     # 0 = clean weather, 1 = realistic noise
    python calibrate.py synth

## Feeding the result back
`calibration.json` holds the fitted numbers. The browser engine reads it at start-up and the page
shows "calibrated on N fires, YEARS". Keep the file, the fire list and this script in the repository
(tag the release) so every result can be traced to a calibration.
