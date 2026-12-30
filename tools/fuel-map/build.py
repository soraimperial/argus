"""National fuel model map of mainland Portugal for one fire season, with the rules of FUMOD.

The rules are those of Sa et al. (2023, MethodsX 10, 102218), written again from the article and from the expressions
in the authors' toolbox (github.com/anasa30/PT_FuelModels) and applied to newer layers. Steps, in the order of the
article: 1 land cover, 2 irrigated land, 3 open pine and oak stands, 4 burnt land, 5 burnt shrubland, 6 burnt
eucalypt, 7 burnt maritime pine, 10 Atlantic or Mediterranean shrubs. Not done here: the satellite correction inside
step 5, step 8 (confidential data of the pulp companies) and step 9 (land burnt earlier in the same year).

Two maps:
    strict  the rules above with the class table of the article; "years since fire" is the map year minus the year of the
            last fire, counting only fires of earlier years.
    argus   for a date. The class table of the page (crosswalk-cos2025.json); fires up to that date, by whole years
            completed (land burnt less than a year ago does not burn); crops and pasture are low grass again one year
            after a fire; irrigated land only in temporary crops; and one more step, 11, that looks for shrubs under cork and holm oak: in the height maps (surface minus ground)
            where they exist, elsewhere in the yearly 10 m land cover map (COSc 2025).

Run from the repository folder with the Python that has GDAL and numpy (conda environment gis_env):
    python tools/fuel-map/build.py layers 100
    python tools/fuel-map/build.py map 100 2026
    python tools/fuel-map/build.py layers 25 cover trees fumod
    python tools/fuel-map/build.py ground 100
    python tools/fuel-map/build.py ages 25 2025-08-01
    python tools/fuel-map/build.py argus 25 2025-08-01
"""
import datetime
import glob
import json
import os
import re
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from osgeo import gdal, ogr

import heights

gdal.UseExceptions()

OUT = 'sources/fuel-map'
COS = f'{OUT}/cos2025v1.gpkg'
FIRES = 'sources/icnf/ardida_*.json'
TREES = 'sources/copernicus-tcd/*.zip'
FUMOD = 'sources/fumod/FUMOD/Inputs/DATASETS.gdb'
COSC = '/vsizip/sources/COSc2025.zip/COSc2025/COSc_2025_N3_v1_TM06.tif'
HEIGHTS = 'sources/lidar'
CROSSWALK = 'regions/portugal/crosswalk-cos2025.json'
MODELS = 'regions/portugal/fuels.json'
EPSG = 'EPSG:32629'
X0, Y0, WIDTH, HEIGHT = 455455, 4667237, 278900, 576100  # metres; the grid of the FUMOD maps
FIRST_FIRE_YEAR = 1975
NO_FUEL = 98  # does not burn
DAY0 = datetime.date(1975, 1, 1)
NO_DATE = (8, 1)  # month and day given to a fire known only by its year

# Step 11, choices of Argus. Shrubs: what stands over SHRUB_HEIGHT away from the trees (over 2 m, heights.py).
GROUND_CELL = 100
SHRUB_HEIGHT = 25  # cm
SHRUB_COVER = 1 / 3  # of the ground between the trees; the limit of the national guide for undergrowth that counts
LEAST_GROUND = 0.25  # part of the cell that must be free of trees to be measured
COSC_SHRUB, COSC_LIMIT = 410, 10  # class number; % of the cell
FEW, SHRUBS = 1, 2
STEP_MEASURED, STEP_COSC = 111, 112

