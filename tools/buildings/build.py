"""Builds the buildings of all mainland Portugal with the rules of merge.py and uses.py.

The country is cut into blocks of about 15 km (map squares of zoom 11). Each block is worked out with a margin around it, and keeps the
buildings whose centre is inside, so the edges give the same result as the middle. Finished blocks are kept: a stopped run goes on where it was.

Reads from FOLDER the files of fetch.py and the LiDAR building map, and from OUT-places.json, made by fetch_uses.py, the lists
that may be published (PUBLISHED). The other uses come from OpenStreetMap,
and from the land use map COS 2025 (land.py) where nothing else says it. Writes in FOLDER/OUT:
    blocks/*.gpkg            one file for each block
    tiles/13/x/y.pbf         map squares for the web page (vector tiles, layer "buildings")
    buildings-portugal.gpkg  everything
    summary.json             counts

    python tools/buildings/build.py FOLDER OUT [WEST SOUTH EAST NORTH]
"""
import functools
import glob
import json
import math
import os
import re
import shutil
import sys
import tempfile
import time
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, as_completed
from concurrent.futures.process import BrokenProcessPool

import shapely
from osgeo import gdal, ogr
from shapely.geometry import box as make_box

import fetch
import land
import merge
import uses

PORTUGAL = (-9.6, 36.9, -6.1, 42.2)
BLOCK_ZOOM = 11
TILE_ZOOM = 13
EXTENT = 8192  # steps across a map square: about 0.45 m
MARGIN = 0.004  # degrees, 300 to 450 m
WORKERS = 8
OSM_CACHE = 'osm-portugal.gpkg'
PUBLISHED = ('schools', 'hotels', 'local lodging')  # README.md, table of licences
LAYERS = {
    'multipolygons': 'SELECT building, amenity, landuse, leisure, natural, other_tags FROM multipolygons WHERE building IS NOT NULL'
                     ' OR amenity IS NOT NULL OR leisure IS NOT NULL OR natural IS NOT NULL OR landuse IS NOT NULL',
    'lines': 'SELECT highway, other_tags FROM lines WHERE highway IN (' + ', '.join(f"'{r}'" for r in merge.ROADS) + ')',
}


def bounds(x, y, zoom):
    """West, south, east, north of a map square."""
    n = 2 ** zoom
    lat = [math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * k / n)))) for k in (y + 1, y)]
    return x / n * 360 - 180, lat[0], (x + 1) / n * 360 - 180, lat[1]


def take_osm(folder):
    """The parts of the OpenStreetMap file that are needed, in files with a spatial index. Done once."""
    source, cache, places = (os.path.join(folder, f) for f in (fetch.OSM_FILE, OSM_CACHE, uses.OSM_PLACES))
    if not os.path.exists(cache):
        print('taking buildings, land and roads out of OpenStreetMap, once: some minutes', flush=True)
        part = cache + '.part.gpkg'
        if os.path.exists(part):
            os.remove(part)
        for n, (name, sql) in enumerate(LAYERS.items()):
            gdal.VectorTranslate(part, source, options=gdal.VectorTranslateOptions(
                format='GPKG', SQLStatement=sql, layerName=name, accessMode='update' if n else None, geometryType='GEOMETRY'))
        os.replace(part, cache)
    if not os.path.exists(places):
        uses.take_osm(source, places)


@functools.lru_cache(maxsize=1)
def official(path):
    """The places that may be published, and an index of their positions. Read once by each process."""
    places = [p for p in uses.read_official(path) if p['src'] in PUBLISHED]
    return places, shapely.STRtree([p['geom'] for p in places])


def places_file(folder, out):
    return os.path.join(folder, os.path.basename(out) + '-places.json')


def work_out(folder, area, listed):
    """All shapes that touch the area, with their uses. The same steps as merge.py and uses.py."""
    files = [f for f in (fetch.microsoft_path(folder, k) for k in fetch.quadkeys(area)) if os.path.exists(f)]
    cache = os.path.join(folder, OSM_CACHE)
    microsoft, bad, _ = merge.read_microsoft(files, area)
    osm, _ = merge.read_osm(cache, area)
    lidar, _ = merge.read_lidar(os.path.join(folder, merge.LIDAR_FILE), area)
    result, out, _ = merge.join(osm, microsoft)
    result, _ = merge.add_lidar(result, lidar)
    result = merge.add_parts(result, lidar, out)
    if result:
        merge.mark_doubt(result, merge.read_places(cache, area))
        known, tree = official(listed)
        here = [dict(known[k]) for k in sorted(tree.query(make_box(*area), predicate='intersects'))]
        places = uses.shape_places(uses.read_osm_places(os.path.join(folder, uses.OSM_PLACES), area) + here)
        uses.give_uses(result, uses.attach(places, result))
        land.give_land(result, land.read(os.path.join(folder, land.FILE), shapely.total_bounds([b['plane'] for b in result])))
    return result, bad


