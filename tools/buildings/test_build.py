"""Tests with made-up buildings: python tools/buildings/test_build.py (conda environment gis_env)."""
import gzip
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout

import build
import fetch
import merge
import shapely
from osgeo import gdal, ogr
from test_buildings import LAT, LON, MX, MY, Osm, ms

W, S, E, N = build.bounds(*fetch.tile_of(LON, LAT, build.BLOCK_ZOOM), build.BLOCK_ZOOM)
BOX = [E - 0.01, S + 0.05, E + 0.01, S + 0.06]  # over the edge between two blocks


def at(lon, lat, w, h):
    return [[lon + a * MX, lat + b * MY] for a, b in ((0, 0), (w, 0), (w, h), (0, h), (0, 0))]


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
            run = ['build.py', folder, 'out', *map(str, BOX)]
            with redirect_stdout(io.StringIO()):
                build.main(run)
                build.main(run)  # a second run finds the blocks done
            with open(os.path.join(folder, 'out', 'summary.json'), encoding='utf8') as fh:
                self.assertEqual(json.load(fh)['shapes'], 4)
            ds = ogr.Open(os.path.join(folder, 'out', 'buildings-portugal.gpkg'))
            self.assertEqual([f['floors'] for f in ds.GetLayerByName('buildings') if f['floors']], [3])
            got = sorted((f['src'], f['use'] or '', f['name'] or '') for f in ds.GetLayerByName('buildings'))
            del ds
            self.assertEqual(got, [('lidar', '', ''), ('microsoft', '', ''), ('osm', 'dwelling', ''), ('osm', 'school', 'Edge')])
            drawn = 0
            for lon in (E - 1e-6, E + 1e-6):
                tx, ty = fetch.tile_of(lon, y + 5 * MY, build.TILE_ZOOM)
                tile = gdal.OpenEx(os.path.join(folder, 'out', 'tiles', '13', str(tx), f'{ty}.pbf'), gdal.OF_VECTOR, allowed_drivers=['MVT'])
                drawn += sum(f.GetField('name') == 'Edge' for f in tile.GetLayerByName('buildings') if f.GetFieldIndex('name') >= 0)
            self.assertEqual(drawn, 2)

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