# COS 2025 class to model number, matched by NAME with Table 2 of the article (made for COS 2018). First match wins.
STRICT = [
    ('2.1.1.2', 98), ('2.4', 98), ('2.1', 231), ('2.2', 235), ('2.3', 231), ('3.1.1', 231), ('3.1.2', 232), ('4', 232),
    ('5.1.1.1', 222), ('5.1.1.2', 222), ('5.1.1.3', 221), ('5.1.1.4', 221), ('5.1.1.5', 221), ('5.1.1.6', 223),
    ('5.1.1.7', 233), ('5.1.1.8', 221), ('5.1.2', 227), ('6', 233), ('7.1.3.1', 235), ('1', 98), ('7', 98), ('8', 98), ('9', 98),
]
CORK_HOLM, EUCALYPT, MARITIME, STONE, SHRUB = (5111, 5112), 5116, 5121, 5122, 6111
OAK_PASTURE, CROPS = (4211, 4212), 2111
FARMLAND = (2000, 4000)  # crops, vines, orchards, olives and pasture (COS classes 2 and 3)
LOW_GRASS = 232
CONIFERS = (5120, 5130)  # COS classes 5.1.2
STEP_YOUNG_PINE = 70  # step 7 where the last fire was less than BARE_YEARS ago (Argus)
BARE_YEARS = 10  # whole years after a fire during which conifers have almost no tree cover


def grid(cell):
    return (X0, cell, 0, Y0, 0, -cell), WIDTH // cell, HEIGHT // cell


def create(name, cell, kind):
    transform, w, h = grid(cell)
    ds = gdal.GetDriverByName('GTiff').Create(f'{OUT}/{name}_{cell}.tif', w, h, 1, kind, ['COMPRESS=DEFLATE', 'TILED=YES'])
    ds.SetGeoTransform(transform)
    srs = ogr.osr.SpatialReference()
    srs.SetFromUserInput(EPSG)
    ds.SetProjection(srs.ExportToWkt())
    return ds


def save(name, array, cell, kind):
    ds = create(name, cell, kind)
    ds.GetRasterBand(1).WriteArray(array)


def read(name, cell):
    return gdal.Open(f'{OUT}/{name}_{cell}.tif').ReadAsArray()


def burn(source, sql, attribute, cell, kind=gdal.GDT_Int32):
    """Polygons to cells by the cell centre; the value comes from a numeric column."""
    transform, w, h = grid(cell)
    vector = gdal.VectorTranslate('/vsimem/v.gpkg', source, options=gdal.VectorTranslateOptions(
        format='GPKG', dstSRS=EPSG, SQLStatement=sql, SQLDialect='SQLite' if sql else None, layerName='v', geometryType='PROMOTE_TO_MULTI'))
    ds = gdal.GetDriverByName('MEM').Create('', w, h, 1, kind)
    ds.SetGeoTransform(transform)
    ds.SetProjection(vector.GetLayer(0).GetSpatialRef().ExportToWkt())
    gdal.RasterizeLayer(ds, [1], vector.GetLayer(0), options=[f'ATTRIBUTE={attribute}'])
    vector = None
    gdal.Unlink('/vsimem/v.gpkg')
    return ds.ReadAsArray()


def make_cover(cell):
    sql = "SELECT CAST(REPLACE(cos25v1_n4_c, '.', '') AS INTEGER) AS k, geom FROM cos2025v1"
    save('cover', burn(COS, sql, 'k', cell, gdal.GDT_Int16), cell, gdal.GDT_Int16)


def make_trees(cell):
    transform, w, h = grid(cell)
    files = [f'/vsizip/{z}/{name}' for z in (p.replace('\\', '/') for p in sorted(glob.glob(TREES)))
             for name in zipfile.ZipFile(z).namelist() if name.endswith('.tif')]
    mosaic = gdal.BuildVRT('/vsimem/t.vrt', files, srcNodata=255, VRTNodata=255)
    ds = gdal.Warp('', mosaic, format='MEM', dstSRS=EPSG, width=w, height=h, resampleAlg='average', dstNodata=255,
                   outputBounds=(X0, Y0 - HEIGHT, X0 + WIDTH, Y0), multithread=True, overviewLevel='NONE')
    save('trees', ds.ReadAsArray().astype(np.uint8), cell, gdal.GDT_Byte)