def write_tiles(result, x, y, target):
    """The map squares of one block. Shapes of the margin are drawn too, so that nothing is cut at the edge."""
    with tempfile.TemporaryDirectory() as tmp:
        source, made = os.path.join(tmp, 'b.gpkg'), os.path.join(tmp, 't')
        ds = ogr.GetDriverByName('GPKG').CreateDataSource(source)
        rows = [{**b, 'doubt': b.get('doubt'), 'part': b.get('part') or None} for b in result]
        merge.write_layer(ds, 'buildings', rows, [('src', ogr.OFTString), ('use', ogr.OFTString), ('name', ogr.OFTString), ('capacity', ogr.OFTInteger), ('height', ogr.OFTReal), ('floors', ogr.OFTInteger),
                                                  ('part', ogr.OFTInteger), ('doubt', ogr.OFTString)])
        del ds
        gdal.VectorTranslate(made, source, options=gdal.VectorTranslateOptions(format='MVT', dstSRS='EPSG:3857', datasetCreationOptions=[
            f'MINZOOM={TILE_ZOOM}', f'MAXZOOM={TILE_ZOOM}', f'EXTENT={EXTENT}', 'BUFFER=128', 'COMPRESS=NO', 'FORMAT=DIRECTORY', 'MAX_SIZE=20000000', 'MAX_FEATURES=1000000']))
        k, size = 2 ** (TILE_ZOOM - BLOCK_ZOOM), 0
        for tx in range(x * k, x * k + k):
            for ty in range(y * k, y * k + k):
                tile = os.path.join(made, str(TILE_ZOOM), str(tx), f'{ty}.pbf')
                if os.path.exists(tile):
                    os.makedirs(os.path.join(target, str(tx)), exist_ok=True)
                    shutil.copyfile(tile, os.path.join(target, str(tx), f'{ty}.pbf'))
                    size += os.path.getsize(tile)
    return size


def block(job):
    folder, out, x, y = job
    name = f'{x}-{y}'
    note, final = (os.path.join(out, 'blocks', name + end) for end in ('.json', '.gpkg'))
    if os.path.exists(note):
        return name, 0
    start, (w, s, e, n) = time.time(), bounds(x, y, BLOCK_ZOOM)
    result, bad = work_out(folder, (w - MARGIN, s - MARGIN, e + MARGIN, n + MARGIN), places_file(folder, out))
    own = []
    for b in result:
        c = b['geom'].centroid
        if w <= c.x < e and s < c.y <= n:
            own.append(b)
    counts = {'shapes': len(own), 'bad': bad}
    if own:
        counts['bytes'] = write_tiles(result, x, y, os.path.join(out, 'tiles', str(TILE_ZOOM)))
        ds = merge.new_file(final)
        merge.write_layer(ds, 'buildings', own, [
            ('use', ogr.OFTString), ('name', ogr.OFTString), ('capacity', ogr.OFTInteger), ('places', ogr.OFTInteger), ('use_src', ogr.OFTString), ('use_how', ogr.OFTString), ('land', ogr.OFTString), ('src', ogr.OFTString), ('kind', ogr.OFTString),
            ('height', ogr.OFTReal), ('floors', ogr.OFTInteger), ('area_m2', ogr.OFTReal), ('lidar', ogr.OFTReal), ('part', ogr.OFTInteger), ('doubt', ogr.OFTString), ('check', ogr.OFTInteger)])
        del ds
        counts['src'] = Counter(b['src'] + (' part' if b['part'] else '') for b in own)
        counts['doubt'] = Counter(b['doubt'] for b in own if b.get('doubt'))
        counts['use'] = Counter(b['use'] for b in own if b.get('use'))
        counts['land'] = Counter(b['land'] for b in own if b.get('land'))
        counts['use_src'] = Counter(b['use_src'] for b in own if b.get('use_src'))
        counts['no_microsoft'] = int(not all(os.path.exists(fetch.microsoft_path(folder, k)) for k in fetch.quadkeys((w + 1e-9, s + 1e-9, e - 1e-9, n - 1e-9))))
    with open(note, 'w', encoding='utf8') as fh:
        json.dump(counts, fh)
    return name, time.time() - start


def try_block(job):
    """A block that fails must not stop the others: name, seconds, and what went wrong."""
    try:
        return *block(job), None
    except Exception as err:
        return f'{job[2]}-{job[3]}', 0, f'{type(err).__name__}: {err}'


def blocks_of(area):
    x0, y0 = fetch.tile_of(area[0], area[3], BLOCK_ZOOM)
    x1, y1 = fetch.tile_of(area[2], area[1], BLOCK_ZOOM)
    return [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]


