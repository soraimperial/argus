"""Fit Argus spread parameters to past fires.

Stage 1  SHAPE: for each fire, run the simulator from the ignition, stop when it has burnt
         as many cells as the real fire, and compare the two shapes (IoU). This fits the
         ellipse elongation, the slope effect and one multiplier per fuel class, and it needs
         no knowledge of when the fire stopped (suppression, nights and rain hide that).
Stage 2  SPEED: for fires with a known start and end time, compare how long the simulator
         needs against how long the fire took. Fits base rate and wind response.
Checks   wind monotonicity (more wind must not shrink the fire) and held-out fires, and
         whether the p10-p90 band contains the real area.
"""
import argparse, glob, json, os, sys, time
import numpy as np
from scipy.optimize import minimize
import engine as E, score as S

def load(d):
    out = []
    for f in sorted(glob.glob(os.path.join(d, "*.npz"))):
        z = np.load(f, allow_pickle=True)
        out.append(dict(fid=str(z["fid"]), year=int(z["year"]), Z=z["Z"].astype("float64"), cls=z["cls"],
                        burnt=z["burnt"], src=z["src"], cs=float(z["cs"]), speed=z["speed"], wdir=z["wdir"],
                        rh=z["rh"], obs_hours=float(z["obs_hours"]), ha=float(z["burnt"].sum() * float(z["cs"]) ** 2 / 1e4)))
    return out

def split(fires, frac=0.7, seed=1):
    rng = np.random.default_rng(seed); idx = rng.permutation(len(fires)); k = int(frac * len(fires))
    return [fires[i] for i in idx[:k]], [fires[i] for i in idx[k:]]

def fuel_grid(cls, fac):
    return np.asarray(fac)[np.clip(cls, 0, len(fac) - 1)].astype("float64")

def vec_to_params(v, K, base):
    p = dict(base); p["ew"], p["slope_c"], p["lwmax"] = float(v[0]), float(v[1]), float(v[2])
    fac = [0.0, 1.0] + [float(np.exp(x)) for x in v[3:3 + K - 1]]
    return p, fac

def run_fire(f, p, fac, tmax=4320.0):
    tab = E.make_table(f["speed"], f["wdir"], f["rh"], p)
    return E.arrival_times(f["Z"], fuel_grid(f["cls"], fac), f["src"], tab, f["cs"], p, tmax)

def shape_scores(fires, p, fac):
    out = []
    for f in fires:
        T = run_fire(f, p, fac)
        m, _ = E.area_matched(T, int(f["burnt"].sum()))
        out.append(S.iou(m, f["burnt"]))
    return np.array(out)

def weights(fires, mode):
    if mode == "equal":
        return np.ones(len(fires))
    cl = [S.size_class(f["ha"]) for f in fires]
    n = {c: cl.count(c) for c in set(cl)}
    return np.array([1.0 / n[c] for c in cl]) * len(fires) / len(n)

def fit_shape(train, K, base, wmode, maxiter):
    w = weights(train, wmode)
    def loss(v):
        p, fac = vec_to_params(v, K, base)
        return float(np.sum(w * (1 - shape_scores(train, p, fac))) / w.sum())
    x0 = np.array([1.0, 2.2, 8.0] + [0.0] * (K - 1))
    bnds = [(0.2, 2.5), (0.0, 4.0), (2.5, 16.0)] + [(-2.5, 1.5)] * (K - 1)
    r = minimize(loss, x0, method="Powell", bounds=bnds, options=dict(maxiter=maxiter, xtol=1e-2, ftol=1e-3))
    return r.x, r.fun

def fit_speed(train, p0, fac, maxiter):
    fs = [f for f in train if np.isfinite(f["obs_hours"]) and f["obs_hours"] > 0]
    if len(fs) < 5:
        return None, len(fs)
    def sim_hours(f, p):
        T = run_fire(f, p, fac); _, thr = E.area_matched(T, int(f["burnt"].sum())); return thr / 60.0
    def loss(v):
        p = dict(p0); p["kr"], p["bw"] = float(v[0]), float(v[1])
        r = [np.log(max(sim_hours(f, p), 0.05) / f["obs_hours"]) for f in fs]
        return float(np.mean(np.square(r)))
    r = minimize(loss, [p0["kr"], p0["bw"]], method="Nelder-Mead",
                 bounds=[(0.3, 6.0), (0.0, 1.5)], options=dict(maxiter=maxiter, xatol=1e-2, fatol=1e-3))
    return r.x, len(fs)

