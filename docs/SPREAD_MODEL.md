# ALS-1: the Argus Lite Spread model

**An empirical-rate, elliptical, minimum-travel-time fire growth model, run as an ensemble.**

This document describes exactly what the Argus simulator computes, where each piece comes from in the
fire science literature, and what it does not do. It describes the code in
[`site/js/engine.js`](../site/js/engine.js) and its Python twin
[`tools/calibration/engine.py`](../tools/calibration/engine.py). If the code and this document
disagree, the code is what runs, and this document is wrong and must be fixed.

> **SIMULATION ≠ REALITY.** ALS-1 is an exploratory and educational tool. It is not an operational
> fire behaviour system, and its output must never be used to decide an evacuation, a suppression
> tactic or a prescribed burn.

---

## 1. Summary

| Part | What ALS-1 uses | Origin |
|---|---|---|
| Growth method | Minimum travel time (MTT) on a raster, 16-neighbour stencil, Dijkstra search | Finney (2002); Dijkstra (1959) |
| Fire shape | Ellipse with the ignition at the rear focus | Van Wagner (1969); Alexander (1985); Richards (1990) |
| Length-to-breadth ratio | Anderson (1983) wind function, midflame wind = 0.4 × 10 m wind | Anderson (1983); Albini & Baughman (1979) |
| Head rate of spread | **Empirical**: base rate × moisture term × linear wind term | Argus; **not a published model**, to be calibrated (section 4.3) |
| Slope | Exponential factor on the slope along each path, capped | Same family as McArthur and the Canadian FBP slope factor, coefficient to be calibrated |
| Fuel | One multiplier per fuel class (0 = cannot burn) | Argus; to be calibrated |
| Weather | Hourly wind speed, wind direction and relative humidity | Open-Meteo forecast |
| Uncertainty | Ensemble with perturbed wind speed, wind direction and base rate | Standard Monte Carlo practice |
| Main output | Arrival time per cell; **conditional burn probability** per cell; burnt area p10/p50/p90 per hour | — |

**In one sentence:** ALS-1 uses the same growth machinery as FlamMap's MTT (published, well tested),
the same fire shape as FARSITE and BehavePlus (published, well tested), but a **simplified, empirical
rate-of-spread equation instead of Rothermel's**, which is why it is called *lite*.

### What is established and what is not

- **Established, used as published:** the MTT growth method, the elliptical fire shape, the Anderson
  length-to-breadth equation, the idea of an exponential slope factor, and ensemble-based burn
  probability.
- **Not established:** the head-rate equation (section 4.3), the moisture term, the slope coefficient
  and the fuel factors. Their form was chosen to be simple and calibratable. Their default numbers are
  **placeholders**. They become meaningful only after calibration against real Portuguese fires
  ([`tools/calibration`](../tools/calibration/README.md)), and the page should say whether it is
  running defaults or a calibration.

---

## 2. Symbols and units

| Symbol | Meaning | Unit |
|---|---|---|
| $U$ | Wind speed at 10 m (from the forecast) | km/h |
| $\omega$ | Direction the wind comes **from** | degrees clockwise from north |
| $H$ | Relative humidity at 2 m | % |
| $R_h$ | Head (forward) rate of spread | m/min |
| $R(\theta)$ | Rate of spread in direction $\theta$ | m/min |
| $L$ | Fire length-to-breadth ratio | — |
| $e$ | Ellipse eccentricity | — |
| $f_k$ | Fuel factor of the destination cell (0 = cannot burn) | — |
| $z$ | Ground height | m |
| $d_{ij}$ | Distance between cell centres $i$ and $j$ | m |
| $T_i$ | Arrival time of the fire at cell $i$ | min |

Parameters and their defaults (`DEFAULTS` in `engine.js`):

