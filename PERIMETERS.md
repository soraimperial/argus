# Argus perimeters: outlines of active fires from satellite hotspots

**How Argus draws the experimental perimeters shown in Vigil, how well they agreed with mapped burnt areas in August 2025, and where they are weak.**

> **EXPERIMENTAL.** A perimeter is an estimate of where a fire has been seen from space. It is not the official perimeter and not the position of the fire now. It must not be used to decide where it is safe to be. Argus is not affiliated with any agency.

Every source of the page, with its terms, is in [DATA.md](DATA.md). The files are described in [docs/FORMATS.md](docs/FORMATS.md).

## 1. Objective

> **In plain words.** Satellites see a fire as separate hot points. The aim is to join the points of one fire into one shape, and to follow that shape as the fire grows.

An outline, an area and an active front are to be given for each fire burning in mainland Portugal, from public data alone, without field reports. The method is that of the Fire Event Data Suite (FEDS) of Chen et al. (2022), rewritten for Argus from the published description. NASA publishes FEDS perimeters for North America; none are published for Portugal.

## 2. Data

> **In plain words.** Two satellites pass over Portugal, each about twice a day. About every hour Argus asks NASA for what they saw in the last 30 days.

- **Hotspots.** VIIRS 375 m active fires, near real time, of the satellites NOAA-20 and NOAA-21, from NASA FIRMS. Only hotspots of nominal or high confidence are used, in mainland Portugal or within 5 km of it.
- **Passes.** In the hotspots of August 2025 the two satellites passed over Portugal between 01:09 and 03:46 and between 12:07 and 14:40 UTC.
- **Permanent heat sources.** Near-real-time data do not say what kind of heat a hotspot is. A group of hotspots that all lie on a listed cement works, refinery or similar place (`regions/portugal/static-sites.json`) is left out.

## 3. Method

> **In plain words.** Points closer than 1 km belong to the same fire. A line is drawn around them, close enough to follow bays in the shape. A fire with no new point for 5 days is over, but its shape stays on the map while the civil protection list has an open occurrence there.

1. **Time step.** Hotspots are taken in steps of 12 hours, cut at 06 and 18 UTC, far from the passes.
2. **Groups.** Hotspots of one step within 1 km of each other, directly or through others, form a group.
3. **Tracking.** A group within 1 km of the outline of an active fire joins it; otherwise it starts a new fire. Fires that come within 1 km of each other become one. A fire without a new hotspot for 5 days ends.
4. **Outline.** The outline is the alpha shape of all hotspots of the fire since its start, with α = 1 km, widened by half a pixel (187.5 m). Three hotspots give a triangle and one or two give circles, widened in the same way.
5. **Gaps.** Ground wholly enclosed by an outline, where no hotspot was seen, is filled when it is at most 100 km² and at most 25 % of the area inside the outline, and when no hotspot of the latest step is inside it or within 500 m of its edge.
6. **Active front.** The part of the outline within 500 m of the hotspots of the latest step.
7. **False fires.** A fire smaller than 20 km² with more than 20 hotspots per km² is taken as a permanent heat source and dropped. The density was published for one satellite and is used here with two. In the hotspots of Portugal from October 2025 to September 2026 it dropped one group, of 13 weak hotspots (about 1 MW each), and in those of 10 to 29 August 2025 none.

The tracking starts again from the 30 days of hotspots in every run; nothing is remembered between runs.

**Table 1.** Where Argus differs from Chen et al. (2022).

| Subject | Chen et al. (2022) | Argus |
|---|---|---|
| Distance for joining a fire | 5 km for forest, 1 km for other types, from land cover of the United States | 1 km for every fire |
| Distance for grouping hotspots of one step | Not found in the text read | 1 km |
| Gaps inside an outline | Treatment not found in the text read | Filled by the rule of step 5, chosen for Argus |
| Satellite | Suomi NPP | NOAA-20 and NOAA-21 |
| Permanent heat sources | Density rule (step 7) | Density rule and a list of known places |

**On the page.** Only fires with at least 5 hotspots are outlined; smaller ones are mostly farm burning and stay as single hotspots. The front is drawn while its hotspots are less than 24 hours old. The area is shown with two significant figures. These limits are choices of Argus. The panel says how many active fires have no outline, and why.

**Occurrence of ANEPC.** Each perimeter is tied to its probable occurrence in ANEPC's public list of open occurrences ([DATA.md](DATA.md)): an occurrence inside the outline or within 2 km of it, opened no later than 12 hours after the last hotspot. Of several, a wildfire comes before a burn, then the nearest. The match is made in the page and is only probable: the list gives one point for each occurrence.

**Table 2.** How long a perimeter is shown.

