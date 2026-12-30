"""Light copies of the 2 m height maps of the Direcao-Geral do Territorio, so that the originals can be deleted.

For each region, a folder with the original squares of 1 km (MDS-2m = surface, MDT-2m = ground) becomes two files:
    heights-<region>.tif    height above the ground (surface minus ground), 2 m, in centimetres. Rounded UP to 5 cm as far as
                            2.5 m and to 25 cm above, so that limits such as "over 0.25 m" or "over 2 m" give the same
                            answer as the originals. 65535 = no data. Ground below zero is written as 0.
    structure-<region>.tif  a summary in cells of 25 m, 255 = no data. Bands: 1 trees over 2 m, % of the cell; 2 trees over
                            5 m, %; 3 height of the vegetation (95th percentile), in quarters of a metre; 4 ground free of
                            trees, %; 5, 6 and 7 part of that free ground with shrubs over 0.25, 0.5 and 1 m, %.
What is lost: the elevation of the ground itself. Squares cut at the coast and the border are put in their square of 1 km;
some of them are off the 2 m grid and move by 1 m at most.

Run from the repository folder with the Python that has GDAL and numpy (conda environment gis_env):
    python tools/fuel-map/heights.py areas            one download area for each region (NUTS III)
    python tools/fuel-map/heights.py shrink algarve   makes both files and compares them with every original
    python tools/fuel-map/heights.py clean algarve    says what can be deleted; add the word delete to do it
"""
import glob
import json
import os
import re
import sys
import unicodedata
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from osgeo import gdal, ogr

gdal.UseExceptions()

ORIGINALS = 'sources/lidar/country'  # one folder for each region, filled by the download
LIGHT = 'sources/lidar/light'
CAOP = 'sources/Continente_CAOP2025_municipios.gpkg'
KINDS = ('MDS-2m', 'MDT-2m')
SIDE = 500  # pixels of 2 m in a square of 1 km
CELLS = 40  # cells of 25 m in a square of 1 km
BLOCK = 512
NO_HEIGHT, NO_CELL = 65535, 255
TREE = 200  # cm
WORKERS = 8


def slug(name):
    plain = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', plain).strip('-')


def to_light(surface, ground):
    """Height above the ground in centimetres, rounded up, from two arrays in metres with NaN where there is no data."""
    height = np.round(np.clip(surface.astype(float) - ground, 0, 600), 3)
    low = np.ceil(np.round(height / 0.05, 6)) * 5
    high = np.ceil(np.round(height / 0.25, 6)) * 25
    return np.where(np.isnan(height), NO_HEIGHT, np.where(height <= 2.5, low, high)).astype(np.uint16)


def free_of_trees(light):
    """Squares with data that are not a tree, nor beside one, nor beside a gap in the data."""
    blocked = np.pad((light > TREE) | (light == NO_HEIGHT), 1)
    h, w = light.shape
    return ~np.logical_or.reduce([blocked[1 + i:h + 1 + i, 1 + j:w + 1 + j] for i in (-1, 0, 1) for j in (-1, 0, 1)])


