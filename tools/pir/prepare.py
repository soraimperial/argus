"""Simplified municipality outlines for the rural fire danger (PIR) lookup.

Reads the CAOP municipality layer (GeoPackage) and writes a small GeoJSON in WGS 84 with two properties per
municipality: "dtmn" (4-digit district + municipality code, the key IPMA's feed uses) and "name".

The outlines are simplified together (shapely coverage_simplify), so a border shared by two municipalities stays one
line: no gaps and no overlaps appear between neighbours. The result is meant for finding which municipality holds a
point, not for drawing a map; a point closer to a border than the tolerance may be placed in the neighbour.

Run with the Python that has GDAL and shapely (conda environment gis_env):
    python tools/pir/prepare.py sources/Continente_CAOP2025_municipios.gpkg regions/portugal/concelhos.geojson [tolerance_m]
The tolerance defaults to 100 m.
"""
import json
import re
import sys

import numpy as np
import shapely
from osgeo import ogr, osr
from shapely import wkb

EXPECTED = 278  # municipalities of mainland Portugal in CAOP 2025
DECIMALS = 4  # about 11 m


def read_layer(path):
    ds = ogr.Open(path)
    if ds is None or ds.GetLayerCount() < 1:
        raise SystemExit(f'cannot read {path}')
    layer = ds.GetLayer(0)
    srs = layer.GetSpatialRef()
    rows = []
    for f in layer:
        code, name = f.GetField('dtmn'), f.GetField('municipio')
        if not (isinstance(code, str) and re.fullmatch(r'\d{4}', code)) or not name:
            raise SystemExit(f'bad code or name: {code!r} {name!r}')
        rows.append((code, name, wkb.loads(bytes(f.GetGeometryRef().ExportToWkb()))))
    return rows, srs


def build(rows, srs, tolerance):
    codes = [r[0] for r in rows]
    if len(set(codes)) != len(codes):
        raise SystemExit('a municipality code is repeated')
    if len(rows) != EXPECTED:
        raise SystemExit(f'expected {EXPECTED} municipalities, found {len(rows)}')
    rows = sorted(rows, key=lambda r: r[0])
    simple = shapely.coverage_simplify(np.array([r[2] for r in rows], dtype=object), tolerance)
    if not all(shapely.is_valid(g) and not g.is_empty for g in simple):
        raise SystemExit('a simplified outline is not valid')
    wgs = osr.SpatialReference()
    wgs.ImportFromEPSG(4326)
    wgs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    to_wgs = osr.CoordinateTransformation(srs, wgs)
    features = []
    for (code, name, _), g in zip(rows, simple):
        geom = ogr.CreateGeometryFromWkb(shapely.to_wkb(g))
        geom.Transform(to_wgs)
        features.append({
            'type': 'Feature',
            'properties': {'dtmn': code, 'name': name},
            'geometry': json.loads(geom.ExportToJson([f'COORDINATE_PRECISION={DECIMALS}'])),
        })
    return {'type': 'FeatureCollection', 'features': features}


def main(argv):
    if len(argv) not in (3, 4):
        raise SystemExit(__doc__)
    tolerance = float(argv[3]) if len(argv) == 4 else 100.0
    if not 0 < tolerance <= 1000:
        raise SystemExit('tolerance must be between 0 and 1000 m')
    rows, srs = read_layer(argv[1])
    text = json.dumps(build(rows, srs, tolerance), separators=(',', ':'), ensure_ascii=False)
    with open(argv[2], 'w', encoding='utf8', newline='\n') as fh:
        fh.write(text)
    print(f'{len(rows)} municipalities, tolerance {tolerance:g} m, {len(text.encode("utf8")) / 1024:.0f} KB -> {argv[2]}')


if __name__ == '__main__':
    main(sys.argv)
