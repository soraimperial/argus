"""Tests with made-up buildings: python tools/buildings/test_build.py (conda environment gis_env)."""
import gzip
import io
import json
import os
import tempfile
import unittest
import zipfile
from contextlib import redirect_stdout

import build
import fetch
import fetch_uses
import land
import merge
import pack
import shapely
from osgeo import gdal, ogr
from test_buildings import LAT, LON, MX, MY, Osm, ms

W, S, E, N = build.bounds(*fetch.tile_of(LON, LAT, build.BLOCK_ZOOM), build.BLOCK_ZOOM)
BOX = [E - 0.01, S + 0.05, E + 0.01, S + 0.06]  # over the edge between two blocks


def at(lon, lat, w, h):
    return [[lon + a * MX, lat + b * MY] for a, b in ((0, 0), (w, 0), (w, h), (0, h), (0, 0))]


def make_map(path, areas, code=merge.PLANE):
    ds = ogr.GetDriverByName('GPKG').CreateDataSource(path)
    layer = ds.CreateLayer('COS2025v1', merge.reference(code), ogr.wkbMultiPolygon)
    layer.CreateField(ogr.FieldDefn('COS25v1_n4_C', ogr.OFTString))
    for name, ring in areas:
        f = ogr.Feature(layer.GetLayerDefn())
        f.SetField(0, name)
        f.SetGeometry(ogr.ForceToMultiPolygon(ogr.CreateGeometryFromWkb(shapely.to_wkb(merge.reproject([shapely.Polygon(ring)], 4326, merge.PLANE)[0]))))
        layer.CreateFeature(f)
    del f, layer, ds


