"""Tests with made-up buildings: python tools/buildings/test_buildings.py (conda environment gis_env)."""
import gzip
import io
import json
import os
import sys
import tempfile
import unittest
import urllib.error
from contextlib import redirect_stdout

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch  # noqa: E402
import merge  # noqa: E402
import shapely  # noqa: E402
from osgeo import ogr  # noqa: E402

LON, LAT = -7.69, 40.325
MX, MY = 1 / 84900, 1 / 111040  # degrees for about one metre here
BOX = [-7.70, 40.317, -7.68, 40.332]


def ring(x, y, w, h):
    """A rectangle, metres from the reference point."""
    return [[LON + a * MX, LAT + b * MY] for a, b in ((x, y), (x + w, y), (x + w, y + h), (x, y + h), (x, y))]


class Osm:
    """Writes a small OpenStreetMap file."""

    def __init__(self):
        self.nodes, self.ways, self.relations, self.count = [], [], [], 0

    def way(self, r, **tags):
        refs, seen = [], {}
        for p in r:
            if tuple(p) not in seen:
                self.count += 1
                seen[tuple(p)] = self.count
                self.nodes.append(f'<node id="{self.count}" lon="{p[0]:.7f}" lat="{p[1]:.7f}" version="1"/>')
            refs.append(f'<nd ref="{seen[tuple(p)]}"/>')
        self.count += 1
        self.ways.append(f'<way id="{self.count}" version="1">{"".join(refs)}{self.tags(tags)}</way>')
        return self.count

    @staticmethod
    def tags(tags):
        return ''.join(f'<tag k="{k}" v="{v}"/>' for k, v in tags.items())

    def relation(self, members, **tags):
        self.count += 1
        body = ''.join(f'<member type="way" ref="{w}" role="{role}"/>' for w, role in members)
        self.relations.append(f'<relation id="{self.count}" version="1">{body}{self.tags({"type": "multipolygon", **tags})}</relation>')

    def text(self):
        return f'<?xml version="1.0"?><osm version="0.6">{"".join(self.nodes + self.ways + self.relations)}</osm>'


def ms(r, height=-1):
    return json.dumps({'type': 'Feature', 'properties': {'height': height}, 'geometry': {'type': 'Polygon', 'coordinates': [r]}})


class Fetch(unittest.TestCase):
    def test_quadkey(self):
        self.assertEqual(fetch.quadkeys(BOX), ['033110103'])
        self.assertEqual(fetch.quadkeys([-7.73, 40.28, -7.64, 40.36]), ['033110103'])
        self.assertEqual(len(fetch.quadkeys([-7.74, 40.28, -7.64, 40.36])), 2)  # a square ends at 7.734 W

    def test_bad_box(self):
        for bad in (['a', '1', '2', '3'], ['2', '1', '1', '3'], ['nan', '1', '2', '3'], ['0', '89', '0.1', '89.1']):
            with self.assertRaises(SystemExit):
                fetch.read_box(bad)

    def test_links(self):
        head = 'Location,QuadKey,Url,Size,UploadDate\n'
        row = 'Portugal,033110103,https://x.z5.web.core.windows.net/a.csv.gz,1MB,2026-11-12\n'
        self.assertEqual(len(fetch.links(head + row + row.replace('Portugal', 'Spain'), {'033110103'})), 1)
        for text in (head, head + row.replace('https', 'http'), head + row.replace('windows.net', 'example.org')):
            with self.assertRaises(SystemExit):
                fetch.links(text, {'033110103'})


    def test_cut_download(self):
        self.assertEqual(fetch.copy(Reply(b'abc', '3'), io.BytesIO()), 3)
        for body, length in ((b'abc', '9'), (b'', '0')):
            with self.assertRaises(SystemExit):
                fetch.copy(Reply(body, length), io.BytesIO())

    def test_busy_service(self):
        waits, answers = [], [502, 429, b'ok']

        def ask(_):
            a = answers.pop(0)
            if isinstance(a, int):
                raise urllib.error.HTTPError('https://x.org', a, '', {}, None)
            if isinstance(a, OSError):
                raise a
            return a
        with redirect_stdout(io.StringIO()):
            self.assertEqual(fetch.patient(ask, 'https://x.org', waits.append), b'ok')
            self.assertEqual(waits, [15, 30])
            waits.clear()
            answers[:] = [TimeoutError(), b'ok']
            self.assertEqual(fetch.patient(ask, 'https://x.org', waits.append), b'ok')
            for codes, tried in (([404], 0), ([504] * 4, 3), ([ConnectionResetError()] * 4, 3)):
                waits.clear()
                answers[:] = codes
                with self.assertRaises(SystemExit):
                    fetch.patient(ask, 'https://x.org', waits.append)
                self.assertEqual(len(waits), tried)


class Reply(io.BytesIO):
    def __init__(self, body, length):
        super().__init__(body)
        self.headers = {'Content-Length': length}