| Parameter | Default | Role | Calibrated by |
|---|---|---|---|
| $k_r$ | 1.44 m/min | Base rate with no wind and RH 40% | speed stage |
| $b_w$ | 0.275 | Wind coefficient | speed stage |
| $p_w$ | 1.0 | Wind exponent | raised automatically if more wind gives a smaller fire |
| $k_m$ | 0.5 | Humidity sensitivity | **not calibrated yet** |
| $e_w$ | 1.0 | Wind multiplier inside the shape equation | shape stage |
| $c_s$ | 2.2 | Slope coefficient | shape stage |
| $L_{\max}$ | 8.0 | Maximum length-to-breadth ratio | shape stage |

---

## 3. Fire growth: minimum travel time

### 3.1 The principle

The landscape is a grid of square cells. The fire reaches each cell along the fastest possible path
from the ignition. This is Huygens' principle on a lattice: every burning point acts as a new source
of fire. Finney (2002) showed that, for conditions that do not change in time, the shortest travel
time computed this way reproduces the fire perimeters of the wave-propagation method used in
FARSITE. This method is the basis of FlamMap's MTT and of the FSim burn probability system
(Finney et al. 2011).

The arrival time at cell $j$ is

$$
T_j \;=\; \min_{i \in \mathcal{N}(j)} \left( T_i + \frac{d_{ij}}{R_{ij}} \right),
\qquad T_{\text{ignition}} = 0,
$$

where $\mathcal{N}(j)$ are the neighbours of $j$ and $R_{ij}$ is the rate of spread from $i$ towards
$j$ (section 3.3). The minimum is found with Dijkstra's algorithm (Dijkstra 1959) using a binary heap.
A cell is never burnt if the path would arrive after the simulated duration, or if
$R_{ij} < 0.05$ m/min.

### 3.2 The 16-neighbour stencil

Each cell is linked to the 16 cells of its 5 × 5 neighbourhood, leaving out the four corners:

$$
(\Delta x, \Delta y) \in \{-2,\dots,2\}^2 \setminus \{(0,0), (\pm 2, \pm 2)\}.
$$

This gives 16 directions instead of 8 (every 22.5° on average instead of 45°). Grid methods always
distort shapes somewhat, because a fire can only travel along the stencil directions. More directions
mean less distortion; the 16-direction stencil is a common compromise between accuracy and speed.

### 3.3 Rate along one path

For the path from cell $i$ to neighbour $j$, with bearing $\beta_{ij}$ (degrees clockwise from north):

$$
R_{ij} \;=\; R(\beta_{ij} - \psi)\;\cdot\; f_j \;\cdot\; S_{ij},
$$

where $\psi$ is the direction the fire spreads towards ($\psi = \omega + 180°$), $R(\cdot)$ is the
elliptical rate (section 4.2), $f_j$ the fuel factor of the destination cell (section 4.5) and
$S_{ij}$ the slope factor (section 4.4).

### 3.4 Weather in time

Weather is hourly and constant within each hour. The weather used for a path is the weather of the
hour in which the **source** cell ignited: $w = \lfloor T_i / 60 \rfloor$, held at the last hour if
the forecast runs out. This lets wind shifts turn the fire during a run, as in FARSITE, rather than
using one constant wind, as in FlamMap.

---

## 4. Fire behaviour equations

### 4.1 Midflame wind

The forecast gives wind at 10 m. Fire responds to the wind at mid-flame height, which is lower and
slower. ALS-1 uses a fixed **wind adjustment factor** of 0.4 and converts to mph for the shape
equation:

$$
u_{\text{mf}} \;=\; 0.4 \times e_w\, U \times 0.621 \quad [\text{mph}].
$$

Wind adjustment factors range from about 0.1 under a closed forest canopy to about 0.6 in open,
tall fuels (Albini & Baughman 1979; Andrews 2012). A single value of 0.4 fits open shrub and grass
better than forest. US practice also converts the 10 m wind to a 20 ft (6.1 m) wind before applying
the factor; ALS-1 does not do this separately, so the factor $e_w$ absorbs that difference during
calibration.

### 4.2 Fire shape: the Anderson ellipse