class Build(unittest.TestCase):
    def test_squares(self):
        x, y = fetch.tile_of(LON, LAT, 11)
        self.assertTrue(W < LON < E and S < LAT < N)
        self.assertAlmostEqual(build.bounds(x + 1, y, 11)[0], E)
        self.assertAlmostEqual(build.bounds(x, y - 1, 11)[1], N)
        self.assertEqual(len(build.blocks_of(BOX)), 2)

    def test_whole_tool(self):
        """A house on the edge of two blocks is kept once, and drawn in the map squares of both."""
        y = S + 0.055
        osm = Osm()
        osm.way(at(E - 6 * MX, y, 10, 10), building='yes', amenity='school', name='Edge', **{'building:levels': '3'})
        osm.way(at(E - 300 * MX, y, 10, 10), building='house')
        with tempfile.TemporaryDirectory() as folder:
            for key in fetch.quadkeys((W + 1e-9, S + 1e-9, E + 0.17, N - 1e-9)):
                with gzip.open(fetch.microsoft_path(folder, key), 'wt', encoding='utf8') as fh:
                    fh.write('\n'.join([ms(at(E - 5 * MX, y, 10, 10)), ms(at(E + 200 * MX, y, 12, 12))]))
            with open(os.path.join(folder, fetch.OSM_FILE), 'w', encoding='utf8') as fh:
                fh.write(osm.text())
            ds = ogr.GetDriverByName('GPKG').CreateDataSource(os.path.join(folder, merge.LIDAR_FILE))
            layer = ds.CreateLayer(merge.LIDAR_LAYER, merge.reference(merge.PLANE), ogr.wkbMultiPolygon)
            for g in merge.reproject([shapely.Polygon(at(E - 6 * MX, y, 10, 10)), shapely.Polygon(at(E + 400 * MX, y, 9, 9))], 4326, merge.PLANE):
                f = ogr.Feature(layer.GetLayerDefn())
                f.SetGeometry(ogr.ForceToMultiPolygon(ogr.CreateGeometryFromWkb(shapely.to_wkb(g))))
                layer.CreateFeature(f)
            del f, layer, ds
            spot = {'type': 'Point', 'coordinates': [E + 206 * MX, y + 6 * MY]}
            edge = {'type': 'Point', 'coordinates': [E + 404 * MX, y + 4 * MY]}
            with open(os.path.join(folder, 'out-places.json'), 'w', encoding='utf8') as fh:
                json.dump({'places': [{**fetch_uses.lodging({'Denominacao': 'Casa da Ana', 'NrUtentes': 4}), 'src': 'local lodging', 'geometry': spot},
                                      {'use': 'school', 'name': 'Escola da Beira', 'src': 'schools', 'geometry': edge},
                                      {'use': 'hospital', 'name': 'Not to publish', 'src': 'another list', 'geometry': edge}]}, fh)
            make_map(os.path.join(folder, 'made.gpkg'), [('5.1.2.1', at(E - 900 * MX, y - 50 * MY, 1000, 100)), ('1.2.1.1', at(E + 100 * MX, y - 50 * MY, 500, 100))])
            with zipfile.ZipFile(os.path.join(folder, land.ZIP), 'w') as z:
                z.write(os.path.join(folder, 'made.gpkg'), 'COS/COS2025v1-S2.gpkg')
            run = ['build.py', folder, 'out', *map(str, BOX)]
            with redirect_stdout(io.StringIO()):
                build.main(run)
                build.main(run)  # a second run finds the blocks done
            with open(os.path.join(folder, 'out', 'summary.json'), encoding='utf8') as fh:
                self.assertEqual(json.load(fh)['shapes'], 4)
            ds = ogr.Open(os.path.join(folder, 'out', 'buildings-portugal.gpkg'))
            self.assertEqual([f['floors'] for f in ds.GetLayerByName('buildings') if f['floors']], [3])
            self.assertEqual([(f['use_src'], f['capacity']) for f in ds.GetLayerByName('buildings') if f['capacity']], [('local lodging', 4)])
            self.assertEqual(sorted((f['src'], f['land']) for f in ds.GetLayerByName('buildings')),
                             [('lidar', 'industry'), ('microsoft', 'industry'), ('osm', 'forest'), ('osm', 'forest')])
            got = sorted((f['src'], f['use'] or '', f['name'] or '') for f in ds.GetLayerByName('buildings'))
            del ds
            self.assertEqual(got, [('lidar', 'school', 'Escola da Beira'), ('microsoft', 'lodging', ''), ('osm', 'dwelling', ''), ('osm', 'school', 'Edge')])
            whole = os.path.join(folder, 'out', pack.NAME)
            with redirect_stdout(io.StringIO()):
                pack.main(['pack.py', os.path.join(folder, 'out'), __file__])
            with zipfile.ZipFile(whole + '.zip') as z:
                self.assertEqual(sorted(z.namelist()), ['README.md', pack.NAME])
                z.extract(pack.NAME, folder)
            self.assertEqual(pack.count(os.path.join(folder, pack.NAME)), pack.count(whole))
            drawn = 0
            for lon in (E - 1e-6, E + 1e-6):
                tx, ty = fetch.tile_of(lon, y + 5 * MY, build.TILE_ZOOM)
                tile = gdal.OpenEx(os.path.join(folder, 'out', 'tiles', '13', str(tx), f'{ty}.pbf'), gdal.OF_VECTOR, allowed_drivers=['MVT'])
                drawn += sum(f.GetField('name') == 'Edge' for f in tile.GetLayerByName('buildings') if f.GetFieldIndex('name') >= 0)
            self.assertEqual(drawn, 2)

    def test_land(self):
        """The land gives a use only where there is none, never to a doubtful shape, and never calls a shape in a residential area a dwelling."""
        box = shapely.box
        areas = [('1.2.1.1', box(0, 0, 100, 100)), ('1.1.2.1', box(100, 0, 200, 100)), ('5.1.2.1', box(200, 0, 300, 100)), ('1.3.1.2', box(300, 0, 400, 100))]
        rows = [{'plane': box(10, 10, 20, 20)}, {'plane': box(30, 10, 40, 20), 'use': 'school'}, {'plane': box(50, 10, 60, 20), 'doubt': 'road'},
                {'plane': box(110, 10, 120, 20)}, {'plane': box(210, 10, 220, 20)}, {'plane': box(310, 10, 320, 20)}, {'plane': box(900, 10, 910, 20)}]
        land.give_land(rows, areas)
        self.assertEqual([(b.get('land'), b.get('use'), b.get('use_how')) for b in rows], [
            ('industry', 'industry', 'land use'), ('industry', 'school', None), ('industry', None, None), ('settlement', None, None), ('forest', None, None),
            ('health', 'health', 'land use'), (None, None, None)])
        self.assertEqual([land.meaning(c)[0] for c in ('1.4.6.2', '2.4.1.1', '9.3.4.1', '1.9.9.9', 'x')], ['other infrastructure', 'greenhouses', 'water', 'other built land', None])

    def test_bad_map(self):
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaises(SystemExit):
                land.unpack(folder)
            with open(os.path.join(folder, land.ZIP), 'wb') as fh:
                fh.write(b'half a file')
            with self.assertRaises(SystemExit):
                land.unpack(folder)
            path = os.path.join(folder, 'other.gpkg')
            make_map(path, [('1.1.1.1', at(LON, LAT, 50, 50))], 4326)
            with self.assertRaises(SystemExit):
                land.read(path, (0, 0, 1, 1))

    def test_failed_block(self):
        """A block that cannot be worked out is reported by name instead of stopping the rest."""
        with tempfile.TemporaryDirectory() as folder:
            name, took, wrong = build.try_block((folder, os.path.join(folder, 'out'), 980, 772))
        self.assertEqual((name, took), ('980-772', 0))
        self.assertTrue(wrong)

    def test_missing_files(self):
        with tempfile.TemporaryDirectory() as folder, self.assertRaises(SystemExit):
            build.main(['build.py', folder, 'out', *map(str, BOX)])


if __name__ == '__main__':
    unittest.main()
