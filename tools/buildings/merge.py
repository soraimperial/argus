"""Joins the building outlines of OpenStreetMap, Microsoft and the LiDAR building map of Portugal into one layer.

Reads the folder filled by fetch.py and writes there:
    NAME.gpkg        layer "buildings" (the result) and layer "removed" (Microsoft outlines left out)
    NAME.geojson.gz  the result alone, to measure the size

Rules, in this order:
 1. Two Microsoft outlines that share at least half of the smaller one are one building: the larger stays.
 2. A Microsoft outline with at least SAME of its area under OpenStreetMap buildings is the same building: OpenStreetMap stays.
    What lies outside OpenStreetMap is not lost: see rule 5.
 3. Every other Microsoft outline is added. When it still overlaps OpenStreetMap a little, "check" is 1.
 4. LiDAR joins neighbours, so it never replaces an outline: "lidar" is the share of the outline that it covers. Nothing is removed
    because LiDAR does not show it. A LiDAR shape with less than SLIGHT of its area under the outlines is added.
 5. One outline can cover several roofs of which only some are known. The parts of LiDAR shapes, then of the outlines left out by rules 1
    and 2, that lie under nothing else are added with "part" 1, when they are wider than 2 x THIN and larger than SMALL. Parts from
    Microsoft also get "check" 1. A missing building is worse than a false one.
 6. A shape that only one source shows, and that lies at least half on a cemetery, a green area, water, a car park or a road of
    OpenStreetMap, is kept and gets that word in "doubt".
Rule 4 needs the file LIDAR_FILE in the folder (mainland Portugal); without it, it is skipped.
SAME is a choice of this tool, not a published value; the counts for other values are printed beside it.

Run with the Python that has GDAL and shapely (conda environment gis_env):
    python tools/buildings/merge.py FOLDER NAME WEST SOUTH EAST NORTH
    python tools/buildings/merge.py sources/buildings loriga -7.73 40.28 -7.64 40.36
"""
import gzip
import json
import os
import random
import re
import sys

import numpy as np
import shapely
from osgeo import gdal, ogr, osr
from shapely.geometry import Polygon, box as make_box

import fetch

SAME = 0.3
OTHERS = (0.1, 0.2, 0.3, 0.5)
SLIGHT = 0.05  # share of the outline above which an overlap is marked for checking
THIN = 2.0  # metres; narrower strips along a roof are only small differences between sources
SMALL = 20.0  # square metres
PLACES = {  # OpenStreetMap areas where a shape is probably not a building
    'cemetery': {'landuse': ('cemetery',), 'amenity': ('grave_yard',)},
    'water': {'leisure': ('swimming_pool', 'swimming_area', 'water_park'), 'natural': ('water',)},
    'parking': {'amenity': ('parking',)},
    'green': {'leisure': ('park', 'garden', 'pitch', 'playground', 'golf_course'), 'landuse': ('grass', 'village_green', 'recreation_ground')},
}
ROADS = {'motorway': 5, 'trunk': 5, 'primary': 4, 'secondary': 4, 'tertiary': 3, 'unclassified': 3, 'residential': 3, 'service': 2}  # assumed half width, m
SAMPLE = 50  # random added outlines to compare with the photograph
LIDAR_FILE = 'MConst_LiDAR2024_PTcont.gpkg'  # Direção-Geral do Território, see README.md
LIDAR_LAYER = 'MConst_LiDAR_PT'
PLANE = 3763  # PT-TM06 / ETRS89, metres, mainland Portugal
DECIMALS = 6
gdal.UseExceptions()
ogr.UseExceptions()
osr.UseExceptions()


def reference(code):
    srs = osr.SpatialReference()
    srs.ImportFromEPSG(code)
    srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    return srs


def reproject(geoms, source, target):
    change = osr.CoordinateTransformation(reference(source), reference(target))
    return shapely.transform(np.array(geoms, dtype=object), lambda xy: np.array(change.TransformPoints(xy.tolist()))[:, :2])


def exact(work, *shapes):
    """shapely.union_all, difference or intersection of shapes in metres. Edges that almost touch can defeat the exact calculation:
    it is then done again with the corners rounded to 1 cm."""
    try:
        return work(*shapes)
    except shapely.errors.GEOSException:
        return work(*shapes, grid_size=0.01)


def whole(geom):
    """The same area as a valid shape. Widening many shapes at once sometimes gives a broken result, with one part drawn inside another."""
    return geom if shapely.is_valid(geom) else shapely.union_all(shapely.make_valid(shapely.get_parts(geom)))