The length-to-breadth ratio follows Anderson (1983), as used in BehavePlus and FARSITE:

$$
L \;=\; 0.936\, e^{0.2566\, u_{\text{mf}}} \;+\; 0.461\, e^{-0.1548\, u_{\text{mf}}} \;-\; 0.397,
$$

limited to $1.0001 \le L \le L_{\max}$ (default 8). Without the upper limit, $L$ grows very fast in
strong wind: at 40 km/h it would be about 11.7. The limit also fixed an early prototype problem in
which more wind produced a *smaller* fire, because the shape became so thin that the flanks barely
moved.

The ellipse eccentricity is

$$
e \;=\; \sqrt{1 - \frac{1}{L^2}} .
$$

With the ignition at the rear focus of the ellipse, the rate of spread at angle $\phi$ from the head
direction is the polar equation of an ellipse measured from its focus:

$$
R(\phi) \;=\; R_h\,\frac{1 - e}{1 - e\cos\phi}.
$$

This gives $R(0) = R_h$ at the head and the classic back-to-head ratio at the rear,

$$
\frac{R(180°)}{R_h} \;=\; \frac{1 - e}{1 + e},
$$

which is the head-to-back relation of Alexander (1985) for elliptical fires. The elliptical model
itself goes back to Van Wagner (1969) and underlies the growth equations of Richards (1990) used in
FARSITE.

### 4.3 Head rate of spread (empirical)

$$
R_h \;=\; k_r \;\cdot\; M(H) \;\cdot\; \bigl(1 + b_w\, U^{\,p_w}\bigr)
$$

with the humidity term

$$
M(H) \;=\; \operatorname{clip}\!\left( \exp\!\left(-k_m\,\frac{H - 40}{40}\right),\; 0.15,\; 2.0 \right).
$$

**Read this section carefully.** This equation has the *structure* of Rothermel (1972), a no-wind
base rate multiplied by a wind factor:

$$
R_{\text{Rothermel}} \;=\; R_0 \,(1 + \phi_w + \phi_s),
$$

but it is **not** Rothermel's model:

- Rothermel computes $R_0$ from fuel physics: fuel load, surface-area-to-volume ratio, bed depth,
  heat content, **dead fuel moisture** and moisture of extinction. ALS-1 has a single constant
  $k_r$ instead.
- Rothermel's wind factor is a power law whose exponent depends on the fuel
  ($\phi_w = C\,U^{B}(\beta/\beta_{op})^{-E}$). ALS-1 uses $b_w U^{p_w}$, with $p_w = 1$ by default:
  a straight line.
- ALS-1 uses **air relative humidity**, not fuel moisture. Air temperature, recent rain and the time
  lag of dead fuels are ignored. The exponential humidity term is a simple monotone placeholder, not
  a published fuel moisture model (for example Nelson 2000, or the FFMC of the Canadian system).

Default values give the following head rates (flat ground, fuel factor 1):

| 10 m wind | $R_h$ at RH 40% | $R_h$ at RH 20% | 10% rule of thumb (Cruz & Alexander 2019) |
|---|---|---|---|
| 10 km/h | 5.4 m/min | 6.9 m/min | 16.7 m/min |
| 20 km/h | 9.4 m/min | 12.0 m/min | 33.3 m/min |
| 40 km/h | 17.3 m/min | 22.2 m/min | 66.7 m/min |

The "10% rule" says that in dry forests and shrublands a wildfire's forward spread is roughly 10% of
the 10 m wind speed. With default parameters ALS-1 is **about three times slower** than this rule.
This is expected: the defaults are placeholders, and calibration is where the speed comes from.
Until a calibration file is loaded, the absolute spread rates shown by the page are not meaningful.
Only the *shape* and the *relative* effect of wind shifts are.

### 4.4 Slope

$$
S_{ij} \;=\; \exp\!\Bigl( \operatorname{clip}\bigl(c_s\, s_{ij},\; -1.2,\; 1.5\bigr) \Bigr),
\qquad s_{ij} = \frac{z_j - z_i}{d_{ij}},
$$

