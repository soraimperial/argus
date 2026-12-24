"""Tests with made-up plants: python tools/buildings/test_sites.py (conda environment gis_env)."""
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stdout

import fetch_sites
import shapely
import sites
from osgeo import ogr
from test_buildings import LAT, LON, MX, MY, ring


def shape(*r):
    return {'type': 'Polygon', 'coordinates': [ring(*r)]}


def circle(x, y, r):
    c = shapely.Point(0, 0).buffer(r, quad_segs=16)
    return {'type': 'Polygon', 'coordinates': [[[LON + (x + a) * MX, LAT + (y + b) * MY] for a, b in c.exterior.coords]]}


def cos(kind, geometry):
    return {'kind': kind, 'src': 'cos', 'geometry': geometry}


def dgeg(kind, name, geometry, power=None, operating=True, process=None):
    return {'kind': kind, 'src': 'dgeg', 'process': process or name, 'name': name, 'power': power, 'operating': operating, 'geometry': geometry}


class Sites(unittest.TestCase):
    def test_whole_tool(self):
        rows = [
            cos('solar', shape(0, 0, 300, 200)), cos('solar', shape(1000, 0, 200, 200)), cos('solar', shape(3000, 0, 200, 200)),
            cos('substation', shape(5000, 0, 50, 50)), cos('hydro', shape(0, 0, 300, 200)),
            dgeg('solar', 'One', circle(100, 100, 5), 500), dgeg('solar', 'Two', shape(250, 150, 200, 200), 900),  # both on the first
            dgeg('solar', 'Near', circle(1260, 100, 5), 70),  # 55 m from the second
            dgeg('solar', 'Alone', shape(7000, 0, 90, 300), 40, False), dgeg('solar', 'Small', shape(7500, 0, 20, 60), 9), dgeg('solar', 'Dot', circle(8000, 0, 5)),
            dgeg('wind', 'Farm', circle(100, 100, 10), 2000), dgeg('wind', 'Farm', circle(400, 100, 10), 2000),
        ]
        with tempfile.TemporaryDirectory() as folder:
            with open(os.path.join(folder, 'energy-sources.json'), 'w', encoding='utf8') as fh:
                json.dump({'sites': rows}, fh)
            with redirect_stdout(io.StringIO()):
                sites.main(['sites.py', folder])
            ds = ogr.Open(os.path.join(folder, 'energy-sites.gpkg'))
            got = {n: [f.items() for f in ds.GetLayerByName(n)] for n in ('areas', 'planned', 'points', 'dgeg')}
            del ds
        solar = [(a['src'], a['name'], a['plants'], a['power_kva'], a['operating']) for a in got['areas'] if a['kind'] == 'solar']
        self.assertEqual(solar, [('cos', 'One + Two', 2, None, 1), ('cos', 'Near', 1, 70, 1), ('cos', None, 0, None, None), ('dgeg', 'Small', 1, 9, 1)])
        self.assertEqual([p['name'] for p in got['planned']], ['Alone'])
        self.assertTrue(all(a['name'] is None for a in got['areas'] if a['kind'] in ('hydro', 'substation')))  # kinds are never mixed
        self.assertEqual(sorted(p['name'] for p in got['points']), ['Dot', 'Farm', 'Farm'])
        self.assertEqual({d['name']: d['how'] for d in got['dgeg']}, {'Two': 'on', 'Alone': 'none', 'Small': 'none'})

    def test_power_is_not_guessed(self):
        same = [{'process': 'a', 'name': 'A', 'power': p, 'operating': False} for p in (5, 5)]
        self.assertEqual(sites.plants(same)['power_kva'], 5)
        self.assertIsNone(sites.plants([*same, {**same[0], 'power': 7}])['power_kva'])

    def test_cos_pages(self):
        rows = list(range(250))

        def get(url):
            start = int(url.split('offset=')[1].split('&')[0])
            return {'features': rows[start:start + 100], 'numberMatched': 250}
        self.assertEqual(fetch_sites.cos('1.4.1.2', get, 0), rows)
        for bad in ({}, {'features': [], 'numberMatched': 5}, {'features': [], 'numberMatched': 'x'}):
            with self.assertRaises(SystemExit):
                fetch_sites.cos('1.4.1.2', lambda _, reply=bad: reply, 0)

    def test_missing_file(self):
        with tempfile.TemporaryDirectory() as folder, self.assertRaises(SystemExit):
            sites.main(['sites.py', folder])


if __name__ == '__main__':
    unittest.main()
