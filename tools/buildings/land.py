"""The land use map of Portugal, COS 2025 (Direção-Geral do Território, CC BY): what kind of area each building stands in.

    land     every building: town, settlement, scattered houses, industry, forest, ...
    use      only where nothing else says it, and only from classes that name an activity; use_src = cos, use_how = land use

The map has areas from 0.5 ha: a warehouse alone in a field is "farmland". A building in a residential area is not called a dwelling, because
shops, garages and sheds stand there too.
"""
import os
import re
import zipfile

import shapely
from osgeo import gdal

import merge

ZIP, FILE = 'COS2025v1-S2-gpkg.zip', 'cos-2025.gpkg'
# Start of the class code: kind of area, and the use it gives. The longest start that fits is taken.
CLASSES = {
    '1': ('other built land', None),
    '1.1.1': ('town', None), '1.1.2.1': ('settlement', None), '1.1.2.2': ('scattered houses', None),
    '1.2.1.1': ('industry', 'industry'), '1.2.1.2': ('trade and services', 'trade and services'),
    '1.2.2.1': ('tourism', 'lodging'), '1.2.2.2': ('camp site', 'camp site'), '1.2.3': ('farm buildings', 'farm'),
    '1.3.1.1': ('education', 'education'), '1.3.1.2': ('health', 'health'), '1.3.2.1': ('culture', 'culture'), '1.3.2.2': ('archaeology', None),
    '1.3.3.1': ('sport', 'sport'), '1.3.3.2': ('leisure', 'leisure'), '1.3.3.3': ('sport', 'sport'),
    '1.3.4.1': ('cemetery', None), '1.3.4.2': ('other facilities', 'other facilities'),
    '1.4': ('other infrastructure', None), '1.4.1': ('power', 'power'), '1.4.2': ('power', 'power'), '1.4.3': ('power', 'power'),
    '1.4.4': ('water and sewage', 'water and sewage'), '1.4.5': ('waste', 'waste'), '1.4.6.1': ('military', 'military'),
    '1.5': ('transport', None), '1.5.2': ('port', 'transport'), '1.5.3': ('airport', 'transport'), '1.5.4': ('car park', None),
    '1.6': ('mine or quarry', 'mine or quarry'), '1.7': ('empty or building site', None), '1.8': ('green space', None),
    '2': ('farmland', None), '2.4': ('greenhouses', 'farm'), '3': ('pasture', None), '4': ('trees with crops or pasture', None), '5': ('forest', None),
    '6': ('shrubland', None), '7': ('bare land', None), '8': ('wetland', None), '9': ('water', None),
}


def meaning(code):
    """Kind of area and use of a class code such as 1.2.1.1."""
    parts = code.split('.')
    return next((CLASSES[s] for s in ('.'.join(parts[:n]) for n in range(len(parts), 0, -1)) if s in CLASSES), (None, None))


def unpack(folder):
    """Takes the map out of the downloaded zip. Done once."""
    target, packed = os.path.join(folder, FILE), os.path.join(folder, ZIP)
    if os.path.exists(target):
        return target
    if not os.path.exists(packed):
        raise SystemExit(f'{ZIP} is missing in {folder}: see README.md')
    try:
        with zipfile.ZipFile(packed) as z:
            inside = [i for i in z.infolist() if i.filename.lower().endswith('.gpkg')]
            if len(inside) != 1:
                raise SystemExit(f'{ZIP}: one map was expected inside, found {len(inside)}')
            print(f'taking the land use map out of its zip, once: {inside[0].file_size / 1e9:.1f} GB', flush=True)
            with z.open(inside[0]) as source, open(target + '.part', 'wb') as out:
                while piece := source.read(1 << 24):
                    out.write(piece)
    except zipfile.BadZipFile:
        raise SystemExit(f'{ZIP} is not whole: download it again') from None
    os.replace(target + '.part', target)
    return target


def open_map(path):
    """The file, its layer and the name of the field with the class code. Refuses a file that is not as expected."""
    ds = gdal.OpenEx(path, gdal.OF_VECTOR, allowed_drivers=['GPKG'])
    for n in range(ds.GetLayerCount()):
        layer = ds.GetLayer(n)
        d = layer.GetLayerDefn()
        field = next((name for name in (d.GetFieldDefn(k).GetName() for k in range(d.GetFieldCount())) if re.search(r'n4_c$', name, re.I)), None)
        if field:
            srs = layer.GetSpatialRef()
            if srs is None or not srs.IsSame(merge.reference(merge.PLANE), ['IGNORE_DATA_AXIS_TO_SRS_AXIS_MAPPING=YES']):
                raise SystemExit(f'{path}: the map is not in the expected coordinates (EPSG:{merge.PLANE})')
            return ds, layer, field
    raise SystemExit(f'{path}: no layer with the class codes of COS')


def read(path, bounds):
    """Areas that touch the bounds, in metres: [(code, shape)]."""
    ds, layer, field = open_map(path)
    layer.SetSpatialFilterRect(*bounds)
    found = [(f.GetField(field), shapely.from_wkb(bytes(f.GetGeometryRef().ExportToWkb()))) for f in layer if f.GetGeometryRef()]
    del layer, ds
    return [(c, g if shapely.is_valid(g) else shapely.make_valid(g)) for c, g in found if c]


def give_land(buildings, areas):
    """Sets "land" in each building, and "use" where it is empty. A point inside the building decides."""
    if not buildings or not areas:
        return buildings
    points = shapely.point_on_surface([b['plane'] for b in buildings])
    for k, i in shapely.STRtree(points).query([g for _, g in areas], predicate='intersects').T:  # this way round is much faster
        b = buildings[i]
        if b.get('land'):
            continue  # on the line between two areas
        b['land'], use = meaning(areas[k][0])
        if use and not b.get('use') and not b.get('doubt'):
            b['use'], b['use_src'], b['use_how'] = use, 'cos', 'land use'
    return buildings