| Occurrence | Shown | Colour |
|---|---|---|
| Open wildfire near | While it is open, up to 30 days after the last hotspot | Red; grey after 24 hours without a hotspot |
| Open burn or fuel work near | The same | Violet; grey after 24 hours without a hotspot |
| None near | 24 hours after the last hotspot | Red, dashed line |
| The list failed, is old or is not complete | 5 days after the last hotspot; one that matches the last list received stays | As above; dashed without a match |

A perimeter without an open occurrence is not thereby a burn: the occurrence may be closed, not reported yet, or in Spain. The 2 km, 12 hours and 24 hours are choices of Argus, not yet tested on many fires. A fire that pauses for more than 5 days is two fires for the tracker, and both outlines are shown for the one occurrence.

## 4. Results

> **In plain words.** For August 2025 the shapes were compared with the burnt areas mapped by ICNF. For the largest fire they agreed well. Over the whole country about three quarters of what Argus drew had burned, and about four fifths of what burned was drawn.

The method was run on the archived hotspots (standard processing, vegetation fires only) of 10 to 29 August 2025 and compared, on cells of 50 m, with the burnt areas of ICNF for 2025 (edition of 10 March 2026) of fires alight in those days: 314 fires and 206 883 ha, 32 of them of 100 ha or more. The measure is the intersection over union (IoU): the area in both maps divided by the area in either; 1 is perfect agreement.

**Table 3.** Agreement with the burnt areas of ICNF, mainland Portugal, 10 to 29 August 2025, fires of 5 or more hotspots.

| Outlines | Area drawn (ha) | IoU | Share of the burnt area that was drawn | Share of the drawn area that was burnt |
|---|---|---|---|---|
| Gaps left open | 199 532 | 0.56 | 0.71 | 0.73 |
| Gaps filled (as on the page) | 218 738 | 0.62 | 0.79 | 0.75 |

**Table 4.** The three largest outlines mostly in Portugal, gaps filled.

| Position of the fire | Area drawn (ha) | Area of ICNF (ha) | IoU |
|---|---|---|---|
| Arganil | 78 390 | 66 590 | 0.81 |
| 40.90° N, 7.46° W | 72 191 | 71 721 | 0.61 |
| 40.39° N, 7.15° W | 21 078 | 22 962 | 0.57 |

Of the 32 fires of 100 ha or more, 26 were touched by an outline. For comparison, Chen et al. (2022) report an IoU of 0.79 for the large fires of California in 2018 taken together, and an uncertainty of about 500 m in the position of the perimeter.

![Outline of the Arganil fire, August 2025](docs/figures/perimeter-arganil-2025.svg)

**Figure 1.** The Arganil fire of August 2025 as outlined from the hotspots of NOAA-20 and NOAA-21 (red; dashed where gaps were filled), over the burnt area mapped by ICNF (grey, simplified). Burnt area: ICNF, ardida_2025; address and date in section 7.

## 5. Limitations

> **In plain words.** The shape is always late, can be half a kilometre off, and can miss a fire entirely.

- **Late.** The outline shows what was seen at the last pass. Between passes a fire can run many kilometres. The hour of the last hotspot is always shown.
- **Position.** A pixel is 375 m wide or more, and the fire can be anywhere in it.
- **Missed ground.** Clouds and thick smoke hide a fire, and a fast fire in light fuel can pass between two overpasses.
- **Too much ground.** Unburnt islands inside an outline are counted. Hot smoke can place hotspots outside the fire.
- **Tested little in Portugal.** The numbers above come from 20 days of one summer with very large fires. The rule for the gaps was set and measured on those same days, so its gain is likely to be flattering. Smaller fires agree less well.
- **Better data than live.** The test used archived data, in which heat that is not from vegetation is marked. Live data have no such mark.
- **Joined or split.** With a joining distance of 1 km one large fire can be drawn as several, and neighbouring fires as one.

## 6. Conclusions

The outlines show the place, the rough size and the growth of large fires within hours of a satellite pass. They are not precise enough for work on the ground. A test on an independent period, with final burnt areas, is still to be published.

## 7. References

- Chen, Y., Hantson, S., Andela, N., Coffield, S. R., Graff, C. A., Morton, D. C., Ott, L. E., Foufoula-Georgiou, E., Smyth, P., Goulden, M. L., Randerson, J. T. (2022). California wildfire spread derived using VIIRS satellite observations and an object-based tracking system. *Scientific Data* 9, 249. <https://doi.org/10.1038/s41597-022-01343-0>
- ICNF, ardida_2025 (burnt areas of 2025, edition of 10 March 2026), <http://si.icnf.pt/geoserverplinia/BDG/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=BDG%3Aardida_2025&outputFormat=SHAPE-ZIP>, downloaded 22 December 2026.
- NASA FIRMS. VIIRS 375 m active fires, NOAA-20 and NOAA-21.