class Merge(unittest.TestCase):
    def run_tool(self, folder, outlines, osm):
        with gzip.open(os.path.join(folder, 'microsoft-033110103.csv.gz'), 'wt', encoding='utf8') as fh:
            fh.write('\n'.join(outlines))
        with open(os.path.join(folder, fetch.OSM_FILE), 'w', encoding='utf8') as fh:
            fh.write(osm.text())
        text = io.StringIO()
        with redirect_stdout(text):
            merge.main(['merge.py', folder, 'try', *map(str, BOX)])
        ds = ogr.Open(os.path.join(folder, 'try.gpkg'))
        rows = {n: [f.items() for f in ds.GetLayerByName(n)] for n in ('buildings', 'removed')}
        return rows, text.getvalue()

    def test_whole_tool(self):
        outlines = [
            ms(ring(2, 1, 10, 10)),  # the first OSM house, shifted: removed
            ms(ring(100, 0, 10, 10), 6.5),  # new, with a height
            ms(ring(101, 1, 8, 8)),  # repeated inside the one before: removed
            ms(ring(209, 0, 10, 10)),  # touches an OSM house by a tenth: added, to check
            ms(ring(300, 0, 60, 10)),  # a row of six houses of which OSM has one: added, to check
            ms(ring(5000, 0, 10, 10)),  # outside the box
            'not json', ms([[0, 0]]), ms([[LON, LAT], [LON, LAT], [LON, LAT], [LON, LAT]]), '',
        ]
        osm = Osm()
        osm.way(ring(0, 0, 10, 10), building='yes', height='7 m')
        osm.way(ring(200, 0, 10, 10), building='house')
        osm.way(ring(300, 0, 10, 10), building='yes')
        osm.way(ring(400, 0, 10, 10), building='no')
        osm.way(ring(420, 0, 10, 10), landuse='forest')
        osm.way(ring(5000, 0, 10, 10), building='yes')
        osm.relation([(osm.way(ring(500, 0, 30, 30)), 'outer'), (osm.way(ring(510, 10, 10, 10)), 'inner')], building='church')
        with tempfile.TemporaryDirectory() as folder:
            rows, text = self.run_tool(folder, outlines, osm)
            size = os.path.getsize(os.path.join(folder, 'try.geojson.gz'))
        added = [r for r in rows['buildings'] if r['src'] == 'microsoft']
        self.assertEqual((len(rows['buildings']), len(added)), (7, 3))
        self.assertEqual(sorted(r['why'] for r in rows['removed']), ['repeated in Microsoft', 'same as OpenStreetMap'])
        self.assertEqual(sorted((round(r['area_m2'], -1), r['check'], r['height']) for r in added), [(100, 0, 6.5), (100, 1, None), (600, 1, None)])
        self.assertTrue(all(r['sample'] == 1 for r in added))
        church = next(r for r in rows['buildings'] if r['kind'] == 'church')
        self.assertAlmostEqual(church['area_m2'], 800, delta=8)
        self.assertEqual([r['height'] for r in rows['buildings'] if r['height'] and r['src'] == 'osm'], [7.0])
        self.assertIn('Microsoft 2, OpenStreetMap 0, LiDAR 0', text)
        self.assertGreater(size, 100)

    def test_lidar(self):
        def write(folder, code=merge.PLANE):
            ds = ogr.GetDriverByName('GPKG').CreateDataSource(os.path.join(folder, merge.LIDAR_FILE))
            layer = ds.CreateLayer(merge.LIDAR_LAYER, merge.reference(code), ogr.wkbMultiPolygon)
            shapes = [ring(0, 0, 20, 10), ring(300, 0, 8, 8), ring(400, 0, 40, 10), ring(9000, 0, 9, 9)]
            for g in merge.reproject([shapely.Polygon(r) for r in shapes], 4326, merge.PLANE):
                f = ogr.Feature(layer.GetLayerDefn())
                f.SetGeometry(ogr.ForceToMultiPolygon(ogr.CreateGeometryFromWkb(shapely.to_wkb(g))))
                layer.CreateFeature(f)
        osm = Osm()
        osm.way(ring(0, 0, 10, 10), building='house')
        # one half of a pair that LiDAR joins; a house that LiDAR misses; a quarter of a long LiDAR shape
        outlines = [ms(ring(10.5, 0, 9.5, 10)), ms(ring(100, 0, 10, 10)), ms(ring(400, 0, 10, 10))]
        with tempfile.TemporaryDirectory() as folder:
            write(folder)
            rows, text = self.run_tool(folder, outlines, osm)
        got = sorted((r['src'], round(r['area_m2']), round(r['lidar'], 1)) for r in rows['buildings'])
        self.assertEqual(got, [('lidar', 64, 1.0), ('lidar', 295, 1.0), ('microsoft', 95, 1.0), ('microsoft', 100, 0.0), ('microsoft', 100, 1.0), ('osm', 100, 1.0)])
        self.assertEqual([(r['src'], r['check']) for r in rows['buildings'] if r['part']], [('lidar', 0)])
        self.assertIn('LiDAR: 1; Microsoft: 0', text)
        with tempfile.TemporaryDirectory() as folder, self.assertRaises(SystemExit):
            write(folder, 4326)
            self.run_tool(folder, outlines, osm)

    def test_parts_are_not_lost(self):
        """An outline over three roofs of which OpenStreetMap has one: the rest stays. A shifted copy leaves nothing."""
        osm = Osm()
        osm.way(ring(0, 0, 15, 10), building='house')
        osm.way(ring(100, 0, 10, 10), building='yes', amenity='parking')
        with tempfile.TemporaryDirectory() as folder:
            rows, _ = self.run_tool(folder, [ms(ring(0, 0, 40, 10)), ms(ring(103, 2, 10, 10))], osm)
        got = [(r['src'], round(r['area_m2']), r['part'], r['check']) for r in rows['buildings'] if r['src'] != 'osm']
        self.assertEqual(got, [('microsoft', 245, 1, 1)])
        self.assertEqual(len(rows['removed']), 2)
        self.assertEqual(sorted(r['kind'] for r in rows['buildings'] if r['src'] == 'osm'), ['house', 'parking'])

    def test_doubt(self):
        """Shapes on a cemetery or a road are kept and marked, those of OpenStreetMap and those beside them are not."""
        osm = Osm()
        osm.way(ring(0, 0, 60, 60), landuse='cemetery')
        osm.way(ring(5, 5, 10, 10), building='chapel')
        osm.way([[LON + 200 * MX, LAT], [LON + 260 * MX, LAT]], highway='residential')
        outlines = [ms(ring(30, 30, 10, 10)), ms(ring(56, 0, 10, 10)), ms(ring(210, -2.5, 30, 5)), ms(ring(210, 3.5, 10, 10))]
        with tempfile.TemporaryDirectory() as folder:
            rows, text = self.run_tool(folder, outlines, osm)
        self.assertEqual(len(rows['buildings']), 5)
        self.assertEqual(sorted((round(r['area_m2']), r['doubt']) for r in rows['buildings'] if r['doubt']), [(100, 'cemetery'), (150, 'road')])
        self.assertIn('cemetery: 1, road: 1', text)

    def test_verdicts_are_kept(self):
        osm = Osm()
        osm.way(ring(0, 0, 9, 9), building='yes')
        with tempfile.TemporaryDirectory() as folder:
            self.run_tool(folder, [], osm)
            self.run_tool(folder, [], osm)  # no verdict yet: may be replaced
            ds = ogr.Open(os.path.join(folder, 'try.gpkg'), 1)
            layer = ds.GetLayerByName('buildings')
            f = layer.GetNextFeature()
            f.SetField('verdict', 'ok')
            layer.SetFeature(f)
            del f, layer, ds
            with self.assertRaises(SystemExit):
                self.run_tool(folder, [], osm)

    def test_one_source_empty(self):
        one, none = Osm(), Osm()
        one.way(ring(0, 0, 9, 9), building='yes')
        none.way(ring(0, 0, 9, 9), landuse='forest')
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(len(self.run_tool(folder, [ms(ring(0, 0, 9, 9))], none)[0]['buildings']), 1)
            self.assertEqual(len(self.run_tool(folder, [], one)[0]['buildings']), 1)
            with self.assertRaises(SystemExit):
                self.run_tool(folder, [], none)

    def test_missing_files(self):
        with tempfile.TemporaryDirectory() as folder, self.assertRaises(SystemExit):
            merge.main(['merge.py', folder, 'try', *map(str, BOX)])