where $s_{ij}$ is the signed slope (rise over run) along the path. The factor is between 0.30
(downhill) and 4.48 (uphill).

Exponential slope factors are well established. McArthur's rule says that spread doubles for every
10° of upslope (Noble et al. 1980), which is about $e^{0.069\,\theta}$ with $\theta$ in degrees. The
Canadian FBP System uses $\mathrm{SF} = \exp\!\bigl(3.533\,(\tan\theta)^{1.2}\bigr)$
(Forestry Canada Fire Danger Group 1992). Rothermel uses $\phi_s = 5.275\,\beta^{-0.3}\tan^2\theta$.

| Slope | ALS-1 default ($c_s = 2.2$) | Canadian FBP | McArthur rule |
|---|---|---|---|
| 10° | 1.47 | 1.55 | 2 |
| 20° | 2.23 | 2.86 | 4 |
| 30° | 3.56 | 6.2 | 8 |
| ≥ 34° | 4.48 (cap) | grows | grows |

Two differences from Rothermel, FARSITE and FlamMap:

- ALS-1 **slows the fire downhill** (factor below 1). Rothermel and FBP never reduce spread on a
  downslope; they treat a downslope as flat ground.
- ALS-1 multiplies the rate in each path direction by that path's slope. FARSITE and FlamMap instead
  add the wind and slope effects as **vectors** to find the true head direction. When wind and slope
  point in different directions, the two approaches give different fire shapes.

### 4.5 Fuel

$$
f_j \;\ge\; 0, \qquad f_j = 0 \;\Rightarrow\; \text{cell } j \text{ never burns}.
$$

Each land cover class gets one multiplier on the rate. There are no fuel models, no fuel load and no
fuel bed depth. Class 1 is fixed at 1, and calibration fits the others.

---

## 5. Ensemble and burn probability

### 5.1 Perturbations

Each run $r = 1 \dots N$ draws, once for the whole run:

$$
U^{(r)} = U \cdot e^{\,0.25\, z_1}, \qquad
\omega^{(r)} = \omega + 15° \cdot z_2, \qquad
k_r^{(r)} = \operatorname{clip}\!\bigl(k_r \cdot e^{\,0.15\, z_3},\; 0.05,\; 20\bigr),
$$

with $z_1, z_2, z_3$ independent standard normal numbers (Box–Muller method, from a seeded generator,
so the same inputs always give the same result). Wind speed and base rate are perturbed
multiplicatively (log-normal); direction is perturbed additively. One unperturbed *central* run is also
made, and it is the one drawn as the arrival-time map.

The perturbation sizes (25% speed, 15° direction, 15% base rate) are placeholders that represent
forecast and model error. Calibration checks them through the **p10–p90 band coverage**: across
held-out fires, the real burnt area should fall between p10 and p90 about 80% of the time.

### 5.2 Conditional burn probability

For each cell,

$$
\mathrm{BP}_j \;=\; \frac{1}{N}\sum_{r=1}^{N} \mathbf{1}\!\left[\,T_j^{(r)} \le t_{\max}\,\right],
$$

the share of runs in which the cell burnt within the simulated duration.

This is a **conditional burn probability**: the probability that a cell burns *given* this ignition
point, this duration and this weather forecast. It is **not** the annual burn probability of FSim or
FlamMap's random-ignition mode (Finney et al. 2011), which combines many random ignitions over many
simulated fire seasons, and weighs them by how often fires start and how long they last.

### 5.3 Burnt area

For each run and each hour $h$, the burnt area is the number of cells with $T_j^{(r)} \le 60h$ times
the cell area. The page reports the 10th, 50th and 90th percentiles across runs (nearest-rank
percentiles).

---

## 6. Comparison with established tools