def make_fires(cell):
    """One bit per year since 1975, so that any map year can be worked out from the same file."""
    transform, w, h = grid(cell)
    bits = np.zeros((h, w), np.uint64)
    for path in sorted(p.replace('\\', '/') for p in glob.glob(FIRES)):
        source = ogr.Open(path)
        name = source.GetLayer(0).GetName()
        with open(path, encoding='utf-8') as handle:
            years = sorted({f['properties']['Ano'] for f in json.load(handle)['features']})
        for year in years:
            cells = burn(path, f'SELECT 1 AS k, geometry FROM "{name}" WHERE Ano = {year}', 'k', cell) > 0
            bits |= cells.astype(np.uint64) << np.uint64(year - FIRST_FIRE_YEAR)
        print(' ', os.path.basename(path), len(years), 'year(s)', flush=True)
    save('fires', bits, cell, gdal.GDT_UInt64)


def make_fumod(cell):
    """Irrigated land (CORINE 2018) and shrub type, as published by the authors at 100 m."""
    _, w, h = grid(cell)
    for name, layer in (('irrigated', 'DATASET_B'), ('shrubs', 'DATASET_H')):
        ds = gdal.Warp('', f'OpenFileGDB:"{FUMOD}":{layer}', format='MEM', dstSRS=EPSG, width=w, height=h,
                       resampleAlg='near', outputBounds=(X0, Y0 - HEIGHT, X0 + WIDTH, Y0))
        save(name, ds.ReadAsArray().astype(np.uint8), cell, gdal.GDT_Byte)


def day_number(date):
    return (date - DAY0).days


def fire_day(properties):
    """Day number of a fire: its start, or 1 August of its year when only the year is known."""
    start = properties.get('DH_Inicio')
    return day_number(datetime.date.fromisoformat(start[:10]) if start else datetime.date(properties['Ano'], *NO_DATE))


def make_ages(cell, date):
    """Day of the last fire before `date` (0 = none known) and number of years with fire."""
    limit = day_number(date)
    _, w, h = grid(cell)
    last, count = np.zeros((h, w), np.int16), np.zeros((h, w), np.uint8)
    for path in sorted(p.replace('\\', '/') for p in glob.glob(FIRES)):
        with open(path, encoding='utf-8') as handle:
            data = json.load(handle)
        years = {}
        for feature in data['features']:
            day = fire_day(feature['properties'])
            if feature['geometry'] and day < limit:
                years.setdefault(feature['properties']['Ano'], []).append((day, feature['geometry']))
        for year, fires in sorted(years.items()):
            fires.sort(key=lambda fire: fire[0])  # the later fire is drawn over the earlier one
            features = [{'type': 'Feature', 'properties': {'k': day}, 'geometry': shape} for day, shape in fires]
            gdal.FileFromMemBuffer('/vsimem/f.json', json.dumps({'type': 'FeatureCollection', 'crs': data.get('crs'), 'features': features}).encode())
            days = burn('/vsimem/f.json', None, 'k', cell, gdal.GDT_Int16)
            gdal.Unlink('/vsimem/f.json')
            np.maximum(last, days, out=last)
            count += days > 0
        print(' ', os.path.basename(path), len(years), 'year(s)', flush=True)
    save(f'last{date}', last, cell, gdal.GDT_Int16)
    save(f'count{date}', count, cell, gdal.GDT_Byte)


def years_completed(date):
    """Table from the day number of a fire to the class of age used by `fumod`, for a map of `date`.

    The article counts calendar years: 1 = burnt last year, does not burn. Here that is less than one whole year;
    from the first birthday on, the land is in the next class (2 to 3)."""
    limit = day_number(date)
    table = np.zeros(limit + 1, np.uint8)
    for day in range(1, limit + 1):
        fire = DAY0 + datetime.timedelta(day)
        whole = date.year - fire.year - ((date.month, date.day) < (fire.month, fire.day))
        table[day] = whole + 1 if whole < 2 else whole
    return table


