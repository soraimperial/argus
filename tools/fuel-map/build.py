"""National fuel model map of mainland Portugal for one fire season, with the rules of FUMOD.

The rules are those of Sa et al. (2023, MethodsX 10, 102218), written again from the article and from the expressions
in the authors' toolbox (github.com/anasa30/PT_FuelModels) and applied to newer layers. Steps, in the order of the
article: 1 land cover, 2 irrigated land, 3 open pine and oak stands, 4 burnt land, 5 burnt shrubland, 6 burnt
eucalypt, 7 burnt maritime pine, 10 Atlantic or Mediterranean shrubs. Not done here: the satellite correction inside
step 5, step 8 (confidential data of the pulp companies) and step 9 (land burnt earlier in the same year).

"Years since fire" is the map year minus the year of the last fire, counting only fires of earlier years.

Run from the repository folder with the Python that has GDAL and numpy (conda environment gis_env):
    python tools/fuel-map/build.py layers 100
    python tools/fuel-map/build.py map 100 2026
"""
import glob
import json
import os
import re
import sys
import zipfile

import numpy as np
from osgeo import gdal, ogr

gdal.UseExceptions()

OUT = 'sources/fuel-map'
COS = f'{OUT}/cos2025v1.gpkg'
FIRES = 'sources/icnf/ardida_*.json'
TREES = 'sources/copernicus-tcd/*.zip'
FUMOD = 'sources/fumod/FUMOD/Inputs/DATASETS.gdb'
EPSG = 'EPSG:32629'
X0, Y0, WIDTH, HEIGHT = 455455, 4667237, 278900, 576100  # metres; the grid of the FUMOD maps
FIRST_FIRE_YEAR = 1975
NO_FUEL = 98  # does not burn

# COS 2025 class to model number, matched by NAME with Table 2 of the article (made for COS 2018). First match wins.
STRICT = [
    ('2.1.1.2', 98), ('2.4', 98), ('2.1', 231), ('2.2', 235), ('2.3', 231), ('3.1.1', 231), ('3.1.2', 232), ('4', 232),
    ('5.1.1.1', 222), ('5.1.1.2', 222), ('5.1.1.3', 221), ('5.1.1.4', 221), ('5.1.1.5', 221), ('5.1.1.6', 223),
    ('5.1.1.7', 233), ('5.1.1.8', 221), ('5.1.2', 227), ('6', 233), ('7.1.3.1', 235), ('1', 98), ('7', 98), ('8', 98), ('9', 98),
]
CORK_HOLM, EUCALYPT, MARITIME, STONE, SHRUB = (5111, 5112), 5116, 5121, 5122, 6111


def grid(cell):
    return (X0, cell, 0, Y0, 0, -cell), WIDTH // cell, HEIGHT // cell


def save(name, array, cell, kind):
    transform, w, h = grid(cell)
    ds = gdal.GetDriverByName('GTiff').Create(f'{OUT}/{name}_{cell}.tif', w, h, 1, kind, ['COMPRESS=DEFLATE', 'TILED=YES'])
    ds.SetGeoTransform(transform)
    srs = ogr.osr.SpatialReference()
    srs.SetFromUserInput(EPSG)
    ds.SetProjection(srs.ExportToWkt())
    ds.GetRasterBand(1).WriteArray(array)


def read(name, cell):
    return gdal.Open(f'{OUT}/{name}_{cell}.tif').ReadAsArray()


def burn(source, sql, attribute, cell):
    """Polygons to cells by the cell centre; the value comes from a numeric column."""
    transform, w, h = grid(cell)
    vector = gdal.VectorTranslate('/vsimem/v.gpkg', source, options=gdal.VectorTranslateOptions(
        format='GPKG', dstSRS=EPSG, SQLStatement=sql, SQLDialect='SQLite', layerName='v', geometryType='PROMOTE_TO_MULTI'))
    ds = gdal.GetDriverByName('MEM').Create('', w, h, 1, gdal.GDT_Int32)
    ds.SetGeoTransform(transform)
    ds.SetProjection(vector.GetLayer(0).GetSpatialRef().ExportToWkt())
    gdal.RasterizeLayer(ds, [1], vector.GetLayer(0), options=[f'ATTRIBUTE={attribute}'])
    vector = None
    gdal.Unlink('/vsimem/v.gpkg')
    return ds.ReadAsArray()


def make_cover(cell):
    sql = "SELECT CAST(REPLACE(cos25v1_n4_c, '.', '') AS INTEGER) AS k, geom FROM cos2025v1"
    save('cover', burn(COS, sql, 'k', cell).astype(np.int16), cell, gdal.GDT_Int16)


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


def base_fuel(cover, table):
    fuel = np.zeros(cover.shape, np.uint8)
    for code in np.unique(cover[cover > 0]):
        dotted = '.'.join(str(code))
        fuel[cover == code] = next(m for start, m in table if dotted.startswith(start))
    return fuel


def fumod(cover, trees, irrigated, shrubs, since, interval, table):
    """The steps of the article. Returns the model number of each cell and the last step that set it."""
    fuel = base_fuel(cover, table)
    step = (fuel > 0).astype(np.uint8)
    burns = (fuel > 0) & (fuel != NO_FUEL)

    def put(where, model, number):
        fuel[where] = model
        step[where] = number

    put((irrigated == 13) & (fuel > 0), NO_FUEL, 2)
    known = trees <= 100
    put(np.isin(cover, (MARITIME, STONE)) & known & (trees < 40), 234, 3)
    oak = np.isin(cover, CORK_HOLM) & known
    put(oak & (trees < 10), 232, 3)
    put(oak & (trees >= 10) & (trees < 40), 234, 3)
    for first, last, model in ((1, 1, NO_FUEL), (2, 3, 235), (4, 5, 234)):
        put(burns & (since >= first) & (since <= last), model, 4)
    shrub = cover == SHRUB
    for first, last, model in ((1, 1, NO_FUEL), (2, 3, 235), (4, 8, 234), (9, 10, 233)):
        put(shrub & (since >= first) & (since <= last), model, 5)
    put((cover == EUCALYPT) & (since >= 3) & (since <= 5), 233, 6)
    pine = cover == MARITIME
    put(pine & (since >= 6), 233, 7)
    put(pine & (since >= 10) & (since <= 20) & (interval > 12), 4, 7)
    fuel[(shrubs == 2) & (fuel == 233)] = 236
    fuel[(shrubs == 2) & (fuel == 234)] = 237
    return fuel, step


def make_map(cell, year):
    layers = [read(n, cell) for n in ('cover', 'trees', 'irrigated', 'shrubs')]
    since, interval = fire_history(read('fires', cell), year)
    fuel, step = fumod(*layers, since, interval, STRICT)
    save(f'strict{year}', fuel, cell, gdal.GDT_Byte)
    save(f'step{year}', step, cell, gdal.GDT_Byte)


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