def with_buildings(folder, blocks):
    """Leaves out sea and Spain: blocks where the LiDAR map has nothing."""
    ds = gdal.OpenEx(os.path.join(folder, merge.LIDAR_FILE), gdal.OF_VECTOR, allowed_drivers=['GPKG'])
    layer, kept = ds.GetLayerByName(merge.LIDAR_LAYER), []
    for x, y in blocks:
        layer.SetSpatialFilterRect(*merge.reproject([make_box(*bounds(x, y, BLOCK_ZOOM))], 4326, merge.PLANE)[0].bounds)
        if layer.GetNextFeature() is not None:
            kept.append((x, y))
    return kept


def put_together(out):
    """One GeoPackage and one summary from the finished blocks."""
    total = {'shapes': 0, 'bytes': 0, 'bad': 0, 'no_microsoft': 0, 'src': Counter(), 'doubt': Counter(), 'use': Counter(), 'use_src': Counter(), 'land': Counter()}
    for note in sorted(glob.glob(os.path.join(out, 'blocks', '*.json'))):
        with open(note, encoding='utf8') as fh:
            for key, value in json.load(fh).items():
                if isinstance(value, dict):
                    total[key].update(value)
                else:
                    total[key] += value
    path = os.path.join(out, 'buildings-portugal.gpkg')
    if os.path.exists(path):
        merge.new_file(path)
        os.remove(path)
    for n, part in enumerate(sorted(glob.glob(os.path.join(out, 'blocks', '*.gpkg')))):
        gdal.VectorTranslate(path, part, options=gdal.VectorTranslateOptions(
            format='GPKG', layers=['buildings'], accessMode='append' if n else None, layerCreationOptions=None if n else ['SPATIAL_INDEX=YES']))
    with open(os.path.join(out, 'summary.json'), 'w', encoding='utf8') as fh:
        json.dump({'made': time.strftime('%Y-%m-%d'), **total}, fh, indent=1)
    return total


def main(argv):
    if len(argv) not in (3, 7) or not re.fullmatch(r'[a-z0-9-]+', argv[2]):
        raise SystemExit(__doc__)
    folder, out = argv[1], os.path.join(argv[1], argv[2])
    area = fetch.read_box(argv[3:7]) if len(argv) == 7 else PORTUGAL
    for need in (fetch.OSM_FILE, merge.LIDAR_FILE):
        if not os.path.exists(os.path.join(folder, need)):
            raise SystemExit(f'{need} is missing in {folder}: see README.md')
    if not os.path.exists(places_file(folder, out)):
        raise SystemExit(f'{places_file(folder, out)} is missing: run fetch_uses.py with the name {argv[2]} first')
    land.unpack(folder)
    take_osm(folder)
    blocks = with_buildings(folder, blocks_of(area))
    absent = sorted({k for x, y in blocks for k in fetch.quadkeys(tuple(v + d for v, d in zip(bounds(x, y, BLOCK_ZOOM), (1e-9, 1e-9, -1e-9, -1e-9))))
                     if not os.path.exists(fetch.microsoft_path(folder, k))})
    if absent:
        raise SystemExit(f'{len(absent)} Microsoft files are missing ({", ".join(absent[:5])} ...): run fetch.py for this area first')
    os.makedirs(os.path.join(out, 'blocks'), exist_ok=True)
    print(f'{len(blocks)} blocks', flush=True)
    start, failed = time.time(), []
    with ProcessPoolExecutor(min(WORKERS, os.cpu_count() or 1)) as pool:
        for n, done in enumerate(as_completed([pool.submit(try_block, (folder, out, x, y)) for x, y in blocks]), 1):
            try:
                name, took, wrong = done.result()
            except BrokenProcessPool:
                raise SystemExit('one of the processes was closed. Run the same command again: finished blocks are kept') from None
            if wrong:
                failed.append(name)
                print(f'block {name} failed: {wrong}', flush=True)
            if took and (n % 10 == 0 or n == len(blocks)):
                print(f'{n} of {len(blocks)}   {(time.time() - start) / 60:.1f} min', flush=True)
    if failed:
        raise SystemExit(f'{len(failed)} of {len(blocks)} blocks failed: {" ".join(sorted(failed))}. The others are kept; the country is put together when all are done')
    print('putting the blocks together', flush=True)
    total = put_together(out)
    print(f'Shapes {total["shapes"]}   map squares {total["bytes"] / 1e6:.1f} MB')
    for key in ('src', 'doubt', 'use', 'use_src', 'land'):
        print(f'{key}: ' + ', '.join(f'{k} {v}' for k, v in total[key].most_common()))
    print(f'Open in QGIS: {os.path.abspath(os.path.join(out, "buildings-portugal.gpkg"))}')


if __name__ == '__main__':
    main(sys.argv)
