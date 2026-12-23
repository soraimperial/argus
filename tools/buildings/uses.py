"""Gives a use, a name and a capacity to the buildings made by merge.py.

Reads NAME.gpkg (merge.py), PLACES-places.json (fetch_uses.py) and the OpenStreetMap file; writes NAME-uses.gpkg with
    buildings  the same shapes, with "use", "name", "capacity", "use_src", "use_how" and "places" (how many places are in it)
    places     every place as a point, with "how": the way it was attached, or why it was not

A place is attached by the first of these that fits ("how"):
    outline     its own outline is that building
    plot        its outline is a piece of land: every building with half of its area inside
    inside      its point is inside the building
    nearest     its point is at most NEAR metres from the building
    none        nothing fits: it stays a point
    unreliable  several places with different postcodes share the exact same point: the position is not theirs
A building with no source for its use stays empty: unknown is not the same as house.

The places of OpenStreetMap for the whole country are taken out once (some minutes) and kept in OSM_PLACES.

    python tools/buildings/uses.py FOLDER NAME PLACES
"""
import json
import os
import re
import sys
from collections import Counter, defaultdict

import shapely
from osgeo import gdal, ogr

import fetch
import merge

NEAR = 10.0  # metres
SMALLEST = 10.0  # square metres; a smaller outline is a symbol drawn around a point
OSM_PLACES = 'osm-places.gpkg'
KEYS = ('amenity', 'tourism', 'social_facility', 'healthcare', 'shop', 'power')
# In order of attention: the first use wins when a building has several.
USES = {
    'care home': {'amenity': ('nursing_home',), 'social_facility': ('nursing_home', 'assisted_living', 'group_home')},
    'hospital': {'amenity': ('hospital',), 'healthcare': ('hospital',), 'building': ('hospital',)},
    'kindergarten': {'amenity': ('kindergarten',), 'building': ('kindergarten',)},
    'school': {'amenity': ('school', 'college', 'university'), 'building': ('school', 'college', 'university')},
    'health centre': {'amenity': ('clinic', 'doctors'), 'healthcare': ('clinic', 'centre', 'doctor')},
    'camp site': {'tourism': ('camp_site', 'caravan_site')},
    'lodging': {'tourism': ('hotel', 'guest_house', 'hostel', 'motel', 'apartment', 'chalet', 'alpine_hut'), 'building': ('hotel',)},
    'fire station': {'amenity': ('fire_station',), 'building': ('fire_station',)},
    'police': {'amenity': ('police',)},
    'social facility': {'amenity': ('social_facility', 'social_centre')},
    'community': {'amenity': ('townhall', 'community_centre', 'library', 'theatre', 'cinema', 'arts_centre'), 'building': ('public', 'civic')},
    'worship': {'amenity': ('place_of_worship',), 'building': ('church', 'chapel', 'cathedral', 'mosque', 'synagogue')},
    'fuel': {'amenity': ('fuel',)},
    'power': {'power': ('substation', 'plant'), 'building': ('transformer_tower',)},
    'pharmacy': {'amenity': ('pharmacy',)},
    'food': {'amenity': ('restaurant', 'cafe', 'bar', 'pub', 'fast_food')},
    'shop': {'shop': None, 'building': ('retail', 'commercial', 'supermarket')},
    'industry': {'building': ('industrial', 'warehouse')},
    'farm': {'building': ('farm_auxiliary', 'barn', 'stable', 'cowshed', 'sty', 'greenhouse')},
    'dwelling': {'building': ('house', 'apartments', 'residential', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'farm')},
    'garage': {'building': ('garage', 'garages', 'carport')},
    'parking': {'amenity': ('parking',), 'building': ('parking',)},
    'ruin': {'building': ('ruins', 'collapsed')},
}
RANK = {use: i for i, use in enumerate(USES)}
HOW = ('outline', 'inside', 'nearest', 'plot')


def use_of(tags):
    return next((use for use, wanted in USES.items() if any(tags.get(k) and (v is None or tags[k] in v) for k, v in wanted.items())), None)


def other_tags(text):
    return dict(re.findall(r'"((?:[^"\\]|\\.)*)"=>"((?:[^"\\]|\\.)*)"', text or ''))