def measure_square(job):
    """Free and shrub pixels of a square of 1 km (2 m, EPSG:3763), counted in the 100 m cells of the map."""
    x, y, source = job
    if isinstance(source, str):
        ds = gdal.Open(source)
        t = ds.GetGeoTransform()
        light = ds.ReadAsArray(round((x - t[0]) / 2), round((t[3] - y) / 2), heights.SIDE, heights.SIDE)
    else:
        found, error = heights.read_pair(source)
        if error:
            return None, error
        light = found[2]
    free = heights.free_of_trees(light)
    shrub = free & (light > SHRUB_HEIGHT)
    source, target = ogr.osr.SpatialReference(), ogr.osr.SpatialReference()
    source.ImportFromEPSG(3763)
    target.SetFromUserInput(EPSG)
    for reference in (source, target):
        reference.SetAxisMappingStrategy(ogr.osr.OAMS_TRADITIONAL_GIS_ORDER)
    move = ogr.osr.CoordinateTransformation(source, target)
    (ax, ay, _), (bx, by, _), (cx, cy, _) = (move.TransformPoint(float(a), float(b)) for a, b in ((x, y), (x + 1000, y), (x, y - 1000)))
    v = (np.arange(heights.SIDE) + 0.5) / heights.SIDE
    east, north = ax + (bx - ax) * v[None] + (cx - ax) * v[:, None], ay + (by - ay) * v[None] + (cy - ay) * v[:, None]
    _, w, h = grid(GROUND_CELL)
    column, row = ((east - X0) // GROUND_CELL).astype(int), ((Y0 - north) // GROUND_CELL).astype(int)
    inside = (column >= 0) & (column < w) & (row >= 0) & (row < h)
    cells, inverse = np.unique((row * w + column)[inside], return_inverse=True)
    return (cells, np.bincount(inverse, free[inside]), np.bincount(inverse, shrub[inside])), None


def height_squares():
    """Every square of 1 km with heights, once: from the light files of heights.py, else from the original maps."""
    squares = {}
    for path in sorted(p.replace('\\', '/') for p in glob.glob(f'{heights.LIGHT}/heights-*.tif')):
        ds = gdal.Open(path)
        t = ds.GetGeoTransform()
        across, down = ds.RasterXSize // heights.SIDE, ds.RasterYSize // heights.SIDE
        summary = gdal.Open(path.replace('heights-', 'structure-')).ReadAsArray()[3]
        some = (summary != heights.NO_CELL).reshape(down, heights.CELLS, across, heights.CELLS).any((1, 3))
        for row, column in zip(*np.nonzero(some)):
            squares.setdefault((int(t[0]) + 1000 * int(column), int(t[3]) - 1000 * int(row)), path)
    maps = [{re.search(r'-(\d{6}-\d\d-\d{4})', os.path.basename(p)).group(1): p for p in glob.glob(f'{HEIGHTS}/**/{kind}/*.tif', recursive=True)}
            for kind in heights.KINDS]
    for key in sorted(maps[0].keys() & maps[1].keys()):
        pair = maps[0][key], maps[1][key]
        corner = heights.place(pair)
        if corner:
            squares.setdefault(corner, pair)
    return [(x, y, source) for (x, y), source in squares.items()]


def make_measured():
    """0 = not measured, 1 = few shrubs between the trees, 2 = shrubs on more than a third of that ground."""
    _, w, h = grid(GROUND_CELL)
    free, shrub = np.zeros(w * h), np.zeros(w * h)
    jobs = height_squares()
    with ProcessPoolExecutor(8) as pool:
        for result, error in pool.map(measure_square, jobs, chunksize=16):
            if error:
                print('  not read:', error)
                continue
            cells, a, b = result
            free[cells] += a
            shrub[cells] += b
    enough = free >= LEAST_GROUND * (GROUND_CELL / 2) ** 2
    out = np.zeros(w * h, np.uint8)
    out[enough] = np.where(shrub[enough] > SHRUB_COVER * free[enough], SHRUBS, FEW)
    save('measured', out.reshape(h, w), GROUND_CELL, gdal.GDT_Byte)
    print(' ', len(jobs), 'squares with heights,', int(enough.sum()), 'cells measured')


def make_cosc():
    """Shrub pixels of the yearly land cover map, % of each 100 m cell (255 = outside the map)."""
    _, w, h = grid(GROUND_CELL)
    out = np.full((h, w), 255, np.uint8)
    for top in range(0, h, 500):
        rows = min(500, h - top)
        y = Y0 - top * GROUND_CELL
        a = gdal.Warp('', COSC, format='MEM', dstSRS=EPSG, outputBounds=(X0, y - rows * GROUND_CELL, X0 + w * GROUND_CELL, y), xRes=10, yRes=10,
                      resampleAlg='near', dstNodata=0, outputType=gdal.GDT_UInt16, multithread=True).ReadAsArray()
        blocks = a.reshape(rows, 10, w, 10)
        known = (blocks > 0).sum((1, 3))
        share = 100 * (blocks == COSC_SHRUB).sum((1, 3)) / np.maximum(known, 1)
        out[top:top + rows] = np.where(known >= 50, np.round(share), 255)
    save('cosc', out, GROUND_CELL, gdal.GDT_Byte)


def fire_history(bits, year):
    """Years since the last fire (0 = none known) and mean interval between fires, from the years before `year`."""
    n = year - FIRST_FIRE_YEAR
    known = bits & np.uint64((1 << n) - 1)
    since = np.zeros(bits.shape, np.uint8)
    count = np.zeros(bits.shape, np.uint8)
    for i in range(n):
        burnt = (known >> np.uint64(i)) & np.uint64(1) > 0
        since[burnt] = n - i
        count += burnt
    with np.errstate(divide='ignore'):
        return since, n / count


def page_table():
    """The class table of the page, with the model numbers. A class without fuel does not burn."""
    with open(MODELS, encoding='utf-8') as handle:
        numbers = {m['code']: m['number'] for m in json.load(handle)['models']}
    with open(CROSSWALK, encoding='utf-8') as handle:
        return [(c['code'], numbers[c['fuel']] if c['fuel'] else NO_FUEL) for c in json.load(handle)['classes']]


def base_fuel(cover, table):
    models = np.zeros(10000, np.uint8)
    for code in np.flatnonzero(np.bincount(cover.ravel(), minlength=10000)):
        if code > 0:
            dotted = '.'.join(str(code))
            models[code] = next(m for start, m in table if dotted.startswith(start))
    return models[cover]


def shrub_signs(measured, cosc):
    """What is known of the ground under the oaks and where from: the height maps first, then the yearly map."""
    signs = np.where(measured > 0, measured, np.where(cosc <= 100, np.where(cosc >= COSC_LIMIT, SHRUBS, FEW), 0))
    return signs, np.where(measured > 0, STEP_MEASURED, STEP_COSC)


def fumod(cover, trees, irrigated, shrubs, since, interval, table, signs=None):
    """The steps of the article. Returns the model number of each cell and the last step that set it.

    With `signs` (Argus) step 11 is added, before the burnt land; irrigated land counts only in temporary crops; and burnt
    crops and pasture are low grass from one year after the fire, never shrubs."""
    fuel = base_fuel(cover, table)
    step = (fuel > 0).astype(np.uint8)
    burns = (fuel > 0) & (fuel != NO_FUEL)

    def put(where, model, number):
        fuel[where] = model
        step[where] = number if np.isscalar(number) else number[where]

    put((irrigated == 13) & (fuel > 0 if signs is None else cover == CROPS), NO_FUEL, 2)
    known = trees <= 100
    put(np.isin(cover, (MARITIME, STONE)) & known & (trees < 40), 234, 3)
    oak = np.isin(cover, CORK_HOLM) & known
    put(oak & (trees < 10), 232, 3)
    put(oak & (trees >= 10) & (trees < 40), 234, 3)
    if signs is not None:
        found, source = signs
        pasture = np.isin(cover, OAK_PASTURE)
        put(pasture & (found == FEW), 232, source)
        shrubby = (pasture | np.isin(cover, CORK_HOLM)) & known & (found == SHRUBS)
        put(shrubby & (trees < 40), 234, source)
        put(shrubby & (trees >= 40), 222, source)
    farmland = (cover >= FARMLAND[0]) & (cover < FARMLAND[1]) & (signs is not None)
    grass = farmland & (fuel != NO_FUEL)  # irrigated fields stay as they are
    put(burns & (since == 1), NO_FUEL, 4)
    for first, last, model in ((2, 3, 235), (4, 5, 234)):
        put(burns & ~farmland & (since >= first) & (since <= last), model, 4)
    put(grass & (since >= 2) & (since <= 5), LOW_GRASS, 4)
    shrub = cover == SHRUB
    for first, last, model in ((1, 1, NO_FUEL), (2, 3, 235), (4, 8, 234), (9, 10, 233)):
        put(shrub & (since >= first) & (since <= last), model, 5)
    put((cover == EUCALYPT) & (since >= 3) & (since <= 5), 233, 6)
    pine = cover == MARITIME
    put(pine & (since >= 6), 233, 7)
    if signs is not None:
        step[pine & (since >= 6) & (since < BARE_YEARS)] = STEP_YOUNG_PINE
    put(pine & (since >= 10) & (since <= 20) & (interval > 12), 4, 7)
    fuel[(shrubs == 2) & (fuel == 233)] = 236
    fuel[(shrubs == 2) & (fuel == 234)] = 237
    return fuel, step


def is_bare(cover, step):
    """Forest of the land cover map whose trees burnt and are not back: conifers up to 5 years after a fire (step 4), maritime pine up to 9."""
    return (CONIFERS[0] <= cover < CONIFERS[1] and step == 4) or step == STEP_YOUNG_PINE


def make_map(cell, year):
    layers = [read(n, cell) for n in ('cover', 'trees', 'irrigated', 'shrubs')]
    since, interval = fire_history(read('fires', cell), year)
    fuel, step = fumod(*layers, since, interval, STRICT)
    save(f'strict{year}', fuel, cell, gdal.GDT_Byte)
    save(f'step{year}', step, cell, gdal.GDT_Byte)


def make_argus(cell, date):
    """In strips, since 25 m is 257 million cells."""
    _, w, h = grid(cell)
    table, ages = page_table(), years_completed(date)
    sources = [gdal.Open(f'{OUT}/{n}_{cell}.tif') for n in ('cover', 'trees', 'irrigated', 'shrubs', f'last{date}', f'count{date}')]
    ground = [read(n, GROUND_CELL) for n in ('measured', 'cosc')]
    many = GROUND_CELL // cell
    fuel_map, step_map = create(f'argus{date}', cell, gdal.GDT_Byte), create(f'argus-step{date}', cell, gdal.GDT_Byte)
    span = (date - DAY0).days / 365.25
    for top in range(0, h // many, 256):
        rows = min(256, h // many - top)
        cover, trees, irrigated, shrubs, last, count = (s.ReadAsArray(0, top * many, w, rows * many) for s in sources)
        measured, cosc = (g[top:top + rows].repeat(many, 0).repeat(many, 1) for g in ground)
        interval = span / np.maximum(count, 1)
        fuel, step = fumod(cover, trees, irrigated, shrubs, ages[last], interval, table, shrub_signs(measured, cosc))
        for target, array in ((fuel_map, fuel), (step_map, step)):
            target.GetRasterBand(1).WriteArray(array, 0, top * many)


if __name__ == '__main__':
    if len(sys.argv) < 3 or not re.fullmatch(r'\d+', sys.argv[2]):
        sys.exit(__doc__)
    size = int(sys.argv[2])
    makers = {'cover': make_cover, 'trees': make_trees, 'fires': make_fires, 'fumod': make_fumod}
    if sys.argv[1] == 'layers':
        for key in sys.argv[3:] or makers:
            makers[key](size)
    elif sys.argv[1] == 'map':
        make_map(size, int(sys.argv[3]))
    elif sys.argv[1] == 'ground':
        for key in sys.argv[3:] or ('measured', 'cosc'):
            {'measured': make_measured, 'cosc': make_cosc}[key]()
    elif sys.argv[1] in ('ages', 'argus'):
        {'ages': make_ages, 'argus': make_argus}[sys.argv[1]](size, datetime.date.fromisoformat(sys.argv[3]))