| | **ALS-1 (Argus)** | **BehavePlus** | **FlamMap (MTT)** | **FARSITE** |
|---|---|---|---|---|
| Kind | Spatial growth, ensemble | Point calculator | Spatial, static conditions | Spatial growth over time |
| Growth method | Raster MTT, 16 directions | None (ellipse size only) | Raster MTT | Vector wave front (Huygens, Richards 1990) |
| Surface rate | **Empirical**, 3 calibrated numbers | Rothermel (1972) | Rothermel (1972) | Rothermel (1972) |
| Fuel description | One multiplier per class | Fuel models (Anderson 13, Scott & Burgan 40) | Fuel models in an LCP | Fuel models in an LCP |
| Fuel moisture | Air RH only | Entered by the user | Fixed per run, or conditioned | Modelled over time (Nelson) |
| Wind and slope | Multiplied per path | Vector sum | Vector sum | Vector sum |
| Weather in time | Hourly | One value | Constant | Hourly or finer |
| Fire shape | Anderson ellipse, capped | Ellipse | Ellipse | Ellipse at each vertex |
| Crown fire | **No** | Yes | Yes | Yes |
| Spotting | **No** | Distance only | Optional | Yes |
| Suppression or barriers | Fuel 0 cells only | — | Barriers | Barriers, crews |
| Uncertainty | Built-in ensemble | None | None (FSim / Randig for BP) | None (single run) |
| Burn probability | Conditional, one ignition | — | Annual, many ignitions | — |
| Calibration | Meant to be fitted on local fires | Fuel model choice | Fuel model choice | Fuel model choice and adjustments |
| Runs in | A web browser | Desktop | Desktop | Desktop |

**Where ALS-1 is on solid ground:** growth by minimum travel time and elliptical shape are the same
methods as FlamMap and FARSITE, and the ensemble gives an honest range instead of one line.

**Where it is weaker:** the rate equation has no fuel physics and no fuel moisture. It cannot predict
how a *new* fuel type or an unusually dry day will behave, except through what calibration has seen.
Rothermel-based tools can, within their own known limits.

---

## 7. Limitations

1. **The head rate is empirical** and its defaults are not calibrated (section 4.3).
2. **No fuel moisture model:** temperature, rain and fuel time lag are ignored.
3. **No crown fire and no spotting.** Fires driven by crowning or long-range spotting will be
   underestimated, which includes most of the large Portuguese fire days.
4. **Paths jump over cells.** A move of two cells (for example $\Delta x = 2, \Delta y = 1$) looks only
   at the destination cell's fuel and the height difference between the two end points. A firebreak,
   road or river **one cell wide** can be crossed as if it were not there, and a ridge between the two
   cells is not seen. Keep cells small compared with the barriers that matter.
5. **Wind is the same everywhere** in the grid (one forecast point). Terrain does not steer the wind.
6. **Wind and slope are combined by multiplying**, not as vectors (section 4.4).
7. **Grid shape bias:** with 16 directions, shapes are slightly faceted.
8. **Edge of the grid:** a fire that reaches the edge stops there. The page warns when this happens.
9. **Perturbations are constant during a run**, so the ensemble does not represent a wind that is
   uncertain hour by hour.
10. **Current page:** terrain is flat and fuel is the same everywhere until real terrain and land cover
    are added. Until then, the result is the shape a fire would take on a uniform plain.

Even established models commonly err by tens of percent in rate of spread on real fires
(Cruz & Alexander 2013). A simplified model is not expected to do better; its value is speed,
transparency and the honest range of the ensemble.

---

## 8. How the code is checked

- **Verification** (the code does what this document says): the browser engine is tested against the
  Python engine on fixed fixture fires, and the tests check bad inputs, limits and time-outs
  (`tests/`).
- **Validation** (the model resembles real fires): done by
  [`tools/calibration`](../tools/calibration/README.md). Fires are split 70/30 at random. The 30% are
  never used for fitting. The script reports the shape overlap (intersection over union) before and
  after fitting, checks that more wind never gives a smaller fire, and measures how often the real
  area falls in the p10–p90 band. **At the time of writing, calibration has been run only on
  synthetic fires.** No claim of agreement with real fires can be made until it is run on real ones.

