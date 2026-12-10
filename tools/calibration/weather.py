"""Hourly weather at a fire's ignition point from the Open-Meteo archive (ERA5-based).
Free, non-commercial use: keep the cache, do not call it twice for the same fire."""
import json, os, datetime as dt
import numpy as np
URL = "https://archive-api.open-meteo.com/v1/archive"

def fetch(lat, lon, start_utc, hours=96, cache_dir="cache", model="era5"):
    import requests
    os.makedirs(cache_dir, exist_ok=True)
    t0 = dt.datetime.fromisoformat(start_utc.replace("Z", "")).replace(minute=0, second=0, microsecond=0)
    t1 = t0 + dt.timedelta(hours=hours)
    key = os.path.join(cache_dir, f"{model}_{lat:.3f}_{lon:.3f}_{t0:%Y%m%d%H}_{hours}.json")
    if os.path.exists(key):
        d = json.load(open(key))
    else:
        r = requests.get(URL, params=dict(latitude=lat, longitude=lon,
                start_date=t0.date().isoformat(), end_date=t1.date().isoformat(),
                hourly="wind_speed_10m,wind_direction_10m,relative_humidity_2m",
                wind_speed_unit="kmh", timezone="UTC", models=model), timeout=60)
        r.raise_for_status()
        d = r.json(); json.dump(d, open(key, "w"))
    times = [dt.datetime.fromisoformat(s) for s in d["hourly"]["time"]]
    i0 = next(i for i, t in enumerate(times) if t >= t0)
    sl = slice(i0, i0 + hours)
    f = lambda k: np.array([np.nan if v is None else v for v in d["hourly"][k][sl]], float)
    sp, wd, rh = f("wind_speed_10m"), f("wind_direction_10m"), f("relative_humidity_2m")
    ok = ~(np.isnan(sp) | np.isnan(wd) | np.isnan(rh))
    if ok.sum() < 6:
        raise ValueError("not enough weather hours")
    # fill small gaps by nearest valid hour
    idx = np.where(ok)[0]
    near = idx[np.abs(np.arange(len(sp))[:, None] - idx[None, :]).argmin(1)]
    return sp[near], wd[near], rh[near]