def take_osm(source, target):
    """Every place of the OpenStreetMap file with a use that is not only a kind of building."""
    print(f'reading the places of {source}, once: this takes some minutes', flush=True)
    osm = gdal.OpenEx(source, gdal.OF_VECTOR, allowed_drivers=['OSM'])
    if os.path.exists(target + '.part.gpkg'):
        os.remove(target + '.part.gpkg')
    ds = ogr.GetDriverByName('GPKG').CreateDataSource(target + '.part.gpkg')
    layer = ds.CreateLayer('places', merge.reference(4326), ogr.wkbUnknown)
    for field in ('use', 'name'):
        layer.CreateField(ogr.FieldDefn(field, ogr.OFTString))
    layer.StartTransaction()
    for table, own in (('points', ()), ('multipolygons', ('amenity', 'tourism', 'shop'))):
        tests = [f'{k} IS NOT NULL' for k in own] + [f"other_tags LIKE '%\"{k}\"=>%'" for k in KEYS if k not in own]
        rows = osm.ExecuteSQL(f"SELECT {', '.join(['name', *own, 'other_tags'])} FROM {table} WHERE {' OR '.join(tests)}")
        for f in rows:
            tags = {**{k: v for k, v in other_tags(f.GetField('other_tags')).items() if k in KEYS}, **{k: f.GetField(k) for k in own}}
            use = use_of(tags)
            shape = f.GetGeometryRef()
            if use and use != 'parking' and shape:
                out = ogr.Feature(layer.GetLayerDefn())
                out.SetField('use', use)
                if f.GetField('name'):
                    out.SetField('name', f.GetField('name')[:150])
                out.SetGeometry(shape)
                layer.CreateFeature(out)
        osm.ReleaseResultSet(rows)
    layer.CommitTransaction()
    del layer, ds
    os.replace(target + '.part.gpkg', target)


def read_osm_places(path, area):
    ds = gdal.OpenEx(path, gdal.OF_VECTOR, allowed_drivers=['GPKG'])
    layer = ds.GetLayerByName('places')
    layer.SetSpatialFilterRect(*area)
    rows = [(f.GetField('use'), f.GetField('name'), shapely.from_wkb(bytes(f.GetGeometryRef().ExportToWkb()))) for f in layer]
    return [{'use': u, 'name': n, 'capacity': None, 'src': 'osm', 'geom': g} for u, n, g in rows]


def read_official(path):
    with open(path, encoding='utf8') as fh:
        rows = json.load(fh).get('places')
    if not isinstance(rows, list) or any(r.get('use') not in USES or not r.get('geometry') for r in rows):
        raise SystemExit(f'{path} is not a file of fetch_uses.py')
    return [{**{k: r.get(k) for k in ('use', 'name', 'capacity', 'src', 'postcode')}, 'geom': shapely.from_geojson(json.dumps(r['geometry']))} for r in rows]


def shape_places(places):
    """Adds "plane": an outline, or a point when the outline is only a symbol. Marks the positions that cannot be trusted."""
    for p, plane in zip(places, merge.reproject([p['geom'] for p in places], 4326, merge.PLANE) if places else []):
        area = plane.area
        p['plane'] = shapely.make_valid(plane) if area >= SMALLEST else plane.centroid
    groups = defaultdict(set)
    for p in places:
        if p.get('postcode'):
            groups[p['plane'].wkb].add(p['postcode'])
    for p in places:
        p['shared'] = len(groups.get(p['plane'].wkb, ())) > 1
    return places


def attach(places, buildings):
    """Sets "how" and "targets" (positions of buildings) in each place."""
    use = [i for i, b in enumerate(buildings) if not b.get('doubt')]
    shapes = [buildings[i]['plane'] for i in use]
    tree = shapely.STRtree(shapes)
    for p in places:
        g, p['targets'], p['how'] = p['plane'], [], 'none'
        if p['shared']:
            p['how'] = 'unreliable'
        elif g.area > 0:
            near = {int(k): shapes[k].intersection(g).area for k in tree.query(g, predicate='intersects')}
            within = [k for k, a in near.items() if a >= 0.5 * shapes[k].area]
            best = max(near, key=near.get, default=None)
            if best is not None and near[best] >= 0.5 * g.area:
                p['how'], p['targets'] = 'outline', [use[best]]
            elif within:
                p['how'], p['targets'] = 'plot', [use[k] for k in within]
        else:
            holds = tree.query(g, predicate='intersects')
            if len(holds):
                k = min(holds, key=lambda k: (buildings[use[k]].get('part') or 0, shapes[k].area))
                p['how'], p['targets'] = 'inside', [use[k]]
            else:
                near = tree.query_nearest(g, max_distance=NEAR)
                if len(near):
                    p['how'], p['targets'] = 'nearest', [use[near[0]]]
    return places


