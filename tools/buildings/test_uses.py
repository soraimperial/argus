"""Tests with made-up places: python tools/buildings/test_uses.py (conda environment gis_env)."""
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout

import fetch_uses
import uses
from osgeo import ogr
from test_buildings import BOX, LAT, LON, MX, MY, Merge, Osm, ms, ring

AREA = list(BOX)


def point(x, y):
    return {'type': 'Point', 'coordinates': [LON + x * MX, LAT + y * MY]}


def outline(*r):
    return {'type': 'Polygon', 'coordinates': [ring(*r)]}


def place(use, name, geometry, capacity=None, src='schools', **more):
    return {'use': use, 'name': name, 'capacity': capacity, 'src': src, 'geometry': geometry, **more}


class Uses(unittest.TestCase):
    def run_uses(self, outlines, osm, places):
        with tempfile.TemporaryDirectory() as folder:
            Merge().run_tool(folder, outlines, osm)
            with open(os.path.join(folder, 'try-places.json'), 'w', encoding='utf8') as fh:
                json.dump({'places': places}, fh)
            with redirect_stdout(io.StringIO()):
                uses.main(['uses.py', folder, 'try', 'try'])
            ds = ogr.Open(os.path.join(folder, 'try-uses.gpkg'))
            rows = [[f.items() for f in ds.GetLayerByName(n)] for n in ('buildings', 'places')]
            del ds
        return rows

    def test_whole_tool(self):
        osm = Osm()
        osm.way(ring(0, 0, 10, 10), building='yes')  # school point inside
        osm.way(ring(50, 0, 10, 10), building='yes')  # lodging points 5 m and 30 m away
        osm.way(ring(100, 0, 60, 60), amenity='school', name='Plot')
        osm.way(ring(110, 10, 10, 10), building='yes')
        osm.way(ring(130, 10, 10, 10), building='chapel')  # keeps its own use inside the plot
        osm.way(ring(200, 0, 10, 10), building='house')
        osm.way(ring(300, 0, 10, 10), building='yes', amenity='nursing_home', name='Lar')
        osm.way(ring(400, 0, 10, 10), building='yes')
        places = [
            place('school', 'Escola', point(5, 5)), place('lodging', 'Flat in the school', point(6, 6), 7, 'local lodging', postcode='1'),
            place('lodging', 'A', point(65, 5), 4, 'local lodging', postcode='1'), place('lodging', 'B', point(65, 6), 6, 'local lodging', postcode='1'),
            place('lodging', 'Far', point(80, 12), 9, 'local lodging', postcode='1'),
            place('lodging', 'X', point(405, 5), 5, 'local lodging', postcode='1'), place('lodging', 'Y', point(405, 5), 5, 'local lodging', postcode='2'),
            place('lodging', 'Symbol', outline(204, 4, 2, 2), 8, 'hotels'),
        ]
        buildings, points = self.run_uses([ms(ring(600, 0, 10, 10))], osm, places)
        self.assertEqual({(b['use'], b['name'], b['capacity'], b['use_how']) for b in buildings if b['use']},
                         {('school', 'Escola', None, 'inside'), ('lodging', 'A', 10, 'nearest'), ('school', 'Plot', None, 'plot'),
                          ('worship', None, None, 'outline'), ('lodging', 'Symbol', 8, 'inside'), ('care home', 'Lar', None, 'outline')})
        self.assertEqual(sum(b['use'] is None for b in buildings), 2)
        self.assertEqual({p['name']: p['how'] for p in points if p['name'] in ('Far', 'X', 'Y')}, {'Far': 'none', 'X': 'unreliable', 'Y': 'unreliable'})

    def test_tags(self):
        self.assertEqual(uses.use_of({'amenity': 'social_facility', 'social_facility': 'nursing_home'}), 'care home')
        self.assertEqual(uses.use_of({'shop': 'bakery'}), 'shop')
        self.assertIsNone(uses.use_of({'building': 'yes', 'amenity': 'bench'}))
        self.assertEqual(uses.other_tags('"a"=>"b","name"=>"say \\"hi\\""')['a'], 'b')

    def test_missing_or_bad_files(self):
        with tempfile.TemporaryDirectory() as folder:
            for args in (['uses.py', folder, 'try', 'try'], ['uses.py', folder, '../x', 'try'], ['uses.py']):
                with self.assertRaises(SystemExit):
                    uses.main(args)
            path = os.path.join(folder, 'bad.json')
            for bad in ({}, {'places': [{'use': 'castle', 'geometry': point(0, 0)}]}):
                with open(path, 'w', encoding='utf8') as fh:
                    json.dump(bad, fh)
                with self.assertRaises(SystemExit):
                    uses.read_official(path)


class Lists(unittest.TestCase):
    def test_pages(self):
        rows = [{'properties': {'OBJECTID': i}, 'geometry': point(0, 0)} for i in range(5)]
        asked = []

        def get(url):
            asked.append(url)
            start = int(url.split('resultOffset=')[1].split('&')[0])
            return {'features': rows[start:start + 2]}
        self.assertEqual(len(list(fetch_uses.pages('https://x.org/0', AREA, get, 0))), 5)
        self.assertEqual(len(asked), 4)
        list(fetch_uses.pages('https://x.org/0', AREA, get, 0, **fetch_uses.LARGE['local lodging']))
        self.assertIn('outFields=OBJECTID%2CNrUtentes%2CCodigoPostal&', asked[-1])
        self.assertIn('resultRecordCount=10000&', asked[-1])
        with self.assertRaises(SystemExit):
            list(fetch_uses.pages('https://x.org/0', AREA, lambda _: {'error': {'code': 400}}, 0))

    def test_records(self):
        self.assertEqual(fetch_uses.school({'CICLO': 'Pré-escolar', 'NOME': ' Jardim  A '}), {'use': 'kindergarten', 'name': 'Jardim A', 'capacity': None})
        self.assertEqual(fetch_uses.hotel({'TipologiaET': 'ParqueCampismo/Caravanismo', 'NrCampistas': 20})['capacity'], 20)
        self.assertEqual(fetch_uses.lodging({'NrUtentes': -3})['capacity'], None)
        for bad in (None, {}, {'coordinates': []}, {'coordinates': [None, 1]}, {'coordinates': [0, 0]}):
            self.assertFalse(fetch_uses.in_range(bad, AREA))
        self.assertTrue(fetch_uses.in_range(outline(0, 0, 5, 5), AREA))


if __name__ == '__main__':
    unittest.main()