def wind_check(p, fac_flat=1.0):
    """Flat uniform land, 6 h: burnt area for rising wind. Must not decrease."""
    n = 130; Z = np.zeros((n, n)); fuel = np.full((n, n), fac_flat); src = [[n // 2, n // 2]]
    areas = []
    for u in [5, 10, 15, 20, 30, 40, 50]:
        tab = E.make_table(np.full(8, u), np.full(8, 270.0), np.full(8, 40.0), p)
        T = E.arrival_times(Z, fuel, src, tab, 100.0, p, 360.0)
        areas.append(float((T <= 360).sum() * 100.0 * 100.0 / 1e4))
    ok = all(b >= a * 0.98 for a, b in zip(areas, areas[1:]))
    return ok, areas

def repair_wind(p):
    """If more wind shrinks the fire, steepen the wind response (pw) until it no longer does.
    kr is rescaled so the head rate at 20 km/h is unchanged."""
    ok, _ = wind_check(p)
    if ok: return p, False
    q = dict(p); ref = 1 + p["bw"] * 20 ** p["pw"]
    for pw in np.arange(p["pw"] + 0.1, 2.61, 0.1):
        q["pw"] = float(pw); q["kr"] = p["kr"] * ref / (1 + q["bw"] * 20 ** pw)
        if wind_check(q)[0]: return q, True
    return q, True

def band_coverage(fires, p, fac, n=30, seed=2):
    """Share of fires whose real area lies inside the p10-p90 band of a perturbed-weather ensemble
    run for the fire's known duration."""
    rng = np.random.default_rng(seed); hits = tot = 0
    for f in fires:
        if not np.isfinite(f["obs_hours"]): continue
        areas = []
        for _ in range(n):
            g = dict(f); g["speed"] = f["speed"] * np.exp(rng.normal(0, 0.25))
            g["wdir"] = f["wdir"] + rng.normal(0, 15)
            q = dict(p); q["kr"] = p["kr"] * np.exp(rng.normal(0, 0.15))
            T = run_fire(g, q, fac, 60.0 * f["obs_hours"])
            areas.append((T <= 60.0 * f["obs_hours"]).sum() * f["cs"] ** 2 / 1e4)
        lo, hi = np.percentile(areas, [10, 90]); tot += 1; hits += int(lo <= f["ha"] <= hi)
    return (hits / tot if tot else None), tot

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("dir"); ap.add_argument("--out", default="calibration.json")
    ap.add_argument("--weights", choices=["equal", "tiers"], default="tiers",
                    help="tiers: small, medium and large fires count equally (default)")
    ap.add_argument("--min-ha", type=float, default=0.0, help="ignore fires smaller than this")
    ap.add_argument("--maxiter", type=int, default=6)
    a = ap.parse_args()
    fires = [f for f in load(a.dir) if f["ha"] >= a.min_ha]
    if len(fires) < 10: sys.exit("need at least 10 fires")
    K = int(max(f["cls"].max() for f in fires)); train, test = split(fires)
    base = dict(E.DEFAULTS); t0 = time.time()
    print(f"{len(fires)} fires ({len(train)} train, {len(test)} held out), {K} fuel classes")
    p_def, fac_def = vec_to_params(np.array([1.0, 2.2, 8.0] + [0.0] * (K - 1)), K, base)
    before = shape_scores(test, p_def, fac_def)
    v, fval = fit_shape(train, K, base, a.weights, a.maxiter)
    p, fac = vec_to_params(v, K, base)
    after = shape_scores(test, p, fac)
    print("fitted:", {k: round(p[k], 2) for k in ("ew", "slope_c", "lwmax")}, "fuel factors (class 1 = 1):", [round(x, 2) for x in fac[2:]])
    print(f"shape on held-out fires: IoU {before.mean():.2f} -> {after.mean():.2f}  ({time.time()-t0:.0f} s)")
    sp, n_sp = fit_speed(train, p, fac, 80)
    if sp is not None:
        p["kr"], p["bw"] = float(sp[0]), float(sp[1]); print(f"speed fitted on {n_sp} timed fires: kr={p['kr']:.2f} bw={p['bw']:.3f}")
    else:
        print(f"speed not fitted (only {n_sp} fires with start and end times, need 5)")
    p, repaired = repair_wind(p)
    if repaired:
        print(f"wind response was not monotone: raised exponent to {p['pw']:.1f}")
        if sp is not None:
            sp2, _ = fit_speed(train, p, fac, 60)
            p["kr"], p["bw"] = float(sp2[0]), float(sp2[1])
    ok, areas = wind_check(p)
    print("wind check (areas 5..50 km/h, ha):", [round(x) for x in areas], "PASS" if ok else "FAIL: more wind gives a smaller fire")
    cov, nc = band_coverage(test, p, fac)
    print("p10-p90 band contains the real area:", "n/a (no timed held-out fires)" if cov is None else f"{cov:.0%} of {nc} fires (aim ~80%)")
    rows = {}
    for f, s0, s1 in zip(test, before, after): rows.setdefault(S.size_class(f["ha"]), []).append((s0, s1))
    for c, r in sorted(rows.items()): print(f"  {c}: n={len(r)}  IoU {np.mean([x[0] for x in r]):.2f} -> {np.mean([x[1] for x in r]):.2f}")
    json.dump(dict(params=p, fuel_factors=fac[1:], n_fires=len(fires), n_train=len(train), n_test=len(test),
                   iou_before=float(before.mean()), iou_after=float(after.mean()), wind_check_pass=ok,
                   band_coverage=cov, years=[min(f["year"] for f in fires), max(f["year"] for f in fires)],
                   note="Parameters of the Argus lite spread engine, fitted to past fires. Simulation is not reality."),
              open(a.out, "w"), indent=2)
    print("written", a.out)
if __name__ == "__main__": main()