def give_uses(buildings, places):
    here = defaultdict(list)
    for p in places:
        for i in p['targets']:
            here[i].append(p)
    for i, b in enumerate(buildings):
        own = use_of({'building': b.get('kind')})
        found = here[i]
        if own and own not in ('dwelling', 'garage'):  # a chapel on the land of a hotel is a chapel
            found = [p for p in found if p['how'] != 'plot' or p['use'] == own]
        single = [p for p in found if p['how'] != 'plot']
        b['places'] = len(single)
        best = min(found, key=lambda p: (RANK[p['use']], HOW.index(p['how']), p['src'] == 'osm', not p['name']), default=None)
        if best and (not own or RANK[best['use']] <= RANK[own] or own == 'dwelling'):
            b['use'], b['use_src'], b['use_how'] = best['use'], best['src'], best['how']
            b['name'] = best['name'] or next((p['name'] for p in found if p['name'] and p['use'] == best['use']), None)
        elif own:
            b['use'], b['use_src'], b['use_how'] = own, 'osm', 'outline'
        b['capacity'] = sum(p['capacity'] or 0 for p in single if p['use'] == b.get('use')) or None  # the beds of a flat in a school are not the school's
    return buildings


def read_buildings(path):
    ds = gdal.OpenEx(path, gdal.OF_VECTOR, allowed_drivers=['GPKG'])
    layer = ds.GetLayerByName('buildings')
    if layer is None or layer.GetLayerDefn().GetFieldIndex('doubt') < 0:
        raise SystemExit(f'{path} was not made by this version of merge.py')
    rows = [({k: v for k, v in f.items().items() if k not in ('sample', 'verdict')}, shapely.from_wkb(bytes(f.GetGeometryRef().ExportToWkb()))) for f in layer]
    planes = merge.reproject([g for _, g in rows], 4326, merge.PLANE)
    return [{**r, 'geom': g, 'plane': shapely.make_valid(p)} for (r, g), p in zip(rows, planes)]


def write(path, buildings, places):
    if os.path.exists(path):
        try:
            ogr.GetDriverByName('GPKG').DeleteDataSource(path)
        except RuntimeError:
            raise SystemExit(f'{path} is in use: close it in QGIS and run again') from None
    ds = ogr.GetDriverByName('GPKG').CreateDataSource(path)
    text, real, whole = ogr.OFTString, ogr.OFTReal, ogr.OFTInteger
    merge.write_layer(ds, 'buildings', buildings, [
        ('use', text), ('name', text), ('capacity', whole), ('use_src', text), ('use_how', text), ('places', whole), ('src', text), ('kind', text),
        ('height', real), ('area_m2', real), ('lidar', real), ('part', whole), ('doubt', text), ('check', whole)])
    layer = ds.CreateLayer('places', merge.reference(4326), ogr.wkbPoint)
    fields = [('use', text), ('name', text), ('capacity', whole), ('src', text), ('how', text), ('buildings', whole)]
    for field, kind in fields:
        layer.CreateField(ogr.FieldDefn(field, kind))
    layer.StartTransaction()
    for p in places:
        f = ogr.Feature(layer.GetLayerDefn())
        for field, _ in fields:
            value = len(p['targets']) if field == 'buildings' else p.get(field)
            if value is not None:
                f.SetField(field, value)
        f.SetGeometry(ogr.CreateGeometryFromWkb(shapely.to_wkb(shapely.point_on_surface(p['geom']))))
        layer.CreateFeature(f)
    layer.CommitTransaction()


def main(argv):
    if len(argv) != 4 or not all(re.fullmatch(r'[a-z0-9-]+', a) for a in argv[2:]):
        raise SystemExit(__doc__)
    folder, name = argv[1], argv[2]
    source, official, cache = (os.path.join(folder, f) for f in (f'{name}.gpkg', f'{argv[3]}-places.json', OSM_PLACES))
    for path in (source, official):
        if not os.path.exists(path):
            raise SystemExit(f'{path} is missing: run merge.py and fetch_uses.py first')
    if not os.path.exists(cache):
        take_osm(os.path.join(folder, fetch.OSM_FILE), cache)
    buildings = read_buildings(source)
    area = shapely.total_bounds([b['geom'] for b in buildings])
    region = shapely.box(*area).buffer(0.0002)  # about 20 m
    places = shape_places([p for p in read_official(official) + read_osm_places(cache, area) if region.intersects(p['geom'])])
    give_uses(buildings, attach(places, buildings))
    path = os.path.join(folder, f'{name}-uses.gpkg')
    write(path, buildings, places)
    for src in sorted({p['src'] for p in places}):
        print(f'{src:15s}', dict(Counter(p['how'] for p in places if p['src'] == src).most_common()))
    known = Counter(b['use'] for b in buildings if b.get('use'))
    print(f'Shapes with a known use: {sum(known.values())} of {len(buildings)}')
    print('   ' + ', '.join(f'{u}: {known[u]}' for u in USES if known[u]))
    print(f'Open in QGIS: {os.path.abspath(path)}')


if __name__ == '__main__':
    main(sys.argv)