---

## 9. References

Check each reference against the original before citing it elsewhere.

- Albini, F.A.; Baughman, R.G. (1979). *Estimating windspeeds for predicting wildland fire behavior.*
  USDA Forest Service Research Paper INT-221.
- Alexander, M.E. (1985). Estimating the length-to-breadth ratio of elliptical forest fire patterns.
  *Proceedings of the 8th Conference on Fire and Forest Meteorology*, pp. 287–304.
- Anderson, H.E. (1983). *Predicting wind-driven wild land fire size and shape.* USDA Forest Service
  Research Paper INT-305.
- Andrews, P.L. (2012). *Modeling wind adjustment factor and midflame wind speed for Rothermel's
  surface fire spread model.* USDA Forest Service General Technical Report RMRS-GTR-266.
- Cruz, M.G.; Alexander, M.E. (2013). Uncertainty associated with model predictions of surface and
  crown fire rates of spread. *Environmental Modelling & Software* 47: 16–28.
- Cruz, M.G.; Alexander, M.E. (2019). The 10% wind speed rule of thumb for estimating a wildfire's
  forward rate of spread in forests and shrublands. *Annals of Forest Science* 76: 44.
- Dijkstra, E.W. (1959). A note on two problems in connexion with graphs. *Numerische Mathematik*
  1: 269–271.
- Finney, M.A. (1998, revised 2004). *FARSITE: Fire Area Simulator — model development and
  evaluation.* USDA Forest Service Research Paper RMRS-RP-4.
- Finney, M.A. (2002). Fire growth using minimum travel time methods. *Canadian Journal of Forest
  Research* 32: 1420–1424.
- Finney, M.A. (2006). An overview of FlamMap fire modeling capabilities. USDA Forest Service
  Proceedings RMRS-P-41, pp. 213–220.
- Finney, M.A.; McHugh, C.W.; Grenfell, I.C.; Riley, K.L.; Short, K.C. (2011). A simulation of
  probabilistic wildfire risk components for the continental United States. *Stochastic Environmental
  Research and Risk Assessment* 25: 973–1000.
- Forestry Canada Fire Danger Group (1992). *Development and structure of the Canadian Forest Fire
  Behavior Prediction System.* Information Report ST-X-3.
- Nelson, R.M. (2000). Prediction of diurnal change in 10-h fuel stick moisture content.
  *Canadian Journal of Forest Research* 30: 1071–1087.
- Noble, I.R.; Barry, G.A.V.; Gill, A.M. (1980). McArthur's fire-danger meters expressed as
  equations. *Australian Journal of Ecology* 5: 201–203.
- Richards, G.D. (1990). An elliptical growth model of forest fire fronts and its numerical solution.
  *International Journal for Numerical Methods in Engineering* 30: 1163–1179.
- Rothermel, R.C. (1972). *A mathematical model for predicting fire spread in wildland fuels.* USDA
  Forest Service Research Paper INT-115.
- Sullivan, A.L. (2009). Wildland surface fire spread modelling, 1990–2007 (parts 1–3).
  *International Journal of Wildland Fire* 18: 349–403.
- Van Wagner, C.E. (1969). A simple fire-growth model. *The Forestry Chronicle* 45: 103–104.

### Candidate published rate models for a future version

If the empirical head rate is replaced by a published model, these are the natural candidates. Their
coefficients must be taken from the papers themselves.

- Rothermel (1972) with standard fuel models: the most widely used, and it needs fuel moisture.
- Fernandes, P.M. (2001). Fire spread prediction in shrub fuels in Portugal. *Forest Ecology and
  Management* 144: 67–74. Built from Portuguese shrubland fires.
- Anderson, W.R. et al. (2015). A generic, empirical-based model for predicting rate of fire spread
  in shrublands. *International Journal of Wildland Fire* 24: 443–460.