def summary(light):
    """The seven bands of a square of 1 km. A cell of 25 m is 12 or 13 pixels wide."""
    out = np.full((7, CELLS, CELLS), NO_CELL, np.uint8)
    free = free_of_trees(light)
    pairs = light.reshape(CELLS // 2, 25, CELLS // 2, 25), free.reshape(CELLS // 2, 25, CELLS // 2, 25)
    for i, rows in enumerate((slice(0, 12), slice(12, 25))):
        for j, columns in enumerate((slice(0, 12), slice(12, 25))):
            h, f = (p[:, rows, :, columns].transpose(0, 2, 1, 3).reshape(CELLS // 2, CELLS // 2, -1) for p in pairs)
            whole = (h != NO_HEIGHT).all(2)
            ground = f.sum(2)
            bands = [100 * (h > TREE).mean(2), 100 * (h > 500).mean(2), np.minimum(np.percentile(h, 95, axis=2) / 25, 254), 100 * f.mean(2)]
            bands += [np.where(ground > 0, 100 * (f & (h > limit)).sum(2) / np.maximum(ground, 1), NO_CELL) for limit in (25, 50, 100)]
            for band, values in enumerate(bands):
                out[band, i::2, j::2] = np.where(whole, np.round(values), NO_CELL)
    return out


def first_pixel(metres, size):
    """Nearest pixel of the square for the edge of a map. Halfway between two, the one where the map still fits."""
    exact = metres / 2
    first = int(exact + 0.5)
    if first + size == SIDE + 1 and exact <= first - 0.5:
        first -= 1
    if first + size > SIDE:
        raise RuntimeError('does not fit in a square of 1 km at 2 m')
    return first


def position(ds):
    """Corner of the square of 1 km that holds a map, and the first column and row of the map in it."""
    x, dx, _, y, _, dy = ds.GetGeoTransform()
    west, north = int(x // 1000) * 1000, int(-(-y // 1000)) * 1000
    if (dx, dy) != (2, -2):
        raise RuntimeError('does not have pixels of 2 m')
    return west, north, first_pixel(x - west, ds.RasterXSize), first_pixel(north - y, ds.RasterYSize)


def open_square(path):
    ds = gdal.Open(path)
    west, north, column, row = position(ds)
    band = ds.GetRasterBand(1)
    a = band.ReadAsArray().astype(float)
    a[(a == band.GetNoDataValue()) | (a < -900) | ~np.isfinite(a)] = np.nan
    whole = np.full((SIDE, SIDE), np.nan)
    whole[row:row + a.shape[0], column:column + a.shape[1]] = a
    return west, north, whole


def read_pair(paths):
    """(x, y, light array) of a pair of originals, or the reason why not."""
    try:
        (x, y, surface), (x2, y2, ground) = (open_square(p) for p in paths)
        if (x, y) != (x2, y2):
            raise RuntimeError('the two maps are not at the same place')
        return (x, y, to_light(surface, ground)), None
    except (RuntimeError, ValueError) as error:
        return None, f'{os.path.basename(paths[0])}: {error}'


def place(paths):
    """Corner of a pair without reading it, or None when it cannot be opened."""
    try:
        return position(gdal.Open(paths[1]))[:2]
    except RuntimeError:
        return None


def square_and_summary(paths):
    found, error = read_pair(paths)
    return (*found, summary(found[2])) if found else None, error


def originals(region):
    """Pairs by square number and date, and the squares that have only one of the two maps."""
    maps = []
    for kind in KINDS:
        files = glob.glob(f'{ORIGINALS}/{region}/**/{kind}/*.tif', recursive=True)
        maps.append({re.search(r'-(\d{6}-\d\d-\d{4})', os.path.basename(p)).group(1): p.replace('\\', '/') for p in files})
    both = sorted(maps[0].keys() & maps[1].keys())
    return {k: (maps[0][k], maps[1][k]) for k in both}, sorted(maps[0].keys() ^ maps[1].keys())


def new_file(path, corner, cell, width, height, bands, kind, empty):
    ds = gdal.GetDriverByName('GTiff').Create(path, width, height, bands, kind, [
        'COMPRESS=DEFLATE', 'ZLEVEL=9', 'TILED=YES', f'BLOCKXSIZE={BLOCK}', f'BLOCKYSIZE={BLOCK}', 'BIGTIFF=YES', 'SPARSE_OK=TRUE', 'NUM_THREADS=ALL_CPUS'])
    ds.SetGeoTransform((corner[0], cell, 0, corner[1], 0, -cell))
    srs = ogr.osr.SpatialReference()
    srs.ImportFromEPSG(3763)
    ds.SetProjection(srs.ExportToWkt())
    for band in range(1, bands + 1):
        ds.GetRasterBand(band).SetNoDataValue(empty)
    return ds


def write_files(region, pairs, heights_path, structure_path):
    """Row by row of squares, from the north, so that each block of the file is written once."""
    rows, bad = {}, []
    for key, paths in pairs.items():
        corner = place(paths)
        if corner:
            rows.setdefault(corner[1], []).append(key)
        else:
            bad.append(f'{key}: cannot be opened or does not fit in a square of 1 km')
    xs = [place(pairs[k])[0] for row in rows.values() for k in row]
    west, east, north, south = min(xs), max(xs) + 1000, max(rows), min(rows) - 1000
    wide, high = (east - west) // 1000, (north - south) // 1000
    heights = new_file(heights_path, (west, north), 2, wide * SIDE, high * SIDE, 1, gdal.GDT_UInt16, NO_HEIGHT)
    heights.GetRasterBand(1).SetScale(0.01)
    heights.GetRasterBand(1).SetUnitType('m')
    structure = np.full((7, high * CELLS, wide * CELLS), NO_CELL, np.uint8)
    waiting, written, done = np.empty((0, wide * SIDE), np.uint16), 0, []
    with ProcessPoolExecutor(WORKERS) as pool:
        for number in range(high):
            y = north - 1000 * number
            strip = np.full((SIDE, wide * SIDE), NO_HEIGHT, np.uint16)
            keys = rows.get(y, [])
            for key, (result, error) in zip(keys, pool.map(square_and_summary, [pairs[k] for k in keys], chunksize=4)):
                if error:
                    bad.append(error)
                    continue
                column = (result[0] - west) // 1000
                strip[:, column * SIDE:(column + 1) * SIDE] = result[2]
                structure[:, number * CELLS:(number + 1) * CELLS, column * CELLS:(column + 1) * CELLS] = result[3]
                done.append(key)
            waiting = np.concatenate([waiting, strip])
            ready = len(waiting) if number == high - 1 else len(waiting) // BLOCK * BLOCK
            if ready:
                heights.GetRasterBand(1).WriteArray(waiting[:ready], 0, written)
                waiting, written = waiting[ready:], written + ready
    heights = None
    summary_file = new_file(structure_path, (west, north), 25, wide * CELLS, high * CELLS, 7, gdal.GDT_Byte, NO_CELL)
    names = ('trees over 2 m, %', 'trees over 5 m, %', 'height, quarters of a metre', 'ground free of trees, %',
             'shrubs over 0.25 m, % of free ground', 'shrubs over 0.5 m, % of free ground', 'shrubs over 1 m, % of free ground')
    for band, name in enumerate(names, 1):
        summary_file.GetRasterBand(band).SetDescription(name)
        summary_file.GetRasterBand(band).WriteArray(structure[band - 1])
    summary_file.GetRasterBand(3).SetScale(0.25)
    summary_file = None
    return done, bad


def same_as_original(job):
    """Reads the original pair again and compares every pixel with the light file."""
    path, paths = job
    found, _ = read_pair(paths)
    if not found:
        return False
    x, y, light = found
    ds = gdal.Open(path)
    t = ds.GetGeoTransform()
    return np.array_equal(ds.ReadAsArray(int((x - t[0]) // 2), int((t[3] - y) // 2), SIDE, SIDE), light)


def stamp(path):
    s = os.stat(path)
    return [s.st_size, s.st_mtime_ns]


def shrink(region):
    pairs, single = originals(region)
    if not any(place(p) for p in pairs.values()):
        sys.exit(f'No pairs of maps in {ORIGINALS}/{region}')
    os.makedirs(LIGHT, exist_ok=True)
    path, small = f'{LIGHT}/heights-{region}.tif', f'{LIGHT}/structure-{region}.tif'
    listed = f'{LIGHT}/checked-{region}.json'
    if os.path.exists(listed):
        with open(listed, encoding='utf-8') as handle:
            gone = [p for p in json.load(handle) if not os.path.exists(p)]
        if gone:
            sys.exit(f'{len(gone)} originals of this region were already deleted: making the file again would lose them. Use a new folder name for new squares.')
        os.remove(listed)
    before = {p: stamp(p) for pair in pairs.values() for p in pair}
    done, bad = write_files(region, pairs, f'{path}.part', f'{small}.part')
    with ProcessPoolExecutor(WORKERS) as pool:
        same = dict(zip(done, pool.map(same_as_original, [(f'{path}.part', pairs[k]) for k in done], chunksize=16)))
    good = [k for k in done if same[k] and all(stamp(p) == before[p] for p in pairs[k])]
    ds = gdal.Open(f'{path}.part', gdal.GA_Update)
    gdal.SetConfigOption('COMPRESS_OVERVIEW', 'DEFLATE')
    ds.BuildOverviews('AVERAGE', [8, 32, 128])
    ds = None
    os.replace(f'{path}.part', path)
    os.replace(f'{small}.part', small)
    with open(listed, 'w', encoding='utf-8') as handle:
        json.dump({p: before[p] for k in good for p in pairs[k]}, handle)
    old = sum(before[p][0] for k in good for p in pairs[k])
    print(f'{len(good)} squares of 1 km copied and compared with the originals: all the same.')
    print(f'{old / 1e9:.2f} GB became {(os.path.getsize(path) + os.path.getsize(small)) / 1e9:.2f} GB.')
    for title, items in (('Only one of the two maps', single), ('Could not be read', bad), ('Copy differs from the original', [k for k in done if k not in good])):
        if items:
            print(f'{title}, NOT to delete, download again: {len(items)}: {", ".join(items[:20])}')
    lost = len(pairs) - len(good) - len(bad) - sum(k not in good for k in done)
    print(f'{len(pairs)} pairs found' + (f', {lost} NOT accounted for: tell the maintainer.' if lost else ', all accounted for.'))
    missing(region, pairs)


def missing(region, pairs):
    """Squares inside the region that did not arrive. Some at the coast and the border may not exist."""
    area = f'{ORIGINALS}/areas/{region}.gpkg'
    if not os.path.exists(area):
        return
    source = ogr.Open(area)
    layer = source.GetLayer(0)
    w, e, s, n = layer.GetExtent()
    w, n = int(w // 1000) * 1000, int(-(-n // 1000)) * 1000
    ds = gdal.GetDriverByName('MEM').Create('', int((e - w) // 1000) + 1, int((n - s) // 1000) + 1, 1, gdal.GDT_Byte)
    ds.SetGeoTransform((w, 1000, 0, n, 0, -1000))
    ds.SetProjection(layer.GetSpatialRef().ExportToWkt())
    gdal.RasterizeLayer(ds, [1], layer, burn_values=[1])
    inside = {(int(w + 1000 * c), int(n - 1000 * r)) for r, c in zip(*np.nonzero(ds.ReadAsArray()))}
    absent = inside - {place(p) for p in pairs.values()}
    print(f'Squares with their centre in the region: {len(inside)}. Not downloaded: {len(absent)}.')
    if absent:
        print('  first ones, west and north corner: ' + '; '.join(f'{x},{y}' for x, y in sorted(absent)[:10]))


def clean(region, really):
    """Deletes only originals listed by `shrink` that have not changed since, and only while the light file is there."""
    listed = f'{LIGHT}/checked-{region}.json'
    if not (os.path.exists(listed) and os.path.exists(f'{LIGHT}/heights-{region}.tif')):
        sys.exit(f'Nothing checked for {region}: run shrink first.')
    with open(listed, encoding='utf-8') as handle:
        checked = json.load(handle)
    root = os.path.abspath(f'{ORIGINALS}/{region}') + os.sep
    ready = [p for p, s in checked.items() if os.path.abspath(p).startswith(root) and os.path.exists(p) and stamp(p) == s]
    size = sum(os.path.getsize(p) for p in ready) / 1e9
    if not really:
        print(f'{len(ready)} original files can be deleted, {size:.2f} GB. To delete them for good: add the word delete.')
        return
    for p in ready:
        os.remove(p)
    print(f'{len(ready)} original files deleted, {size:.2f} GB free.')


def areas():
    """One file for each region, with one shape: the download tool reads only the first shape of a layer."""
    os.makedirs(f'{ORIGINALS}/areas', exist_ok=True)
    source = ogr.Open(CAOP)
    layer = source.GetLayer(0)
    shapes = {}
    for f in layer:
        shapes.setdefault(f.GetField('nuts3'), []).append(f.GetGeometryRef().Clone())
    for name, parts in sorted(shapes.items()):
        union = ogr.Geometry(ogr.wkbMultiPolygon)
        for part in parts:
            for i in range(part.GetGeometryCount()) if part.GetGeometryType() == ogr.wkbMultiPolygon else [None]:
                union.AddGeometry(part if i is None else part.GetGeometryRef(i))
        shape = ogr.ForceToMultiPolygon(union.UnionCascaded().Simplify(100).Buffer(150))
        path = f'{ORIGINALS}/areas/{slug(name)}.gpkg'
        if os.path.exists(path):
            os.remove(path)
        ds = ogr.GetDriverByName('GPKG').CreateDataSource(path)
        out = ds.CreateLayer(slug(name), layer.GetSpatialRef(), ogr.wkbMultiPolygon)
        f = ogr.Feature(out.GetLayerDefn())
        f.SetGeometry(shape)
        out.CreateFeature(f)
        f = out = ds = None
        km2 = shape.GetArea() / 1e6
        print(f'{slug(name):32} {km2:6.0f} km2, about {km2 * 2.03 / 1000:4.1f} GB')


if __name__ == '__main__':
    command, region = (sys.argv[1:3] + ['', ''])[:2]
    if command == 'areas':
        areas()
    elif command in ('shrink', 'clean') and re.fullmatch(r'[a-z0-9-]+', region):
        shrink(region) if command == 'shrink' else clean(region, sys.argv[3:] == ['delete'])
    else:
        sys.exit(__doc__)