def clean(geom):
    """A valid polygon or multipolygon, or None."""
    if not shapely.is_valid(geom):
        geom = shapely.make_valid(geom)
    parts = [g for g in shapely.get_parts(geom) if g.geom_type == 'Polygon' and g.area > 0]
    if geom.geom_type == 'GeometryCollection':
        parts = [p for g in shapely.get_parts(geom) for p in shapely.get_parts(g) if p.geom_type == 'Polygon' and p.area > 0]
    if not parts:
        return None
    return parts[0] if len(parts) == 1 else shapely.union_all(parts)


def read_microsoft(paths, area):
    found, bad, total = [], 0, 0
    region = make_box(*area)
    for path in paths:
        with gzip.open(path, 'rt', encoding='utf8') as fh:
            for text in fh:
                if not text.strip():
                    continue
                total += 1
                try:
                    f = json.loads(text)
                    rings = f['geometry']['coordinates']
                    lon, lat = rings[0][0][:2]
                    if not (area[0] - 0.01 < lon < area[2] + 0.01 and area[1] - 0.01 < lat < area[3] + 0.01):
                        continue
                    geom = clean(Polygon(rings[0], rings[1:]))
                except (ValueError, KeyError, TypeError, IndexError, shapely.errors.ShapelyError):
                    geom = None
                if geom is None:
                    bad += 1
                elif region.intersects(geom):
                    height = (f.get('properties') or {}).get('height')
                    good = isinstance(height, (int, float)) and height > 0
                    found.append({'geom': geom, 'src': 'microsoft', 'kind': None, 'height': height if good else None})
    return found, bad, total


def number(text):
    try:
        value = float(str(text).removesuffix('m').strip())
    except ValueError:
        return None
    return value if 0 < value < 900 else None


def read_osm(path, area):
    """Buildings of an OpenStreetMap file (GDAL joins the pieces of buildings with courtyards)."""
    ds = gdal.OpenEx(path, gdal.OF_VECTOR, allowed_drivers=['OSM', 'GPKG'])
    rows = ds.ExecuteSQL("SELECT building, amenity, other_tags FROM multipolygons WHERE building IS NOT NULL AND building <> 'no'",
                         ogr.CreateGeometryFromWkb(shapely.to_wkb(make_box(*area))), 'OGRSQL')
    found, bad = [], 0
    for f in rows:
        shape = f.GetGeometryRef()
        geom = clean(shapely.from_wkb(bytes(shape.ExportToWkb()))) if shape else None
        if geom is None:
            bad += 1
            continue
        tags = f.GetField('other_tags') or ''
        height, floors = (re.search(rf'"{key}"=>"([^"]*)"', tags) for key in ('height', 'building:levels'))
        floors = number(floors[1]) if floors else None
        found.append({'geom': geom, 'src': 'osm',
                      'kind': 'parking' if f.GetField('amenity') == 'parking' else f.GetField('building'), 'height': number(height[1]) if height else None,
                      'floors': round(floors) if floors and 0.5 < floors < 100 else None})
    ds.ReleaseResultSet(rows)
    return found, bad


def read_places(path, area):
    """Areas of PLACES and roads of ROADS, in metres: {word: shapes}."""
    ds = gdal.OpenEx(path, gdal.OF_VECTOR, allowed_drivers=['OSM', 'GPKG'])
    region = ogr.CreateGeometryFromWkb(shapely.to_wkb(make_box(*area)))
    found = {word: [] for word in [*PLACES, 'road']}
    keys = sorted({k for tags in PLACES.values() for k in tags})
    rows = ds.ExecuteSQL(f"SELECT {', '.join(keys)} FROM multipolygons WHERE building IS NULL AND ({' OR '.join(f'{k} IS NOT NULL' for k in keys)})", region, 'OGRSQL')
    for f in rows:
        word = next((w for w, tags in PLACES.items() if any(f.GetField(k) in v for k, v in tags.items())), None)
        shape = f.GetGeometryRef()
        geom = clean(shapely.from_wkb(bytes(shape.ExportToWkb()))) if word and shape else None
        if geom is not None:
            found[word].append(shapely.make_valid(reproject([geom], 4326, PLANE)[0]))
    ds.ReleaseResultSet(rows)
    names = ', '.join(f"'{r}'" for r in ROADS)
    rows = ds.ExecuteSQL(f'SELECT highway, other_tags FROM lines WHERE highway IN ({names})', region, 'OGRSQL')
    for f in rows:
        shape = f.GetGeometryRef()
        if shape and '"tunnel"=>"yes"' not in (f.GetField('other_tags') or ''):
            line = reproject([shapely.from_wkb(bytes(shape.ExportToWkb()))], 4326, PLANE)[0]
            found['road'].append(line.buffer(ROADS[f.GetField('highway')], cap_style='flat'))
    ds.ReleaseResultSet(rows)
    return found


