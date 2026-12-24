# Argus exposure map: buildings, settlements and infrastructure

**Which buildings, villages and facilities stand in the way of a fire, where each piece of information comes from, how the
sources are joined, and what is still not known.**

> **EXPOSURE ≠ INSTRUCTION.** The exposure map says what stands in a place. It does not say who should leave, stay or be
> defended. Studying possible routes beforehand is one of its aims (section 1); an evacuation is decided and led by the authorities, never from this map. Buildings can be missing, wrong or empty, and a place that
> is not on the map can still have people in it. Argus is not affiliated with any agency.

> **Implementation status (December 2026).**
>
> | Part | Status |
> |---|---|
> | Joining the outlines of OpenStreetMap and Microsoft without duplicates (3.1) | Built as a tool (`tools/buildings/`); tried in three areas, checked against photographs in one |
> | Joining the LiDAR building map of Portugal (3.2) | Built in the same tool; tried in three areas, not yet checked against photographs |
> | Use, name and capacity of each building (3.3) | Built as a tool for schools, tourism and OpenStreetMap; tried in three areas. Transport and the other sources of Table 3: planned |
> | Energy sites: outlines of COS 2025 with the names of DGEG (3.8) | Built as a tool, for all mainland Portugal |
> | Settlements: name, kind, extent, people (3.4) | Planned; sources read (2.4) |
> | Building heights (3.5) | Planned; one source tested and rejected (4.6) |
> | The whole of mainland Portugal in one run | Built (4.5); not yet checked against photographs |
> | Buildings on the web page, flat and in three dimensions | Built, reading the national files; until those are published they are read from the local folder |
> | Buildings and settlements reached by a simulated fire, by hour (3.6) | Planned |
> | Roads that lead out of a settlement, and when a simulated fire cuts them (3.7) | Planned; sources listed (2.5) |

> **How to read this document.** Each section opens with a short **In plain words** note. How a simulated fire is computed is
> in [SPREAD_MODEL.md](SPREAD_MODEL.md); the terms of the sources that the page already uses are in [DATA.md](DATA.md).
> **Section 5 lists what is missing**: a pointer to an open source for any of its lines is welcome.

---

## 1. Context, objective and scope

> **In plain words.** Almost all of this information already exists and is public. It is spread over many sites, in different formats, and
> nobody can look at all of it at once. The aim is to bring it together in one convenient place, so that the places exposed to a fire, and the
> roads that lead out of them, can be studied on one map.

**Context.** Outlines of buildings, schools, hotels, power plants, roads and villages are published by public bodies, companies and volunteers. Each
publishes its own part, on its own site, with its own format, coordinates, licence and date. A person who wants to know what stands in front of a fire
has to find these sources, download them, and overlay them in a geographic information system. That takes time and training, and it has to be repeated
for each place.

**What this work adds.** Argus does not survey buildings and does not replace the publishers. It gathers what they publish, removes duplicates,
attaches each piece of information to the building or village it belongs to, and keeps the name of the source beside every value. The links in section 2 lead to the
originals, so that anyone can check a value or use the data directly.

**Objective.** The joined map is meant to answer two questions, for study, training and planning ahead of a fire:

1. **Potential exposure.** Which buildings, villages and facilities could a fire reach, how many are they, what are they, and after how many hours in a simulation?
2. **Evacuation routes.** Which roads lead out of a village, which of them could the simulated fire cut, and when? Is there only one way out?

The second question needs the road network and is the least advanced part (3.7).

The map holds two kinds of record.

**Table 1. Contents of a record.** An unknown value stays unknown; it is never filled with a likely one.

| Record | Field | Content |
|---|---|---|
| Building | Shape | Outline |
| | Height | Metres, with the mark *measured* or *assumed* |
| | Use, name | For example school, chapel, hotel; *unknown* when no source says |
| | Capacity | Beds or guests, where a source gives them |
| | Sources | Every source that shows the building, and the source of each value |
| | Settlement | The village or town it belongs to |
| Settlement | Name, kind | Town, village, hamlet, isolated dwelling |
| | Extent | Outline of the built area |
| | Buildings, dwellings, residents | Counts, each with its source and year |
| | Places that need more time | Care homes, schools, health care, camp sites |
| | Contact with vegetation | Length of the edge that touches forest or shrub |

**Coverage.** Mainland Portugal. The islands and other countries are not covered for now; the sources with global coverage in section 2 are kept for a later extension.

## 2. Data

> **In plain words.** No single source is enough. Some draw every roof but do not say what it is; others know what a place is but
> give only a point. The tables say what each source has, how many records, its licence, and where to get it.

All counts and links were checked on 23 December 2026, unless stated otherwise. "Licence" is what the publisher states.

### 2.1 Shapes of buildings

**Table 2. Sources of building outlines.**

