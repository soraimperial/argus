"""Argus calibration engine: minimum-travel-time fire spread on a grid.

Rothermel-style head rate, Anderson ellipse and slope factor on a grid, with an
hourly weather table. The numbers that calibration fits are exposed as parameters.
"""
import heapq, math
import numpy as np
from numba import njit

# Default parameters. Anything in FIT_* is what calibration may change.
DEFAULTS = dict(
    kr=1.44,       # base head rate scale (m/min per unit of the wind term)
    bw=0.275,      # wind term: head rate ~ kr * (1 + bw * u**pw), u in km/h
    pw=1.0,
    km=0.5,        # moisture response to relative humidity
    ew=1.0,        # ellipse elongation scale
    slope_c=2.2,   # slope factor exp(clip(slope_c * slope, -1.2, 1.5))
    lwmax=8.0,     # cap on ellipse length/width; without it more wind can give a smaller fire
)

def _offsets():
    off = [(dx, dy) for dx in range(-2, 3) for dy in range(-2, 3)
           if (dx, dy) != (0, 0) and not (abs(dx) == 2 and abs(dy) == 2)]
    ox = np.array([o[0] for o in off]); oy = np.array([o[1] for o in off])
    return ox, oy
OFFX, OFFY = _offsets()
BEAR = np.degrees(np.arctan2(OFFX, -OFFY)) % 360

def _crossed():
    """Cells a step passes over, so fire cannot jump ground that cannot burn.
    THRU[k]: up to two cells the line crosses (all must burn), NTHRU[k] how many.
    SIDE[k]: the two cells meeting at the corner a diagonal step passes through
    (blocked only if both cannot burn); HASSIDE[k] = 1 for diagonal steps."""
    n = len(OFFX)
    thru = np.zeros((n, 2, 2), np.int64); nthru = np.zeros(n, np.int64)
    side = np.zeros((n, 2, 2), np.int64); hasside = np.zeros(n, np.int64)
    for k in range(n):
        dx, dy = int(OFFX[k]), int(OFFY[k]); sx, sy = int(np.sign(dx)), int(np.sign(dy))
        if abs(dx) == 2 and abs(dy) == 1: cells = [(sx, 0), (sx, sy)]
        elif abs(dx) == 1 and abs(dy) == 2: cells = [(0, sy), (sx, sy)]
        elif abs(dx) == 2: cells = [(sx, 0)]
        elif abs(dy) == 2: cells = [(0, sy)]
        else: cells = []
        for j, c in enumerate(cells): thru[k, j] = c
        nthru[k] = len(cells)
        if abs(dx) == 1 and abs(dy) == 1:
            side[k, 0] = (sx, 0); side[k, 1] = (0, sy); hasside[k] = 1
    return thru, nthru, side, hasside
THRU, NTHRU, SIDE, HASSIDE = _crossed()

def length_to_width(u_kmh):
    """Finney (1998, eq. 13); 0.4 of the 10 m wind is taken as midflame wind, in m/s."""
    u = 0.4 * u_kmh / 3.6
    return 0.936 * math.exp(0.2566 * u) + 0.461 * math.exp(-0.1548 * u) - 0.397

def make_table(speed, wdir, rh, p):
    """Hourly table: [direction fire spreads towards, head rate m/min, eccentricity]."""
    n = len(speed); t = np.zeros((n, 3))
    for i in range(n):
        u = max(float(speed[i]), 0.0)
        moist = min(max(math.exp(-p['km'] * (rh[i] - 40.0) / 40.0), 0.15), 2.0)
        head = p['kr'] * moist * (1.0 + p['bw'] * u ** p['pw'])
        L = min(max(length_to_width(p['ew'] * u), 1.0001), p['lwmax'])
        t[i] = ((wdir[i] + 180.0) % 360.0, head, math.sqrt(1.0 - 1.0 / (L * L)))
    return t

@njit(cache=True)
def _mtt(Z, fuel, src, tab, offx, offy, dist, bear, tmax, slope_c, thru, nthru, side, hasside):
    ny, nx = Z.shape
    T = np.full((ny, nx), 1e9)
    heap = [(0.0, 0)]; heap.pop()
    for k in range(src.shape[0]):
        T[src[k, 1], src[k, 0]] = 0.0
        heapq.heappush(heap, (0.0, src[k, 1] * nx + src[k, 0]))
    nh = tab.shape[0]
    while len(heap) > 0:
        t, idx = heapq.heappop(heap)
        y = idx // nx; x = idx % nx
        if t > T[y, x] + 1e-9:
            continue
        w = int(t // 60.0)
        if w > nh - 1:
            w = nh - 1
        tow = tab[w, 0]; rh = tab[w, 1]; e = tab[w, 2]
        for k in range(offx.shape[0]):
            x2 = x + offx[k]; y2 = y + offy[k]
            if x2 < 0 or y2 < 0 or x2 >= nx or y2 >= ny:
                continue
            fz = fuel[y2, x2]
            if fz <= 0.0:
                continue
            blocked = False
            for j in range(nthru[k]):
                if fuel[y + thru[k, j, 1], x + thru[k, j, 0]] <= 0.0:
                    blocked = True
            if hasside[k] == 1 and fuel[y + side[k, 0, 1], x + side[k, 0, 0]] <= 0.0 \
                    and fuel[y + side[k, 1, 1], x + side[k, 1, 0]] <= 0.0:
                blocked = True
            if blocked:
                continue
            phi = math.radians(bear[k] - tow)
            r = rh * (1.0 - e) / (1.0 - e * math.cos(phi))
            s = (Z[y2, x2] - Z[y, x]) / dist[k]
            r = r * fz * math.exp(min(max(slope_c * s, -1.2), 1.5))
            if r < 0.05:
                continue
            tt = t + dist[k] / r
            if tt < T[y2, x2] and tt <= tmax:
                T[y2, x2] = tt
                heapq.heappush(heap, (tt, y2 * nx + x2))
    return T

def arrival_times(Z, fuel, src, tab, cs, p, tmax=4320.0):
    """Minutes until each cell burns (1e9 = never). tmax in minutes."""
    dist = cs * np.hypot(OFFX, OFFY)
    return _mtt(Z, fuel, np.asarray(src, np.int64), tab, OFFX, OFFY, dist, BEAR, tmax, p['slope_c'],
                THRU, NTHRU, SIDE, HASSIDE)

def area_matched(T, n_cells):
    """The n burnt-first cells: removes the unknown duration from the comparison.
    Returns (mask, minutes it took to burn that many cells)."""
    flat = T.ravel()
    reach = int((flat < 1e8).sum())
    if reach == 0:
        return np.zeros(T.shape, bool), 0.0
    n = min(n_cells, reach)
    thr = np.partition(flat, n - 1)[n - 1]
    return (T <= thr), float(thr)

def at_time(T, minutes):
    return T <= minutes