class Exact(unittest.TestCase):
    def test_broken_outline(self):
        """A part drawn inside another counts once, and nothing is lost."""
        nested = shapely.MultiPolygon([shapely.box(0, 0, 10, 10), shapely.box(2, 2, 4, 4), shapely.box(20, 0, 25, 5)])
        self.assertFalse(nested.is_valid)
        self.assertTrue(merge.whole(nested).is_valid)
        self.assertAlmostEqual(merge.whole(nested).area, 125)
        fine = shapely.box(0, 0, 1, 1)
        self.assertIs(merge.whole(fine), fine)

    def test_second_try(self):
        """A cut that the exact calculation refuses is done again on a 1 cm grid; other errors stay errors."""
        a, b, asked = shapely.box(0, 0, 10, 10), shapely.box(5, 0, 15, 10), []

        def fussy(x, y, grid_size=None):
            asked.append(grid_size)
            if grid_size is None:
                raise shapely.errors.GEOSException('TopologyException')
            return shapely.difference(x, y, grid_size=grid_size)
        self.assertAlmostEqual(merge.exact(fussy, a, b).area, 50)
        self.assertEqual(asked, [None, 0.01])
        self.assertAlmostEqual(merge.exact(shapely.union_all, [a, b]).area, 150)
        with self.assertRaises(TypeError):
            merge.exact(shapely.difference, a, 'x')


if __name__ == '__main__':
    unittest.main()
