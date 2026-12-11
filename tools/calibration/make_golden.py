"""Rebuild tests/fixtures/engine_golden.json from this engine.

The browser engine test (tests/engine.test.mjs) checks that site/js/engine.js gives the same
numbers as this Python engine. The inputs of each case (terrain, fuel, weather, ignition) are kept
in the fixture file; this script recomputes the outputs and adds the firebreak case if missing.

    python make_golden.py ../../tests/fixtures/engine_golden.json
"""
import json, sys
import numpy as np
from engine import DEFAULTS, make_table, arrival_times, area_matched


def firebreak_case():
    """Uniform fuel with a one-cell diagonal road: fire must not cross it."""
    n = 40
    fuel = np.ones((n, n))
    for y in range(n):
        for x in range(n):
            if x + y == 45:
                fuel[y, x] = 0.0
    return dict(name='diagonal_firebreak', ny=n, nx=n, cs=50.0, tmax=360.0, p=dict(DEFAULTS),
                src=[[15, 15]], speed=[25.0] * 6, wdir=[315.0] * 6, rh=[30.0] * 6,
                Z=[0.0] * (n * n), fuel=fuel.ravel().tolist())


def recompute(c):
    nx, ny = c['nx'], c['ny']
    tab = make_table(c['speed'], c['wdir'], c['rh'], c['p'])
    Z = np.asarray(c['Z'], float).reshape(ny, nx)
    fuel = np.asarray(c['fuel'], float).reshape(ny, nx)
    T = arrival_times(Z, fuel, c['src'], tab, c['cs'], c['p'], c['tmax'])
    reach = int((T < 1e8).sum())
    c['match_n'] = reach // 2
    _, thr = area_matched(T, c['match_n'])
    c.update(tab=tab.tolist(), T=[-1.0 if t >= 1e8 else float(t) for t in T.ravel()], reach=reach, thr=thr)
    return c


def main(path):
    cases = json.load(open(path, encoding='utf-8'))
    if not any(c['name'] == 'diagonal_firebreak' for c in cases):
        cases.append(firebreak_case())
    cases = [recompute(c) for c in cases]
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(cases, f)
    for c in cases:
        print(f"{c['name']}: {c['reach']} cells reached, half-area time {c['thr']:.1f} min")


if __name__ == '__main__':
    main(sys.argv[1])