def mark_doubt(result, places):
    """Rule 6."""
    alone = [b for b in result if b['src'] == 'lidar' or (b['src'] == 'microsoft' and (b.get('lidar') or 0) < 0.5)]
    for word, shapes in places.items():
        if shapes and alone:
            for b, share in zip(alone, covered([b['plane'] for b in alone], shapes)):
                if share >= 0.5 and not b.get('doubt'):
                    b['doubt'] = word


def read_lidar(path, area):
    """Shapes of the LiDAR building map that touch the box."""
    ds = gdal.OpenEx(path, gdal.OF_VECTOR, allowed_drivers=['GPKG'])
    layer = ds.GetLayerByName(LIDAR_LAYER)
    if layer is None or layer.GetSpatialRef() is None or layer.GetSpatialRef().GetAuthorityCode(None) != str(PLANE):
        raise SystemExit(f'{path} does not have the layer {LIDAR_LAYER} in EPSG:{PLANE}')
    layer.SetSpatialFilterRect(*reproject([make_box(*area)], 4326, PLANE)[0].bounds)
    planes, bad = [], 0
    for f in layer:
        shape = f.GetGeometryRef()
        plane = clean(shapely.from_wkb(bytes(shape.ExportToWkb()))) if shape else None
        if plane is None:
            bad += 1
        else:
            planes.append(plane)
    geoms = reproject(planes, PLANE, 4326) if planes else []
    return [{'geom': shapely.make_valid(g), 'plane': p, 'src': 'lidar', 'kind': None, 'height': None} for g, p in zip(geoms, planes)], bad


def drop_repeats(shapes):
    """Rule 1. Positions of the outlines to keep; shapes are in metres."""
    order = sorted(range(len(shapes)), key=lambda i: -shapes[i].area)
    rank = {i: r for r, i in enumerate(order)}
    tree, gone = shapely.STRtree(shapes), set()
    for i in order:
        if i in gone:
            continue
        for j in tree.query(shapes[i], predicate='intersects'):
            if rank[j] > rank[i] and j not in gone and exact(shapely.intersection, shapes[i], shapes[j]).area >= 0.5 * shapes[j].area:
                gone.add(int(j))
    return [i for i in range(len(shapes)) if i not in gone]


def covered(shapes, others):
    """Share of each shape that lies under the others, 0 to 1."""
    tree = shapely.STRtree(others)
    out = []
    for g in shapes:
        near = tree.query(g, predicate='intersects')
        out.append(exact(shapely.intersection, g, exact(shapely.union_all, [others[k] for k in near])).area / g.area if len(near) else 0.0)
    return out


def join(osm, microsoft, same=SAME):
    """Rules 1 to 3. Each building gets "plane" (its shape in metres). Returns the result, the outlines left out, the shares."""
    for group in (osm, microsoft):
        for b, plane in zip(group, reproject([b['geom'] for b in group], 4326, PLANE) if group else []):
            b['plane'] = shapely.make_valid(plane)
    keep = set(drop_repeats([b['plane'] for b in microsoft])) if microsoft else set()
    out = [{**b, 'why': 'repeated in Microsoft'} for i, b in enumerate(microsoft) if i not in keep]
    left = [b for i, b in enumerate(microsoft) if i in keep]
    shares = covered([b['plane'] for b in left], [b['plane'] for b in osm]) if osm else [0.0] * len(left)
    result = [{**b, 'check': 0} for b in osm]
    for b, share in zip(left, shares):
        if share >= same:
            out.append({**b, 'why': 'same as OpenStreetMap'})
        else:
            result.append({**b, 'check': int(share >= SLIGHT)})
    return result, out, shares


def add_lidar(result, lidar):
    """Rule 4. Returns the outlines with "lidar", then the LiDAR shapes added; and the share of each LiDAR shape under the outlines."""
    ours, theirs = [b['plane'] for b in result], [b['plane'] for b in lidar]
    seen = covered(ours, theirs) if lidar else [0.0] * len(ours)
    shares = covered(theirs, ours) if result else [0.0] * len(theirs)
    marked = [{**b, 'lidar': round(s, 2)} for b, s in zip(result, seen)]
    return marked + [{**b, 'lidar': 1.0, 'check': 0} for b, s in zip(lidar, shares) if s < SLIGHT], shares


