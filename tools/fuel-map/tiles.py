"""Cuts the national fuel map (Argus, 25 m, build.py) into small pictures that the page can read piece by piece.

Written to the output folder:
    index.json              where the squares are and what each number means; described in full by `index` below
    <date>-<mark>/R-C.png   squares of 512 x 512 cells, row R from the north and column C from the west, one grey number for
                            each cell: its position in the list "values" of the index. 0 = outside the map.
Squares with nothing in them are not written. The mark comes from the contents: a new map goes to a new folder, so a page can
never read an old square with a new index.

One number stands for the land cover class, the fuel model and the step of build.py that chose it. There is room for 255. When
there are more, the rarest take the step of the most common cells with the same class and fuel, bare or not alike: the fuel and the trees never change.

Run from the repository folder with the Python that has GDAL and numpy (conda environment gis_env):
    python tools/fuel-map/tiles.py 2027-01-01 sources/fuel-map/tiles
"""
import datetime
import glob
import hashlib
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from osgeo import gdal

import build

gdal.UseExceptions()

CELL = 25
SIDE = 512
MOST = 255  # numbers besides 0
STEPS = 256


def joined(cover, fuel, step):
    """Class, fuel and step in one large number; 0 where the map has no fuel."""
    whole = (cover.astype(np.int64) * 256 + fuel) * STEPS + step
    return np.where((cover > 0) & (fuel > 0), whole, 0)


def count_kinds(layers, rows=2048):
    """Every kind of cell in the map and how many there are, in strips."""
    total = {}
    for top in range(0, layers[0].RasterYSize, rows):
        kinds, counts = np.unique(strip(layers, top, rows), return_counts=True)
        for kind, number in zip(kinds.tolist(), counts.tolist()):
            total[kind] = total.get(kind, 0) + number
    total.pop(0, None)
    return total


def strip(layers, top, rows):
    height = min(rows, layers[0].RasterYSize - top)
    return joined(*(ds.ReadAsArray(0, top, ds.RasterXSize, height) for ds in layers))


def bare(kind):
    return build.is_bare(kind // STEPS // 256, kind % STEPS)


def number_kinds(total, most=MOST):
    """The kinds kept, in order (the first is number 1), and the number of every kind."""
    kept = dict(total)
    moved = {}
    for kind in sorted(total, key=lambda k: (total[k], k)):
        if len(kept) <= most:
            break
        same = [k for k in kept if k != kind and k // STEPS == kind // STEPS and bare(k) == bare(kind)]
        if same:
            moved[kind] = max(same, key=lambda k: (total[k], k))
            del kept[kind]
    if len(kept) > most:
        raise RuntimeError(f'{len(kept)} pairs of class and fuel: more than one byte can hold')
    order = sorted(kept)
    numbers = {kind: i for i, kind in enumerate(order, 1)}

    def final(kind):
        while kind in moved:
            kind = moved[kind]
        return numbers[kind]
    return order, {kind: final(kind) for kind in total}


def value(kind):
    """What a number means: the class as in the crosswalk file, the model number (null = does not burn), the step, and bare
    where the class is forest but the trees burnt and are not back."""
    cover, fuel, step = kind // STEPS // 256, kind // STEPS % 256, kind % STEPS
    meaning = {'cover': '.'.join(str(cover)), 'fuel': None if fuel == build.NO_FUEL else fuel, 'step': step}
    return {**meaning, 'bare': True} if build.is_bare(cover, step) else meaning


def png(array):
    """Bytes of a grey PNG of 8 bits."""
    name = f'/vsimem/{id(array)}.png'
    ds = gdal.GetDriverByName('MEM').Create('', array.shape[1], array.shape[0], 1, gdal.GDT_Byte)
    ds.WriteArray(array)
    gdal.GetDriverByName('PNG').CreateCopy(name, ds, options=['ZLEVEL=9'])
    size = gdal.VSIStatL(name).size
    handle = gdal.VSIFOpenL(name, 'rb')
    data = bytes(gdal.VSIFReadL(1, size, handle))
    gdal.VSIFCloseL(handle)
    gdal.Unlink(name)
    return data


def squares(layers, numbers):
    """(row, column, PNG) of every square that has something in it. Squares at the edge are filled with 0."""
    kinds = np.array(sorted(numbers))
    table = np.array([0] + [numbers[k] for k in kinds.tolist()], np.uint8)
    width = -(-layers[0].RasterXSize // SIDE)
    with ThreadPoolExecutor(6) as pool:
        for row, top in enumerate(range(0, layers[0].RasterYSize, SIDE)):
            whole = strip(layers, top, SIDE)
            small = table[np.where(whole > 0, np.searchsorted(kinds, whole) + 1, 0)]
            full = np.zeros((SIDE, width * SIDE), np.uint8)
            full[:small.shape[0], :small.shape[1]] = small
            parts = [(c, full[:, c * SIDE:(c + 1) * SIDE].copy()) for c in range(width)]
            parts = [(c, a) for c, a in parts if a.any()]
            for (column, _), data in zip(parts, pool.map(png, [a for _, a in parts])):
                yield row, column, data


def last_fire_year():
    return max(int(y) for p in glob.glob(build.FIRES) for y in re.findall(r'\d{4}', os.path.basename(p)))


def index(date, folder, layers, order, names, fire_year):
    west, _, _, north, _, _ = layers[0].GetGeoTransform()
    return {
        'format': 'argus-fuel-map', 'version': 1,
        'date': date,  # the land as it was on this day
        'lastFireYear': fire_year,  # burnt areas are known until the end of this year
        'crs': build.EPSG, 'west': west, 'north': north, 'cell': CELL,  # metres
        'width': layers[0].RasterXSize, 'height': layers[0].RasterYSize,  # cells
        'side': SIDE, 'folder': folder,
        'values': [None] + [value(k) for k in order],
        'files': names,
    }


def write(layers, date, out, fire_year):
    total = count_kinds(layers)
    order, numbers = number_kinds(total)
    made = list(squares(layers, numbers))
    meaning = json.dumps([value(k) for k in order])
    mark = hashlib.sha256(meaning.encode() + b''.join(f'{r}-{c}'.encode() + d for r, c, d in made)).hexdigest()[:8]
    folder = f'{date}-{mark}'
    os.makedirs(f'{out}/{folder}', exist_ok=True)
    for row, column, data in made:
        with open(f'{out}/{folder}/{row}-{column}.png', 'wb') as handle:
            handle.write(data)
    about = index(date, folder, layers, order, [f'{r}-{c}' for r, c, _ in made], fire_year)
    with open(f'{out}/index.json', 'w', encoding='utf-8', newline='\n') as handle:
        json.dump(about, handle, separators=(',', ':'))
        handle.write('\n')
    changed = sum(total[k] for k, n in numbers.items() if order[n - 1] != k)
    sizes = [len(d) for _, _, d in made]
    print(f'{len(made)} squares, {sum(sizes) / 1e6:.1f} MB, largest {max(sizes) / 1e3:.0f} kB, in {out}/{folder}')
    print(f'{len(order)} numbers for {len(total)} kinds of cell; {changed} cells took the step of their neighbours in the list')
    return about


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    day = datetime.date.fromisoformat(sys.argv[1]).isoformat()
    write([gdal.Open(f'{build.OUT}/{n}_{CELL}.tif') for n in ('cover', f'argus{day}', f'argus-step{day}')], day, sys.argv[2], last_fire_year())
