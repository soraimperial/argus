"""Tests of tiles.py on small made-up maps. Run from the repository folder: python -m unittest discover tools/fuel-map"""
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest

import numpy as np
from osgeo import gdal

sys.path.insert(0, os.path.dirname(__file__))
import tiles  # noqa: E402


def layer(array, kind=gdal.GDT_Int16):
    ds = gdal.GetDriverByName('MEM').Create('', array.shape[1], array.shape[0], 1, kind)
    ds.SetGeoTransform((455455, 25, 0, 4667237, 0, -25))
    ds.WriteArray(array)
    return ds


class Numbers(unittest.TestCase):
    def test_the_rarest_step_goes_and_the_fuel_stays(self):
        kind = lambda cover, fuel, step: (cover * 256 + fuel) * tiles.STEPS + step  # noqa: E731
        total = {kind(5121, 227, 1): 90, kind(5121, 227, 3): 2, kind(5121, 234, 3): 1, kind(1111, 98, 1): 50}
        order, numbers = tiles.number_kinds(total, 3)
        self.assertEqual(len(order), 3)
        self.assertEqual(numbers[kind(5121, 227, 3)], numbers[kind(5121, 227, 1)])
        for k, n in numbers.items():
            self.assertEqual(order[n - 1] // tiles.STEPS, k // tiles.STEPS)
        with self.assertRaises(RuntimeError):
            tiles.number_kinds(total, 2)

    def test_burnt_pine_never_gets_its_trees_back(self):
        kind = lambda step: (5121 * 256 + 233) * tiles.STEPS + step  # noqa: E731
        with self.assertRaises(RuntimeError):
            tiles.number_kinds({kind(7): 9, kind(70): 1}, 1)

    def test_bare(self):
        value = lambda cover, step: tiles.value((cover * 256 + 235) * tiles.STEPS + step).get('bare')  # noqa: E731
        for cover, step in ((5121, 4), (5122, 4), (5123, 4), (5121, 70)):
            self.assertIs(value(cover, step), True)
        for cover, step in ((5121, 7), (5121, 1), (5121, 3), (5116, 4), (5116, 6), (6111, 4), (5111, 4)):
            self.assertIsNone(value(cover, step))

    def test_meaning(self):
        self.assertEqual(tiles.value((5121 * 256 + 234) * 256 + 3), {'cover': '5.1.2.1', 'fuel': 234, 'step': 3})
        self.assertIsNone(tiles.value((1111 * 256 + 98) * 256 + 1)['fuel'])


class Whole(unittest.TestCase):
    def make(self, folder, change=False):
        rng = np.random.default_rng(4)
        cover = rng.choice([1111, 5121, 6111], (700, 1100)).astype(np.int16)
        fuel = np.select([cover == 1111, cover == 5121], [98, rng.choice([227, 234], cover.shape)], 233).astype(np.int16)
        step = rng.integers(1, 4, cover.shape).astype(np.int16)
        cover[:512, 512:1024] = 0  # sea: the square is not written
        fuel[600:, :] = 0  # no fuel known: outside
        if change:
            fuel[0, 0] = 227 if fuel[0, 0] != 227 else 234
        with contextlib.redirect_stdout(io.StringIO()):
            about = tiles.write([layer(a) for a in (cover, fuel, step)], '2027-01-01', folder, 2025)
        return cover, fuel, step, about

    def test_squares_give_back_the_map(self):
        with tempfile.TemporaryDirectory() as folder:
            cover, fuel, step, about = self.make(folder)
            with open(f'{folder}/index.json', encoding='utf-8') as handle:
                self.assertEqual(json.load(handle), about)
            self.assertEqual(about['files'], ['0-0', '0-2', '1-0', '1-1', '1-2'])
            self.assertEqual(sorted(os.listdir(f"{folder}/{about['folder']}")), [f'{n}.png' for n in about['files']])
            back = np.zeros((1024, 1536), np.uint8)
            for name in about['files']:
                r, c = map(int, name.split('-'))
                a = gdal.Open(f"{folder}/{about['folder']}/{name}.png").ReadAsArray()
                self.assertEqual(a.shape, (512, 512))
                back[r * 512:r * 512 + 512, c * 512:c * 512 + 512] = a
            self.assertFalse(back[700:].any() or back[:, 1100:].any())
            known = (cover > 0) & (fuel > 0)
            np.testing.assert_array_equal(back[:700, :1100] > 0, known)
            for y, x in np.argwhere(known)[::997]:
                v = about['values'][back[y, x]]
                self.assertEqual((v['cover'].replace('.', ''), v['fuel'] or 98, v['step']), (str(cover[y, x]), fuel[y, x], step[y, x]))

    def test_another_map_goes_to_another_folder(self):
        with tempfile.TemporaryDirectory() as folder:
            first, again, other = (self.make(folder, c)[3]['folder'] for c in (False, False, True))
            self.assertEqual(first, again)
            self.assertNotEqual(first, other)


if __name__ == '__main__':
    unittest.main()