def leftovers(shapes, others):
    """Rule 5. The parts of the shapes that no other building covers."""
    known, planes = [b['plane'] for b in others], []
    tree = shapely.STRtree(known)
    for b in shapes:
        near = tree.query(b['plane'], predicate='dwithin', distance=1)
        rest = exact(shapely.difference, b['plane'], whole(exact(shapely.union_all, [known[k] for k in near]).buffer(0.5))) if len(near) else b['plane']
        wide = exact(shapely.intersection, whole(whole(rest.buffer(-THIN, join_style='mitre')).buffer(THIN, join_style='mitre')), rest)
        planes += [(b['src'], p) for p in shapely.get_parts(shapely.make_valid(wide)) if p.geom_type == 'Polygon' and p.area >= SMALL]
    if not planes:
        return []
    return [{'geom': shapely.make_valid(g), 'plane': p, 'src': src, 'kind': None, 'height': None, 'part': 1, 'check': int(src == 'microsoft')}
            for g, (src, p) in zip(reproject([p for _, p in planes], PLANE, 4326), planes)]


def add_parts(result, lidar, out):
    """Rule 5 for the LiDAR shapes first, because their edges are surveyed, then for the Microsoft outlines left out."""
    result = result + [{**b, 'lidar': 1.0} for b in leftovers(lidar, result)]
    extra = leftovers(out, result)
    if lidar and extra:
        extra = [{**b, 'lidar': round(s, 2)} for b, s in zip(extra, covered([b['plane'] for b in extra], [b['plane'] for b in lidar]))]
    return [{'part': 0, **b} for b in result + extra]


def inside(buildings, area):
    region = make_box(*area)
    return [b for b in buildings if region.contains(b['geom'].centroid)]


def write_layer(ds, name, buildings, fields):
    layer = ds.CreateLayer(name, reference(4326), ogr.wkbMultiPolygon)
    for field, kind in fields:
        layer.CreateField(ogr.FieldDefn(field, kind))
    layer.StartTransaction()
    for b in buildings:
        f = ogr.Feature(layer.GetLayerDefn())
        for field, _ in fields:
            value = round(b['plane'].area, 1) if field == 'area_m2' else b.get(field)
            if value is not None:
                f.SetField(field, value)
        f.SetGeometry(ogr.ForceToMultiPolygon(ogr.CreateGeometryFromWkb(shapely.to_wkb(clean(b['geom']) or b['geom']))))
        layer.CreateFeature(f)
    layer.CommitTransaction()


def new_file(path):
    """An empty GeoPackage in place of the old one. A file that is open in QGIS cannot be replaced."""
    driver = ogr.GetDriverByName('GPKG')
    if os.path.exists(path):
        try:
            os.rename(path, path)  # fails on Windows while another program has the file open
            driver.DeleteDataSource(path)
        except (RuntimeError, OSError):
            pass
        if os.path.exists(path) or os.path.exists(path + '-wal'):
            raise SystemExit(f'{path} is in use: close it in QGIS and run again')
    return driver.CreateDataSource(path)


def protect(path):
    """Refuses to replace a file in which somebody wrote verdicts."""
    if not os.path.exists(path):
        return
    ds = gdal.OpenEx(path, gdal.OF_VECTOR)
    layer = ds.GetLayerByName('buildings')
    if layer is not None and layer.GetLayerDefn().GetFieldIndex('verdict') >= 0:
        layer.SetAttributeFilter("verdict IS NOT NULL AND verdict <> ''")
        if layer.GetFeatureCount():
            raise SystemExit(f'{path} has verdicts written by a person: choose another name')


def write_all(folder, name, result, out):
    path = os.path.join(folder, f'{name}.gpkg')
    ds = new_file(path)
    text, real, whole = ogr.OFTString, ogr.OFTReal, ogr.OFTInteger
    shared = [('src', text), ('kind', text), ('height', real), ('area_m2', real)]
    write_layer(ds, 'buildings', result, [*shared, ('lidar', real), ('part', whole), ('doubt', text), ('check', whole), ('sample', whole), ('verdict', text)])
    write_layer(ds, 'removed', out, [*shared, ('why', text)])
    del ds
    features = [{'type': 'Feature', 'properties': {'src': b['src'], **({'height': b['height']} if b['height'] else {})},
                 'geometry': json.loads(shapely.to_geojson(shapely.set_precision(b['geom'], 10 ** -DECIMALS)))} for b in result]
    packed = gzip.compress(json.dumps({'type': 'FeatureCollection', 'features': features}, separators=(',', ':')).encode(), 9, mtime=0)
    with open(os.path.join(folder, f'{name}.geojson.gz'), 'wb') as fh:
        fh.write(packed)
    return path, len(packed)