| Source | Coverage | Content | Known limits | Licence |
|---|---|---|---|---|
| [OpenStreetMap](https://www.openstreetmap.org/copyright), daily file of Portugal by [Geofabrik](https://download.geofabrik.de/europe/portugal.html) | World | 2 262 650 outlines in Portugal; 652 939 (29 %) state some use, 129 340 the number of floors | Very incomplete in many villages | ODbL 1.0 |
| [Microsoft GlobalMLBuildingFootprints](https://github.com/microsoft/GlobalMLBuildingFootprints) | Most of the world | Outlines drawn by a computer from aerial and satellite pictures | Some missing, false, merged or split; no heights in the area tried | CDLA Permissive 2.0, as stated in its repository; Overture lists it as ODbL |
| [Mapa de Construções LiDAR 2024](https://dados.gov.pt/pt/datasets/mapa-de-construcoes-lidar-2024), Direção-Geral do Território (DGT) | Mainland Portugal | 4 166 655 shapes from the laser survey, at least 10 m²; columns: number and area only | Experimental. Buildings less than about 1 m apart are one shape, so DGT advises against using it to identify single buildings. Includes ruins, dams, chimneys, towers, tanks and silos. Class error about 10 % | CC BY |
| [Overture Maps](https://docs.overturemaps.org/guides/buildings), buildings | World | OpenStreetMap, Microsoft and others in one set, monthly; use and height where known | Leaves out part of Microsoft's outlines (4.3) | ODbL; [credits](https://docs.overturemaps.org/attribution/) |

DGT's base map of buildings from the same survey (BDNC) is not published yet. It would replace the first three rows for Portugal.

### 2.2 What a building is: Portugal

**Table 3. Official sources of use, name or capacity.** "Direct" means that a web page of another site can ask the service.

| What | Source | Records | Geometry | Useful columns | Licence |
|---|---|---|---|---|---|
| **Schools and kindergartens**, public and private | Rede Escolar, map published by the account `agse.esri`; the publishing body is to be confirmed ([service](https://services-eu1.arcgis.com/pXkWEYl9JkoX4UHe/arcgis/rest/services/RedeEscolar_mapa/FeatureServer/0?f=json)) | 8 677 in use; on the mainland 8 364, of which 754 without a usable position (24 December 2026) | Point | Name, address, type, level, public or private; direct | None stated, and no notice against reuse; reuse allowed by [Law 26/2016](https://www.pgdlisboa.pt/leis/lei_mostra_articulado.php?nid=2591&tabela=leis), article 21 |
| Hotels, rural tourism, camp sites | [Empreendimentos Turísticos Existentes](https://dados.gov.pt/pt/datasets/empreendimentos-turisticos-existentes-6), Turismo de Portugal, also shown in [SIGTUR](https://sigtur.turismodeportugal.pt/) | 5 726 | Polygon and point | Name, type, beds, camp site capacity, reliability of the position | CC BY |
| Blue Flag beaches; spas; golf courses; marinas | Turismo de Portugal ([services](https://geo.turismodeportugal.pt/server/rest/services/TDP)) | 334; 38; 91; 58 | Point; golf as polygon | Name; berths for marinas | CC BY 4.0, stated on the entry of each layer (account `turismodeportugalSIG`, read 24 December 2026) |
| Local accommodation | Alojamento Local, Turismo de Portugal ([service](https://geo.turismodeportugal.pt/server/rest/services/TDP/OpenData_AL/MapServer), [portal](https://dadosabertos.turismodeportugal.pt/)) | 111 656 | Point | Name, type, number of guests, reliability of the position | CC BY 4.0, stated by Turismo de Portugal on the [entry of this layer](https://www.arcgis.com/home/item.html?id=4e62eb1977564991bd01e61d7aa8266f) (read 24 December 2026) |
| Wind turbines, by wind farm | [DGEG](https://www.dgeg.gov.pt/pt/servicos-online/informacao-geografica/energia/energia-eletrica/) ([service](https://servergeo.dgeg.gov.pt/arcgis/rest/services/Visualizadores/CE/MapServer?f=json)) | 2 886 | Circle of 10 m radius around each | Name, power, licence state; direct | [CC BY](https://dados.gov.pt/pt/datasets/centrais-eolicas) |
| Solar plants | DGEG ([service](https://servergeo.dgeg.gov.pt/arcgis/rest/services/Visualizadores/CS/MapServer?f=json)) | 751 | 684 outlines, 67 circles | As above; direct | [CC BY](https://dados.gov.pt/pt/datasets/centrais-solares) |
| Hydroelectric plants | DGEG ([service](https://servergeo.dgeg.gov.pt/arcgis/rest/services/Visualizadores/CH/MapServer?f=json)) | 189 | Circle of 50 m radius around each | As above; direct | [CC BY](https://dados.gov.pt/pt/datasets/centrais-hidricas) |
| Thermal plants, biomass included | DGEG ([service](https://servergeo.dgeg.gov.pt/arcgis/rest/services/Visualizadores/CT/MapServer?f=json)) | 17 | Polygon | As above, and fuel; direct | [CC BY](https://dados.gov.pt/pt/datasets/centrais-termicas) |
| Cogeneration plants | DGEG ([service](https://servergeo.dgeg.gov.pt/arcgis/rest/services/Visualizadores/CC/MapServer?f=json)) | 24 | Polygon | As above; direct | [CC BY](https://dados.gov.pt/pt/datasets/centrais-de-cogeracao) |
| Quarries | DGEG ([service](https://servergeo.dgeg.gov.pt/arcgis/rest/services/Visualizadores/PedreirasSIG/MapServer?f=json)) | 1 301 | Polygon | Name, state, class, rock; direct | [CC BY](https://dados.gov.pt/pt/datasets/exploracao-de-massas-minerais) |
| Fuel stations | [DGEG](https://dados.gov.pt/pt/datasets/postos-de-abastecimento-de-combustiveis-para-veiculos-rodoviarios) | 3 380 | Point | Brand; direct | CC BY |
| Electricity: transformer stations | [E-REDES](https://e-redes.opendatasoft.com/explore/dataset/postos-transformacao-distribuicao/) | 72 434 | Point | Power, number of customers; direct | CC BY 4.0 |
| Electricity: high-voltage network | DGT, [collection](https://ogcapi.dgterritorio.gov.pt/collections/srup_rede_eletrica) `srup_rede_eletrica` | 2 456 | Polygon | Voltage class, municipality; direct | Not confirmed |
| Airports and aerodromes | [DGT](https://dados.gov.pt/pt/datasets/srup-aeroportos-e-aerodromos) | 36 | Polygon | Name. It is the area with building restrictions, not the runway | CC BY |
| Solar plants; substations; hydroelectric; fossil fuel plants, as outlines | [COS 2025](https://dados.gov.pt/pt/datasets/carta-de-uso-e-ocupacao-do-solo-cos-serie-2-2018v4-2025v1), DGT land cover map, classes 1.4.1.2; 1.4.3.1; 1.4.1.1; 1.4.2.1 ([collection](https://ogcapi.dgterritorio.gov.pt/collections/cos2025v1)) | 622; 342; 96; 26 | Polygon | Class and area, no name; direct | CC BY |
| Gas and oil pipelines | [DGT](https://dados.gov.pt/pt/datasets/srup-gasodutos-e-oleodutos) | Not counted | Area and line | Not checked | CC BY |
| Places with explosives | [DGT](https://dados.gov.pt/pt/datasets/srup-instalacoes-com-produtos-explosivos) | Not counted | Not checked | Not checked | CC BY |
| Telecommunications | [DGT](https://dados.gov.pt/pt/datasets/srup-telecomunicacoes) | Not counted | Point, line and area | Not checked | CC BY |
| Listed monuments; buildings of public interest | DGT ([monuments](https://dados.gov.pt/pt/datasets/srup-imoveis-classificados), [buildings](https://dados.gov.pt/pt/datasets/srup-edificios-de-interesse-publico)) | Not counted | Point, line and area | Not checked | CC BY |
| Prisons and juvenile centres | [DGT](https://dados.gov.pt/pt/datasets/srup-estabelecimentos-prisionais-e-tutelares-de-menores) | Not counted | Not checked | Not checked | CC BY |
| Hospitals with an emergency service | [SNS Transparência](https://transparencia.sns.gov.pt/explore/dataset/caracterizacao-das-valencias-de-urgencia/) | 1 077 rows, several for each hospital | Point | Hospital, address, type of emergency service; direct | Not stated |
| Waste water plants | [Agência Portuguesa do Ambiente](https://dados.gov.pt/pt/datasets/etars-da-diretiva-das-aguas-residuais-urbanas) | Not counted | Not checked | Location, capacity | Not stated |
| Water points for fire fighting | DGT, [collection](https://ogcapi.dgterritorio.gov.pt/collections/sgifr_pontos) `sgifr_pontos` | 7 841 (the first 100 are all water points) | Point | Class, regional plan; direct | Not confirmed |

DGEG's service links open as technical descriptions (JSON): its readable pages are switched off, its data are not.

**A polygon is not always an outline.** DGEG's shapes for wind and hydroelectric plants are circles of one size drawn around a point. They say where something is, not
how large it is, and are treated as points (3.3).

**A licensed plant is not always a built one.** An operating licence (*licença de exploração*) is recorded for 2 479 of the 2 886 wind entries, 271 of 751 solar and 90 of 189
hydroelectric. A blank can also be a gap in the register, so the laser map or a photograph has to confirm the others.

### 2.3 What a building is: OpenStreetMap

OpenStreetMap gives the use in two ways: on the outline of the building, or as a point beside or inside it. A school or a fire station is
often drawn as a plot of land that contains several buildings.

**Table 4. Selected uses in OpenStreetMap, Portugal, file of 23 December 2026.** An object may appear in both columns.

| Use | On outlines of buildings | As points |
|---|---|---|
| Place of worship | 11 612 | 1 707 |
| School (`amenity`) | 290 | 653 |
| School (`building`) | 7 372 | — |
| Kindergarten | 136 | 664 |
| Clinic or health centre | 535 | 1 714 |
| Hospital | 58 | 64 |
| Pharmacy | Not counted | 2 617 |
| Social facility, all kinds | 505 | 473 |
| Nursing home (`amenity`) | 15 | 23 |
| Fire station | 186 | 90 |
| Police | 328 | 515 |
| Town hall | 1 162 | 832 |
| Fuel station | Not counted | 2 333 |
| Camp site | Not counted | 115 |
| Wind turbine | — | 3 009 |
| High-voltage line (`power=line`) | 8 491 stretches of line; 8 298 state the voltage | — |

Outside Portugal the same uses come from OpenStreetMap through Overture's buildings, and from
[Overture places](https://docs.overturemaps.org/guides/places/): about 88 million points with a category and a confidence between 0 and 1
(CDLA Permissive 2.0 or Apache 2.0, by source).

### 2.4 Settlements

**Table 5. Sources for names, extents and people.**

| Question | Source | State | Licence |
|---|---|---|---|
| Name and kind | OpenStreetMap `place`: town, village, hamlet, isolated dwelling. The value `locality` is a place name without houses and is left out | Read | ODbL 1.0 |
| Name | DGT place names, 1:200 000 ([collection](https://ogcapi.dgterritorio.gov.pt/collections/toponimia) `toponimia`) | Read; no kind or size | Not confirmed |
| Extent and residents | INE, Lugares 2021 and BGRI 2021 ([page](https://www.ine.pt/scripts/hvd/en/geo.html)) | Service in maintenance when checked | CC BY 4.0 |
| Built areas and their edge against vegetation | [Carta de Interface de Áreas Edificadas Conjuntural](https://dados.gov.pt/pt/datasets/carta-de-interface-de-areas-edificadas-conjuntural) 2025, DGT: built areas of 2018, edge in pieces of 25 m, by distance to vegetation of 2025 | Description read | CC BY |
| Urban or rural land in the municipal plan | CRUS, DGT ([collection](https://ogcapi.dgterritorio.gov.pt/collections/crus) `crus`) | Read; it is what the plan allows, not what is built | Not confirmed |
| Name and population, world | [Overture divisions](https://docs.overturemaps.org/guides/divisions/) | Documentation read; no village or hamlet kind | ODbL |

**Legal terms in Portugal.** [Decreto-Lei 82/2021, article 3](https://pgdlisboa.pt/leis/lei_mostra_articulado.php?artigo_id=3453A0003&nid=3453&tabela=leis&pagina=1&ficha=1)
defines *áreas edificadas* as groups of buildings at most 50 m apart with 10 or more *fogos* (dwellings), and *aglomerados rurais* as areas
drawn as such in a territorial plan. An outline is not a dwelling. A group made from outlines alone is therefore called a "group of buildings" here,
never an *área edificada*.

### 2.5 Roads and railways

**Table 6. Sources for routes.**

| What | Source | Content | Licence |
|---|---|---|---|
| All roads and tracks, world | OpenStreetMap `highway` | Kind, name, and for some the surface, width, lanes and one-way rule | ODbL 1.0 |
| National road network | [Rede Rodoviária Nacional](https://dados.gov.pt/pt/datasets/rede-rodoviaria-nacional), Infraestruturas de Portugal (IP), April 2026 | Roads run by IP and by the other concession holders; no municipal roads | CC BY |
| Railways | [Rede Ferroviária Nacional](https://dados.gov.pt/pt/datasets/rede-ferroviaria-nacional), IP, April 2026 | Railways in use | CC BY |
| Railway stations and halts | [Estações e Apeadeiros](https://dados.gov.pt/pt/datasets/estacoes-e-apeadeiros), IP, April 2026 | Points | CC BY |

The roads that leave a small village are mostly municipal. OpenStreetMap is therefore the base, and IP's network confirms the main roads. The three IP files have been located, not yet opened.

### 2.6 Sources examined and not used

- [mapasPT](https://mapaspt.dgterritorio.gov.pt/mapa/mapaspt) (DGT): a viewer that shows most of DGT's layers together, useful to look at them. Its own server refuses requests from other sites. The same layers are open as
  separate data sets, which are the ones listed in Table 3.

- [Edifícios da Carta Militar Itinerária 1:500 000](https://dados.gov.pt/pt/datasets/edificios-da-carta-militar-itineraria-de-portugal-continental-a-escala-1-500-000) (Army, 2020): CC BY-NC, which
  forbids commercial use and cannot be combined with the ODbL; the scale is too small for single buildings; the service answered with an error.
- [Rede de Distribuição Elétrica](https://dados.gov.pt/pt/datasets/tracado-e-georeferenciacao-da-rede-de-distribuicao-eletrica) (EDP, high voltage and substations): published through the city of Lisbon's
  portal, with the city's file names; 2016 to 2020. It does not serve the country.
- [Hospitais (N.º)](https://dados.gov.pt/pt/datasets/hospitais-n-o/) (INE): number of hospitals by region, without names or positions.
- [Serviços de Urgência](https://www.sns.gov.pt/servicos-de-urgencia-sns/) (SNS): an interactive panel without a data file. The same subject is in Table 3 with positions.
- [Agência para a Reforma Tecnológica do Estado](https://dados.gov.pt/pt/organizations/agencia-para-a-reforma-tecnologica-do-estado): 201 sets, read by title. Mostly indicators by region; no list of buildings with positions was recognised.

## 3. Methods

> **In plain words.** Where two sources show the same roof, one outline is kept. Then each known place (a school, a hotel) is attached to the
> building it falls on. Then buildings are grouped into villages. Every value keeps the name of its source.

### 3.1 Joining OpenStreetMap and Microsoft (built)

Outlines are compared in metres (PT-TM06/ETRS89, EPSG:3763). For a Microsoft outline M and the OpenStreetMap buildings O_i, the covered share is

    c = area(M ∩ (O_1 ∪ O_2 ∪ ...)) / area(M)                                      (1)

1. Two Microsoft outlines that share at least half of the smaller one are one building; the larger stays.
2. With c ≥ 0.3 the outline is the same building as OpenStreetMap's, and OpenStreetMap's stays.
3. With c < 0.3 the outline is added; with 0.05 ≤ c < 0.3 it is also marked for checking.

The limit of 0.3 is a choice of this work, not a published value. Its effect is given in 4.1.

### 3.2 Adding the LiDAR building map (built)

The LiDAR map shows that something stands in a place, but joins neighbours. The other outlines separate houses, but some are false. They are used together:

| LiDAR shape | Outlines from 3.1 | Result |
|---|---|---|
| Yes | One | One building, seen by both |
| Yes | Several | The outlines give the separate buildings |
| Yes | None | Added, marked "LiDAR only" |
| No | One | Kept, marked "not seen by LiDAR" |

Nothing is deleted because LiDAR does not show it: 4.2 gives the reason. Each outline carries the share of its area that LiDAR covers. A LiDAR shape is added when less than 5 % of it lies
under the outlines. Any other
LiDAR shape can still hold roofs that the outlines miss.

**Parts that no other source has.** One Microsoft outline, or one LiDAR shape, often covers several roofs in a row, of which OpenStreetMap has only some. Leaving the whole shape out would lose the others. The
part that lies under nothing else is therefore kept, first from LiDAR, whose edges are surveyed, and then from the Microsoft outlines left out in 3.1. Strips narrower than 4 m and parts smaller than
20 m² are dropped, as they are mostly small shifts between sources; both limits are choices of this work. A kept part is marked: it can be a separate building or the edge of one already there, so parts are
counted apart from buildings.

**Which error is preferred.** For exposure, a missing house is worse than a false one. In doubt a shape is kept and marked, not removed. Car parks are an example: OpenStreetMap
records some as buildings. They stay on the map with the use *parking*, and are to be left out of the count of buildings.

**Shapes in doubt.** Both the pictures and the laser survey sometimes take tombs, walled gardens, pool terraces or a piece of road for a building. A shape is marked as doubtful when only one source shows it (LiDAR alone, or
Microsoft with less than half of it seen by LiDAR) and at least half of it lies on a cemetery, a green area, water, a car park or a road of OpenStreetMap. Roads are lines there, so a half width of 2 to 5 m is assumed by class. Shapes in
doubt are kept, and are to be counted apart.

**The whole country.** The country is cut into blocks of about 15 km (map squares of zoom 11; 467 of them contain buildings). Each is worked out with a margin of 300 to 450 m, and keeps the shapes whose centre lies inside, so that a block edge changes nothing. In the three areas of Table 9 the
result has the same number of shapes, of each source and mark, as when each area was worked out alone (2 507, 7 020 and 6 328, parts included).

### 3.3 Use, name and capacity (built for schools, tourism and OpenStreetMap)

This is a join by location. Each place (a school, a hotel) is compared with the outlines and attached by the first rule that fits; the rule is recorded with the value:

| Rule | When |
|---|---|
| Outline | The place has an outline, and it is that building |
| Plot | The place has an outline of land: every building with at least half of its area inside |
| Inside | The place is a point inside the building |
| Nearest | The place is a point at most 10 m from the building |
| None | Nothing fits: it stays a point |
| Unreliable | Several places with different postcodes share exactly the same point, so the position cannot be theirs; not attached |

**Land use.** Each shape also takes the kind of area it stands in, from the DGT land use map [COS 2025](https://dados.gov.pt/pt/datasets/carta-de-uso-e-ocupacao-do-solo-cos-serie-2-2018v4-2025v1); a point inside the shape decides. Where no other source gives a use, and the class names an activity (industry, trade, tourism, farm
buildings, education, health, culture, sport, power, water, waste, military, mining, ports and airports), the class becomes the use, marked `use_how` = `land use`. Shapes in doubt get no use this way. A residential area does not make a shape a dwelling, because shops, garages and sheds stand there too.
The map has areas from 0.5 ha, so a single warehouse in a field takes the class of the field. In Covilhã all 7 020 shapes took a kind of area, and those with a use rose from 1 038 (14.8 %) to 1 567 (22.3 %). Of the 26 shapes known as hospital, 25 stand in an area of health; of the 116 known as school,
97 stand in an area of education.

When a building holds several places, the one where people need most time comes first: care home, hospital, kindergarten, school, health centre, camp site, lodging, and then the others. An official name is preferred to that of
OpenStreetMap when both are attached in the same way. Capacity is the sum over the places of the chosen use, and is given to a building only when the place is not a whole plot. A school or a hospital with several buildings appears in each, so places are counted from the
list of places, not from the buildings. An outline smaller than 10 m² is a symbol, and is treated as a point. Official points carry their own statement of positional reliability where the
source gives one. Large sites such as airports, quarries and solar plants stay as areas and are not turned into buildings.

**From points to shapes.** Many sources give only a point. It is turned into a shape automatically, in this order:

1. The point falls inside a building or a site outline (3.1, 3.2, or an OpenStreetMap plot, solar plant or substation): that outline takes the name and use.
2. The point falls outside, but one outline of a fitting kind lies within the set distance: the same, marked "nearest".
3. Nothing fits: the record stays a point and is drawn as a symbol. No outline is invented.

A wind turbine is a point by nature and stays one. A point with an address and no coordinates, such as 754 schools of the mainland, first needs its address turned into a position, which is a
separate step with its own error.

### 3.4 Settlements (planned)

Name and kind come from OpenStreetMap; extent, residents and dwellings from INE where its data can be read; other groups of buildings are formed by distance
between outlines. Each settlement then counts its buildings, the places of Table 1 that need more time, and the length of its edge in contact with vegetation.

### 3.5 Heights (planned)

The web page draws a building with the height given by its source; else with 3 m for each floor stated in OpenStreetMap; else with 5 m. The last two are assumptions. Height is the surface model minus the terrain model of DGT's laser survey
([Dados LiDAR de Portugal continental](https://dados.gov.pt/pt/datasets/dados-lidar-de-portugal-continental/), 50 cm, CC BY), taken over each outline. This step is not done yet.

### 3.6 Reached by a simulated fire (planned)

A building is reached at the earliest arrival time of the simulated fire in the cells its outline touches. The result is a count by hour, by settlement and by use.
It inherits every limit of the simulation (see [SPREAD_MODEL.md](SPREAD_MODEL.md)): spotting, the behaviour of fire among houses and the resistance of a building are not modelled.

### 3.7 Routes out of a settlement (planned)

The roads of OpenStreetMap form a network. For each settlement, the ways out are the roads that cross its edge and reach the main network. Two things are then read: whether there is more than one independent
way out, and the earliest hour at which the simulated fire reaches each. Travel time, traffic, smoke and closed roads are not modelled, so the result shows roads that *could be cut*, never a road that is safe.

### 3.8 Energy sites (built)

COS 2025 has outlines without names; DGEG has names, power and licences, on outlines or on circles drawn around a point (2.2). They are joined by location, separately for each kind of plant:

1. A DGEG shape belongs to every COS outline of the same kind that it touches; if it touches none, to the nearest one within 100 m. The limit was read from the data: 124 of the 166 solar plants with an operating licence lie within 100 m of a COS outline,
   and only five more within 1 km.
2. The COS outline stays, and receives the names. The installed power is given only when one plant with one value lies on it, because DGEG repeats or splits the value between the shapes of a plant.
3. What is on the ground counts, with or without a licence: every COS outline stays. A DGEG outline that matches none of them is added when it is licensed to operate; without that licence it goes to a separate layer of planned plants and is not counted as existing. A circle is never used as an outline: without a match it stays a point.
4. Wind turbines are points.

No OpenStreetMap data is used, so this file is free of the share-alike condition of the ODbL.

## 4. Results so far

> **In plain words.** In the area tried, joining the sources gave ten times more buildings than OpenStreetMap alone, and about nine in ten of the added ones
> were judged real. The laser map finds roofs that the others miss, but also misses some.

### 4.1 Joining two sources

Area: Loriga and surroundings, Serra da Estrela (7.73 to 7.64° W, 40.28 to 40.36° N).

**Table 7. Result of the joining.**

| | Outlines |
|---|---|
| OpenStreetMap | 173 |
| Microsoft, added | 1 643 |
| **Total** | **1 816** |
| Microsoft, same as OpenStreetMap | 121 |
| Added outlines marked for checking | 14 |

With a limit of 0.1, 0.2, 0.3 or 0.5, the outlines treated as the same building are 133, 130, 121 or 102 (counted over the area and its edge).

Fifty of the added outlines were picked at random and compared with aerial photographs by one person: 45 were buildings, 2 were not, 2 were doubtful and 1 was not judged.
Some roofs had no outline, and some outlines divided one roof. The share holds for this area only.

### 4.2 The LiDAR building map against the joined outlines

In the same area the LiDAR map has 1 549 shapes.

**Table 8. Share of each outline covered by LiDAR shapes.**

| Outlines | Half or more | Less than half | None |
|---|---|---|---|
| OpenStreetMap (173) | 136 | 23 | 14 |
| Microsoft (1 643) | 1 253 | 214 | 176 |
| Judged to be buildings (48) | 39 | 5 | 4 |
| Judged not to be buildings (7) | 1 | 6 | 0 |

The last two rows include outlines judged outside the random sample. Four of 48 real buildings have no LiDAR shape, so an outline must not be removed for that reason alone. In the other direction, 395 LiDAR shapes touch no
outline, 114 of them larger than 40 m²; 190 hold two or more outlines.

**Table 9. The three sources joined, in three kinds of place.** All three lie in the interior of central Portugal.

| | Mountain villages | Town | Plain with farms |
|---|---|---|---|
| Area | Loriga | Covilhã | Cova da Beira |
| Box (W, S, E, N) | -7.73, 40.28, -7.64, 40.36 | -7.53, 40.26, -7.48, 40.30 | -7.45, 40.27, -7.33, 40.35 |
| OpenStreetMap | 173 | 2 432 | 96 |
| Microsoft, added | 1 643 | 2 615 | 4 778 |
| LiDAR alone, added | 377 | 521 | 660 |
| of which over 40 m² | 96 | 200 | 210 |
| **Total** | **2 193** | **5 568** | **5 534** |
| Parts that no other source has, kept and marked | 314 | 1 452 | 794 |
| of which from Microsoft, not seen by LiDAR | 1 | 120 | 5 |
| Shapes in doubt, kept and marked, parts included | 31 | 123 | 35 |
| Outlines not seen by LiDAR | 200 (11 %) | 307 (6 %) | 519 (11 %) |

OpenStreetMap alone would show 8 % of the buildings in the villages, 44 % in the town and 2 % in the plain. The shapes that only LiDAR shows may be buildings, tanks, ruins or errors; a random
sample of 50 in each area is marked for checking.

A look over the joined map of Covilhã against photographs of 2025, by one person and without a count, found that it shows somewhat too much: green areas, roads and cemeteries. The marks above
find such places only where OpenStreetMap has drawn them.

### 4.3 Overture against Microsoft

In the centre of Loriga (7.70 to 7.68° W, 40.317 to 40.332° N) Overture's release of 16 December 2026 has 423 buildings: 405 from Microsoft and 18 from OpenStreetMap. Microsoft's own
file of 12 November 2026 has 570, of which 150 have no counterpart in Overture; their median area is 128 m². The reason is not known.

### 4.4 Uses attached

**Table 10. Places attached to buildings, and buildings with a known use.**

| | Loriga | Covilhã | Cova da Beira |
|---|---|---|---|
| Schools attached | 2 of 2 | 16 of 20 | 2 of 2 |
| Hotels, rural tourism and camp sites attached | 8 of 8 | 11 of 11 | 4 of 4 |
| Local accommodation attached | 28 of 34 | 87 of 146 | 6 of 10 |
| Local accommodation with an unreliable position | 0 | 52 | 0 |
| **Shapes with a known use** | **127 of 2 507 (5 %)** | **1 038 of 7 020 (15 %)** | **114 of 6 328 (2 %)** |

The use of most buildings stays unknown, because OpenStreetMap marks them only as "building". Attached places have not been checked on the ground.

**Table 11. Energy sites of mainland Portugal.**

| Kind | COS outlines | with a DGEG name | DGEG outlines added | Planned, kept apart | Points |
|---|---|---|---|---|---|
| Solar | 622 | 240 | 46 | 326 | 37 |
| Hydroelectric | 96 | 49 | 0 | — | 139 |
| Thermal and cogeneration | 26 | 0 | 26 | 14 | 1 |
| Wind | 4 | 3 | 0 | — | 2 886 |
| Substations | 342 | — | — | — | — |

The 240 solar plants with a name hold 6 637 of the 8 477 ha of solar plants in COS: the large ones are named, the small ones often are not. The 372 solar outlines that only DGEG has cover 9 727 ha, but only 57 ha of them are licensed to operate. Most are therefore
probably plants not yet built, and the 326 without that licence are kept apart. The licence is not proof in the other direction: 96 of the 240 named plants have no operating licence recorded and yet are mapped as solar plants in COS.
The outlines exist already, so no new classification of satellite images is needed for the plants in COS.

### 4.5 The national map

The whole mainland was built on 24 December 2026: 467 blocks in 31 minutes with 8 processes, with no failed block and no unreadable Microsoft outline.

**Table 11b. Shapes of the national map, by source.**

| Shapes from | Number | Share |
|---|---:|---:|
| Microsoft | 4 427 508 | 48.9 % |
| OpenStreetMap | 1 996 836 | 22.0 % |
| LiDAR map, parts no outline covers | 1 530 970 | 16.9 % |
| LiDAR map, whole shapes | 835 313 | 9.2 % |
| Microsoft, parts no other shape covers | 270 615 | 3.0 % |
| **All** | **9 061 242** | |

The number is of shapes, not of buildings: a part is a piece of a roof, and a building can have several. In doubt (rule 6) are 126 006 shapes, or 1.4 %: road 82 010, green 22 107, cemetery 9 054, parking 6 713, water 6 122.
A use is known for 1 218 003 shapes (13.4 %).

**Table 11c. Shapes with a use, by the source of the use.**

| Source of the use | Shapes | Of all |
|---|---:|---:|
| OpenStreetMap | 656 687 | 7.2 % |
| Land use, COS 2025 | 476 756 | 5.3 % |
| Local accommodation | 44 285 | 0.5 % |
| Hotels, rural tourism, camp sites | 33 885 | 0.4 % |
| Schools | 6 390 | 0.1 % |

The most frequent are dwelling (407 818), industry (239 068), farm (118 500), lodging (86 844), trade and services (43 717) and school (40 418). Among the others are hospital (4 064), health centre (2 692), care home (2 198), fire station (1 764) and police (1 640). These are shapes, not places: a hospital with
ten buildings counts ten times, and a use given to the grounds of a place, such as a camp site, is given to every shape in them.

The kind of area is known for 9 050 216 shapes (99.9 %): settlement 33.3 %, town 27.2 %, farmland 13.5 %, scattered houses 10.6 %. In forest or shrubland stand 457 205 shapes (5.0 %).

Of all shapes, 9 620 (0.1 %) lie more than about 150 m outside the outlines of the municipalities, which are simplified to 100 m; they stand along the coast and the border and are kept.

**Weight.** The map squares (vector tiles, zoom 13) are 6 599 files with 290 MB, or about 160 MB packed (estimated from one square in twenty). Half of them are below 18 KB. The heaviest has 1.15 MB, or 0.61 MB packed. A browser loads only the squares in view.
The GeoPackage of the whole country has 3.0 GB. GitHub Pages allows
[1 GB for a site and about 100 GB of traffic a month](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).

### 4.6 A height source that was rejected

[Microsoft's global building density and height data](https://github.com/microsoft/buildings) (fourth quarter of 2023) give one mean height for each cell of 76 m on the Web Mercator grid (about 58 m on the ground at this latitude). In Loriga the median is 2.5 m and the highest value
8.6 m; in the centre of Viseu 6 and 17 m; in Baixa, Lisbon, 8.6 and 19.5 m. The cells mix roofs, yards and streets, so the values are not heights of buildings and are not used.

## 5. What is missing

> **In plain words.** This is the shopping list. The first lines matter most, because they are places where people need more time to leave.

**Table 12. Information without a sufficient open source, by priority.** "Needed" means a national list with positions and a licence that allows reuse.

| No. | Missing | Why it matters | What exists | Where it might be |
|---|---|---|---|---|
| M1 | **Care homes** and other residential care, with capacity | Residents need help and time | OpenStreetMap, far from complete (Table 4) | [Carta Social](https://www.cartasocial.pt/inicio) (GEP/MTSSS): reports found, no open list with positions |
| M2 | Schools: **number of pupils**; coordinates of 754 schools of the mainland | Many children in one place, at known hours | National list with positions (Table 3) | The education administration that publishes the list; [dados.gov.pt](https://dados.gov.pt) |
| M3 | **Health centres** and hospitals without emergency service | Patients; also needed as services | OpenStreetMap; hospitals with emergency service (Table 3) | SNS |
| M4 | **Residents and dwellings** by place | People, not only roofs; needed for the legal term *área edificada* | INE 2021, service not reachable when checked | INE |
| M5 | **Shelters and meeting points** of village safety programmes | Where people are told to go | None found | ANEPC, municipalities |
| M6 | Fire stations, police and civil protection | Services that must keep working | OpenStreetMap | ANEPC, GNR, PSP |
| M7 | Whether a dwelling is lived in all year, in summer or not at all | Village population changes several times over in August | None found by building | INE (by area) |
| M8 | Industry with dangerous substances | Explosion, toxic smoke | Fuel stations, places with explosives, pipelines (Table 3) | Agência Portuguesa do Ambiente |
| M9 | Farms with animals | Animals cannot leave by themselves | None found | DGAV; IFAP |
| M10 | Telecommunication masts, all operators | Loss of telephone and emergency networks | DGT easements (Table 3), not yet read; OpenStreetMap, not counted | ANACOM |
| M11 | Water supply: reservoirs, pumping, treatment | Water for people and for fire fighting | Waste water plants; water points | ERSAR; municipalities |
| M12 | Heliports and aircraft bases | Fire fighting | Aerodromes | ANAC; ANEPC |
| M13 | Museums and archives | Heritage | Listed monuments (Table 3); OpenStreetMap | Património Cultural, I.P. |
| M14 | Building material, roof and age | How a building resists | None found by building | INE (by area) |
| M15 | Height of each building | Three dimensions; floors | LiDAR models (3.5), not processed | DGT |
| M16 | Roads that can be used to leave: width, surface, dead ends, weight limits | Time to leave | OpenStreetMap, in part; national roads (Table 6) | Municipalities |
| M17 | High-voltage lines and substations from the operators | Cause of fires; danger for crews; loss of supply | OpenStreetMap (Table 4), completeness not measured; easement areas of DGT (Table 3) | REN; E-REDES |

The last column names the body likely to hold the information. It does not mean that the data are open.

## 6. Limitations

- **Outlines are not people.** Neither a building nor its use says who is inside at a given hour.
- **Completeness is uneven.** Three areas were tried, all inland and in one region, and only one was checked against photographs. The coast, large cities and other countries can be better or worse.
- **Sources have different dates.** The laser survey is of 2024, Microsoft's pictures span several years, OpenStreetMap changes daily.
- **Official positions can be wrong**, which is why their stated reliability is kept.
- **Absence proves nothing.** "Unknown" and "not on the map" must not be read as "empty" or "safe".
- **Services limit requests.** DGT's service gave 100 records for each request and refused fast repetition, so whole layers must be downloaded once and kept as files, not asked for by every
  visitor.
- **Licences combine.** A file that contains OpenStreetMap data is shared under the ODbL. What a Portuguese public body makes available on the Internet can be reused without authorisation, unless there is a notice against it or it is clearly under copyright ([Law 26/2016](https://www.pgdlisboa.pt/leis/lei_mostra_articulado.php?nid=2591&tabela=leis), article 21). Sources with such a notice, and those of other owners without a licence, are not published.

## 7. Next steps

1. Check the added LiDAR shapes against photographs, add the coast and a large city, and decide which kept parts belong to a neighbouring building (3.2).
2. Add transport and the other sources of Table 3, then build the whole country, one file for each theme, so that each can be used alone and keeps its own licence; as files for geographic information systems and as map squares for the web page.
3. Build the settlements (3.4).
4. Show the map on the web page, at world and regional level, and join it to the simulated fire (3.6).
5. Process heights area by area (3.5).

## References

- Decreto-Lei n.º 82/2021, de 13 de outubro, consolidated text, article 3. Procuradoria-Geral Regional de Lisboa.
- Direção-Geral do Território (2026). *Mapa de Construções LiDAR 2024*, description of the data set. dados.gov.pt.
- Direção-Geral do Território (2026). *Carta de Interface de Áreas Edificadas Conjuntural 2025*, description of the data set. dados.gov.pt.
- Microsoft. *GlobalMLBuildingFootprints*, repository documentation, read in December 2026.
- Overture Maps Foundation. *Buildings, places and divisions guides*, read in December 2026.
