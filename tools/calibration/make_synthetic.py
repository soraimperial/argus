"""Invent fires from KNOWN parameters, then check calibrate.py gets them back.
The weather the simulator sees is perturbed (as ERA5 versus a real fire would be)."""
import numpy as np, os, sys
from scipy.ndimage import gaussian_filter
import engine as E
TRUE = dict(E.DEFAULTS); TRUE.update(ew=1.4, slope_c=1.2, lwmax=6.0)
TRUE_FAC = [0.0, 1.0, 0.45, 1.8]
def make(n=40, out="synth", seed=5, noise=1.0):
    os.makedirs(out, exist_ok=True); rng = np.random.default_rng(seed)
    for i in range(n):
        ny = nx = 90; cs = 100.0
        Z = gaussian_filter(rng.standard_normal((ny, nx)), 9) * 900
        cls = np.digitize(gaussian_filter(rng.standard_normal((ny, nx)), 5), [-0.02, 0.03]) + 1
        cls = np.clip(cls, 1, 3).astype("int8")
        hrs = 60; spd = np.clip(rng.normal(22, 8) + rng.normal(0, 4, hrs), 2, 70)
        wd = (rng.uniform(0, 360) + np.cumsum(rng.normal(0, 4, hrs))) % 360
        rh = np.clip(rng.normal(35, 12) + rng.normal(0, 6, hrs), 8, 95)
        src = np.array([[int(rng.integers(30, 60)), int(rng.integers(30, 60))]])
        tab = E.make_table(spd, wd, rh, TRUE)
        fuel = np.asarray(TRUE_FAC)[cls]
        T = E.arrival_times(Z, fuel, src, tab, cs, TRUE, 60 * float(rng.uniform(3, 20)))
        burnt = T < 1e8
        if burnt.sum() < 15: continue
        hours = float(T[burnt].max() / 60)
        # what the calibration sees: noisy weather, rounded terrain
        spd_o = spd * np.exp(rng.normal(0, 0.2 * noise)); wd_o = wd + rng.normal(0, 12 * noise)
        np.savez_compressed(os.path.join(out, f"s{i:03d}.npz"), Z=Z.astype("float32"), cls=cls, burnt=burnt, src=src,
            cs=cs, speed=spd_o, wdir=wd_o, rh=rh, obs_hours=hours if i % 2 == 0 else np.nan, year=2000 + i % 25, fid=f"s{i:03d}")
if __name__ == "__main__": make(int(sys.argv[1]) if len(sys.argv) > 1 else 40, sys.argv[2] if len(sys.argv) > 2 else "synth", noise=float(sys.argv[3]) if len(sys.argv) > 3 else 1.0)
