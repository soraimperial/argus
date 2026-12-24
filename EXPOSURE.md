# Argus exposure: what a simulated fire reaches

**How Argus shows buildings and other places on the map, and how it is to tell which of them a simulated fire reaches, when, and which roads it could cut.**

> **EXPOSURE ≠ INSTRUCTION.** The map says what stands in a place. It does not say who should leave, stay or be defended. An evacuation is decided and led by the authorities, never from this map. Buildings can be missing, wrong or empty, and a place that
> is not on the map can still have people in it. Argus is not affiliated with any agency.

> **Implementation status (December 2026).**
>
> | Part | Status |
> |---|---|
> | Buildings on the map, flat and in three dimensions (3.1) | Built |
> | Energy sites on the map | Planned; the file is published (2) |
> | Buildings and settlements reached by a simulated fire, by hour (3.2) | Planned |
> | Roads that lead out of a settlement, and when a simulated fire cuts them (3.3) | Planned; needs the road network |

How the fire itself is computed is in [SPREAD_MODEL.md](SPREAD_MODEL.md). Every source of the page, with its terms, is in [DATA.md](DATA.md).

## 1. Objective

> **In plain words.** The aim is to see, on one map, which buildings and villages a fire could reach, after how many hours, and by which roads people could leave.

Two questions are to be answered, for study, training and planning ahead of a fire:

1. **Potential exposure.** Which buildings, villages and facilities could a fire reach, how many are they, what are they, and after how many hours in a simulation?
2. **Evacuation routes.** Which roads lead out of a village, which of them could the simulated fire cut, and when? Is there only one way out?

Mainland Portugal is covered. The islands and other countries are not covered for now.

## 2. Data

> **In plain words.** The buildings are prepared in a project of their own, which anyone can use. Argus only reads the result.

The data come from the public repository [wildfire-exposed-assets](https://github.com/soraimperial/wildfire-exposed-assets): 9 061 242 shapes of buildings, joined from OpenStreetMap, Microsoft and the LiDAR building map of the Direção-Geral do Território, with their use where a source gives it, and
the energy sites. The sources, their licences, the joining, the results and the list of what is missing are in its [METHOD.md](https://github.com/soraimperial/wildfire-exposed-assets/blob/main/METHOD.md); the fields are in its [README](https://github.com/soraimperial/wildfire-exposed-assets#fields).

The page reads the buildings as map squares (vector tiles, zoom 13), and only those in view. The energy sites are not read yet.

## 3. Methods

### 3.1 Drawing the buildings (built)

> **In plain words.** Most buildings have no known height, so they are drawn with an assumed one. The shape on the ground is from the data; the height mostly is not.

Buildings are drawn flat from zoom 13, and can be drawn in three dimensions from zoom 14. The height is the first of these that exists:

**Table 1. Height of a building on the map.**

| Order | Height drawn | Nature |
|---|---|---|
| 1 | The height given by the source | From the source |
| 2 | 3 m for each floor stated in OpenStreetMap | Assumed |
| 3 | 5 m | Assumed |

About 97 % of the shapes have neither height nor floors, and are drawn with 5 m. Shapes marked as doubtful in the data are drawn flat and fainter; car parks are drawn flat.

### 3.2 Reached by a simulated fire (planned)

A building is reached at the earliest arrival time of the simulated fire in the cells its outline touches. The result is a count by hour, by settlement and by use. Shapes in doubt, parts of larger shapes and car parks are to be counted apart, because a shape is not always a building.
It inherits every limit of the simulation (see [SPREAD_MODEL.md](SPREAD_MODEL.md)): spotting, the behaviour of fire among houses and the resistance of a building are not modelled.

### 3.3 Routes out of a settlement (planned)

The roads of OpenStreetMap form a network. For each settlement, the ways out are the roads that cross its edge and reach the main network. Two things are then read: whether there is more than one independent
way out, and the earliest hour at which the simulated fire reaches each. Travel time, traffic, smoke and closed roads are not modelled, so the result shows roads that *could be cut*, never a road that is safe.

## 4. Limitations

- **Outlines are not people.** Neither a building nor its use says who is inside at a given hour.
- **Shapes are not a count of buildings.** One building can be several shapes, and one shape can be several buildings.
- **Absence proves nothing.** "Unknown" and "not on the map" must not be read as "empty" or "safe".
- **Heights are mostly assumed** (3.1).
- The limits of the data themselves are in section 6 of their [METHOD.md](https://github.com/soraimperial/wildfire-exposed-assets/blob/main/METHOD.md).

## 5. Next steps

1. Show the use of a building, and the energy sites, on the map.
2. Count what a simulated fire reaches (3.2).
3. Add settlements and roads to the data, then the routes (3.3).

## References

- Wildfire Exposed Assets, version 1.0, 24 December 2026. https://github.com/soraimperial/wildfire-exposed-assets
