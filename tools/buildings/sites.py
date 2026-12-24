"""Joins the outlines of COS 2025 with the names, power and licences of DGEG. Reads energy-sources.json, writes energy-sites.gpkg:

    areas   every COS outline, with the plants of DGEG that lie on it; then the DGEG outlines that no COS outline shows,
            when they are licensed to operate
    planned the other DGEG outlines that no COS outline shows: probably not built, not to be counted as existing
    points  DGEG plants that have no outline anywhere, and every wind turbine
    dgeg    every outline of DGEG as published, to compare

A DGEG shape belongs to the COS outlines of the same kind that it touches; if it touches none, to the nearest within NEAR metres.
DGEG draws some plants as circles around a point: a circle is never used as an outline.
No OpenStreetMap data is used, so the file does not fall under its licence.

    python tools/buildings/sites.py FOLDER
"""
import json
import math
import os
import sys
from collections import Counter, defaultdict

import shapely
from osgeo import ogr

import merge

NEAR = 100.0  # metres
ROUND = 0.95  # 4 pi area / perimeter^2; 1 is a perfect circle, DGEG's circles have 0.96 or more and its outlines less than 0.90


def is_circle(shape):
    return shape.area == 0 or 4 * math.pi * shape.area / shape.length ** 2 >= ROUND


def plants(rows):
    """Name, licence and power of a set of DGEG rows. Power is given only when it is one plant with one value: it cannot be summed safely."""
    by = defaultdict(list)
    for r in rows:
        by[r['process']].append(r)
    powers = {r['power'] for r in rows}
    return {'name': ' + '.join(sorted({r['name'] for r in rows if r['name']})) or None, 'plants': len(by),
            'power_kva': powers.pop() if len(by) == 1 and len(powers) == 1 else None,
            'operating': int(any(r['operating'] for r in rows)) if rows else None}


def join(sites):
    """Returns areas, points, dgeg outlines."""
    if not sites:
        raise SystemExit('no sites')
    for s, plane in zip(sites, merge.reproject([s['geom'] for s in sites], 4326, merge.PLANE)):
        s['plane'] = shapely.make_valid(plane)
        s['circle'] = is_circle(plane)
    areas, points = [s for s in sites if s['src'] == 'cos'], []
    dgeg = [s for s in sites if s['src'] == 'dgeg']
    for kind in {s['kind'] for s in sites}:
        base = [s for s in areas if s['kind'] == kind and s['src'] == 'cos']
        tree, on = shapely.STRtree([s['plane'] for s in base]), defaultdict(list)
        for d in (s for s in dgeg if s['kind'] == kind):
            hits = tree.query(d['plane'], predicate='intersects')
            d['how'] = 'on' if len(hits) else 'none'
            if not len(hits):
                hits = tree.query_nearest(d['plane'], max_distance=NEAR)[:1]
                d['how'] = 'near' if len(hits) else 'none'
            for i in hits:
                on[int(i)].append(d)
            if kind == 'wind' or (d['circle'] and not len(hits)):
                points.append({**d, **plants([d])})
            elif not len(hits):
                areas.append({**d, **plants([d])})
        spread = Counter(p for rows in on.values() for p in {r['process'] for r in rows})
        for i, s in enumerate(base):
            s.update(plants(on[i]))
            s['parts'] = max((spread[r['process']] for r in on[i]), default=None)
    return areas, points, [d for d in dgeg if not d['circle']]


def split(areas):
    """What stands on the ground, with or without a licence, and what is only planned."""
    planned = [s for s in areas if s['src'] == 'dgeg' and not s['operating']]
    return [s for s in areas if s['src'] == 'cos' or s['operating']], planned


def write(path, areas, planned, points, outlines):
    ds = merge.new_file(path)
    text, real, whole = ogr.OFTString, ogr.OFTReal, ogr.OFTInteger
    named = [('kind', text), ('name', text), ('power_kva', real), ('operating', whole)]
    merge.write_layer(ds, 'areas', areas, [*named, ('plants', whole), ('parts', whole), ('src', text), ('area_m2', real)])
    merge.write_layer(ds, 'planned', planned, [*named, ('area_m2', real)])
    merge.write_layer(ds, 'dgeg', [{**d, **plants([d])} for d in outlines], [*named, ('how', text), ('area_m2', real)])
    layer = ds.CreateLayer('points', merge.reference(4326), ogr.wkbPoint)
    for field, kind in [*named, ('how', text)]:
        layer.CreateField(ogr.FieldDefn(field, kind))
    layer.StartTransaction()
    for p in points:
        f = ogr.Feature(layer.GetLayerDefn())
        for field in ('kind', 'name', 'power_kva', 'operating', 'how'):
            if p.get(field) is not None:
                f.SetField(field, p[field])
        f.SetGeometry(ogr.CreateGeometryFromWkb(shapely.to_wkb(p['geom'].centroid)))
        layer.CreateFeature(f)
    layer.CommitTransaction()


def main(argv):
    if len(argv) != 2:
        raise SystemExit(__doc__)
    source, path = (os.path.join(argv[1], f) for f in ('energy-sources.json', 'energy-sites.gpkg'))
    if not os.path.exists(source):
        raise SystemExit(f'{source} is missing: run fetch_sites.py first')
    with open(source, encoding='utf8') as fh:
        rows = json.load(fh).get('sites') or []
    sites = [{**r, 'geom': shapely.make_valid(shapely.from_geojson(json.dumps(r['geometry'])))} for r in rows]
    areas, points, outlines = join(sites)
    areas, planned = split(areas)
    write(path, areas, planned, points, outlines)
    print(f'{"":16s}{"COS":>8s}{"named":>8s}{"DGEG alone":>12s}{"planned":>9s}{"points":>8s}')
    for kind in sorted({s['kind'] for s in sites}):
        a = [s for s in areas if s['kind'] == kind]
        base, alone = [s for s in a if s['src'] == 'cos'], [s for s in a if s['src'] == 'dgeg']
        print(f'{kind:16s}{len(base):8d}{sum(bool(s["name"]) for s in base):8d}{len(alone):12d}{sum(p["kind"] == kind for p in planned):9d}{sum(p["kind"] == kind for p in points):8d}')
    print(f'Open in QGIS: {os.path.abspath(path)}')


if __name__ == '__main__':
    main(sys.argv)
