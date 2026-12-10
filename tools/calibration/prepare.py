"""Turn your fire list and GIS layers into one small .npz per fire.

Inputs (all in or reprojectable to one metric CRS; default EPSG:3763, PT-TM06):
  fires.csv        id, lat, lon, start_utc [, end_utc]      (ignition point and time)
  perimeters       any file geopandas reads (GPKG/SHP) with a column 'id' matching fires.csv
  dem.tif          terrain height in metres
  landcover.tif    land cover codes (rasterise your COS/CORINE in QGIS first)
  crosswalk.csv    code,class   class 0 = cannot burn (water, urban), 1..K = fuel classes
"""
import argparse, os, numpy as np, pandas as pd
import rasterio, geopandas as gpd
from rasterio import features, warp
from rasterio.transform import from_origin
from pyproj import Transformer
import weather

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fires", required=True); ap.add_argument("--perimeters", required=True)
    ap.add_argument("--dem")
    ap.add_argument("--lcp", help="LANDFIRE-style landscape file (or a GeoTIFF made from it): band 1 elevation, band 4 fuel model. Replaces --dem and --landcover.")
    ap.add_argument("--lcp-elev-scale", type=float, default=1.0, help="0.3048 if the LCP elevation is in feet")
    ap.add_argument("--landcover", help="one land cover raster for all fires")
    ap.add_argument("--landcover-list", help="CSV year,path: one raster per edition (COS1995, COS2007...). The newest edition BEFORE each fire is used, so burnt ground is not read as shrub.")
    ap.add_argument("--crosswalk", help="code,class (default for every edition; an editions.csv column named crosswalk overrides it per edition)"); ap.add_argument("--out", default="fires_npz")
    ap.add_argument("--crs", default="EPSG:3763"); ap.add_argument("--max-side", type=int, default=110)
    ap.add_argument("--min-cs", type=float, default=50.0)
    ap.add_argument("--no-weather", action="store_true", help="skip Open-Meteo (testing)")
    a = ap.parse_args(); os.makedirs(a.out, exist_ok=True)
    fires = pd.read_csv(a.fires); per = gpd.read_file(a.perimeters).to_crs(a.crs)
    cwmaps = {}
    def cwfor(path):
        path = path if isinstance(path, str) and path else a.crosswalk
        if path not in cwmaps:
            cw = pd.read_csv(path); cwmaps[path] = dict(zip(cw.code, cw["class"]))
        return cwmaps[path]
    unmapped = {}
    to_m = Transformer.from_crs("EPSG:4326", a.crs, always_xy=True)
    dem = rasterio.open(a.lcp or a.dem)
    if a.lcp: eds = [type("E", (), dict(year=0, path=a.lcp))()]
    elif a.landcover_list: eds = sorted(pd.read_csv(a.landcover_list).itertuples(index=False), key=lambda r: r.year)
    elif a.landcover: eds = [type("E", (), dict(year=0, path=a.landcover))()]
    else: raise SystemExit("give --landcover or --landcover-list")
    def pick(year):
        before = [e for e in eds if e.year < year]
        return before[-1] if before else eds[0]
    for _, f in fires.iterrows():
        g = per[per["id"].astype(str) == str(f["id"])]
        if g.empty: print("no perimeter", f["id"]); continue
        x0, y0, x1, y1 = g.total_bounds; m = 0.25 * max(x1 - x0, y1 - y0) + 500
        x0 -= m; y0 -= m; x1 += m; y1 += m
        cs = max(a.min_cs, (max(x1 - x0, y1 - y0)) / a.max_side)
        nx = int(np.ceil((x1 - x0) / cs)); ny = int(np.ceil((y1 - y0) / cs))
        tr = from_origin(x0, y1, cs, cs)
        burnt = features.rasterize(((geom, 1) for geom in g.geometry), (ny, nx), transform=tr, fill=0, dtype="uint8").astype(bool)
        Z = np.zeros((ny, nx), "float32"); C = np.zeros((ny, nx), "float32")
        warp.reproject(rasterio.band(dem, 1), Z, dst_transform=tr, dst_crs=a.crs, resampling=warp.Resampling.average)
        Z *= a.lcp_elev_scale
        ed = pick(int(str(f["start_utc"])[:4])); cwmap = cwfor(getattr(ed, "crosswalk", None))
        with rasterio.open(ed.path) as lc:
            warp.reproject(rasterio.band(lc, 4 if a.lcp else 1), C, dst_transform=tr, dst_crs=a.crs, resampling=warp.Resampling.nearest)
        codes, inv = np.unique(C.astype("int64"), return_inverse=True)
        lut = np.array([cwmap.get(int(c), -1) for c in codes]); cls = lut[inv].reshape(C.shape)
        for c, l in zip(codes, lut):
            if l < 0: unmapped.setdefault((ed.year, int(c)), 0); unmapped[(ed.year, int(c))] += int((C == c).sum())
        cls = np.where(cls < 0, 0, cls).astype("int8")
        px, py = to_m.transform(f["lon"], f["lat"])
        sx, sy = int((px - x0) / cs), int((y1 - py) / cs)
        if not (0 <= sx < nx and 0 <= sy < ny): print("ignition outside grid", f["id"]); continue
        obs = np.nan
        if "end_utc" in f and isinstance(f["end_utc"], str):
            obs = (pd.Timestamp(f["end_utc"]) - pd.Timestamp(f["start_utc"])).total_seconds() / 3600
        if a.no_weather:
            sp, wd, rh = np.full(96, 20.0), np.full(96, 270.0), np.full(96, 40.0)
        else:
            try: sp, wd, rh = weather.fetch(f["lat"], f["lon"], f["start_utc"])
            except Exception as e: print("weather failed", f["id"], e); continue
        np.savez_compressed(os.path.join(a.out, f"{f['id']}.npz"), Z=Z, cls=cls, burnt=burnt,
            src=np.array([[sx, sy]]), cs=cs, speed=sp, wdir=wd, rh=rh, obs_hours=obs,
            year=int(str(f["start_utc"])[:4]), fid=str(f["id"]))
        print("ok", f["id"], f"{ny}x{nx} cs={cs:.0f} m, burnt={burnt.sum()*cs*cs/1e4:.0f} ha")
    if unmapped:
        print("WARNING: codes not in the crosswalk were treated as unburnable (edition year, code, cells):")
        for k, n in sorted(unmapped.items(), key=lambda kv: -kv[1])[:20]: print("  ", k, n)
if __name__ == "__main__": main()