def main(argv):
    if len(argv) != 7:
        raise SystemExit(__doc__)
    folder, name, area = argv[1], argv[2], fetch.read_box(argv[3:7])
    if not re.fullmatch(r'[a-z0-9-]+', name):
        raise SystemExit('the name may have small letters, digits and hyphens only')
    protect(os.path.join(folder, f'{name}.gpkg'))
    files, osm_file = [fetch.microsoft_path(folder, k) for k in fetch.quadkeys(area)], os.path.join(folder, fetch.OSM_FILE)
    for f in files:
        if not os.path.exists(f):
            print(f'no Microsoft file for part of the box: {f}')
    missing = [f for f in files if not os.path.exists(f)]
    files = [f for f in files if os.path.exists(f)]
    if not files or not os.path.exists(osm_file):
        raise SystemExit(f'{folder} does not have the files for this box: run fetch.py first')
    microsoft, bad_ms, total = read_microsoft(files, area)
    print(f'reading {osm_file}, this can take a few minutes', flush=True)
    osm, bad_osm = read_osm(osm_file, area)
    result, out, shares = join(osm, microsoft)
    lidar_file, lidar, bad_lidar = os.path.join(folder, LIDAR_FILE), [], 0
    if os.path.exists(lidar_file):
        lidar, bad_lidar = read_lidar(lidar_file, area)
        result, _ = add_lidar(result, lidar)
    else:
        print(f'no {LIDAR_FILE} in the folder: the LiDAR step is skipped')
    result = add_parts(result, lidar, out)
    result, out = inside(result, area), inside(out, area)
    mark_doubt(result, read_places(osm_file, area))
    if not result:
        raise SystemExit('no building in this box')
    pieces = [b for b in result if b['part']]
    added = [b for b in result if b['src'] == 'microsoft' and not b['part']]
    alone = [b for b in result if b['src'] == 'lidar' and not b['part']]
    for group in (added, alone):
        for b in random.Random(1).sample(group, min(SAMPLE, len(group))):
            b['sample'] = 1
    path, size = write_all(folder, name, result, out)
    print(f'OpenStreetMap                  {sum(b["src"] == "osm" for b in result):7d}   (car parks: {sum(b["kind"] == "parking" for b in result)})')
    print(f'Microsoft, added               {len(added):7d}   (with a height: {sum(b["height"] is not None for b in added)}; to check: {sum(b["check"] for b in added)})')
    if lidar:
        unseen = [b for b in result if b['src'] != 'lidar' and not b['part'] and b['lidar'] < SLIGHT]
        print(f'LiDAR alone, added             {len(alone):7d}   (over 40 m2: {sum(b["plane"].area > 40 for b in alone)})')
        print(f'Outlines not seen by LiDAR     {len(unseen):7d}   (OpenStreetMap: {sum(b["src"] == "osm" for b in unseen)})')
    print(f'Parts that no other source has {len(pieces):7d}   (LiDAR: {sum(b["src"] == "lidar" for b in pieces)}; Microsoft: {sum(b["src"] == "microsoft" for b in pieces)}, '
          f'of which not seen by LiDAR: {sum(b["src"] == "microsoft" and b.get("lidar", 1) < SLIGHT for b in pieces)})')
    words = [b['doubt'] for b in result if b.get('doubt')]
    print(f'Kept but doubtful              {len(words):7d}   ({", ".join(f"{w}: {words.count(w)}" for w in sorted(set(words)))})')
    print(f'Shapes in the result           {len(result):7d}   (a part can belong to a building already counted)')
    print(f'Microsoft, same as OSM         {sum(b["why"].startswith("same") for b in out):7d}')
    print(f'Microsoft, repeated            {sum(b["why"].startswith("rep") for b in out):7d}')
    print(f'Outlines that could not be read: Microsoft {bad_ms}, OpenStreetMap {bad_osm}, LiDAR {bad_lidar}')
    print('Same building when this share is covered -> Microsoft outlines removed (box and its edge):')
    print('   ' + '   '.join(f'{int(t * 100)} %: {sum(s >= t for s in shares)}' for t in OTHERS))
    print(f'Size, packed: {size / 1024:.0f} KB, {size / len(result):.0f} bytes a building; outlines in the whole Microsoft file: {total}')
    if missing:
        print('INCOMPLETE: part of the box has no Microsoft file, so these counts are not valid. Run fetch.py for this box and repeat')
    print(f'Open in QGIS: {os.path.abspath(path)}')


if __name__ == '__main__':
    main(sys.argv)
