"""Tests of heights.py on made-up squares in a temporary folder.

Run from the repository folder: python -m unittest discover tools/fuel-map
"""
import contextlib
import io
import os
import sys
import tempfile
import unittest

import numpy as np
from osgeo import gdal

sys.path.insert(0, os.path.dirname(__file__))
import heights  # noqa: E402


def write(path, array, x, y, cell=2):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    ds = gdal.GetDriverByName('GTiff').Create(path, array.shape[1], array.shape[0], 1, gdal.GDT_Float32)
    ds.SetGeoTransform((x, cell, 0, y, 0, -cell))
    ds.GetRasterBand(1).SetNoDataValue(-999)
    ds.GetRasterBand(1).WriteArray(array)


class Rounding(unittest.TestCase):
    def test_limits_give_the_same_answer(self):
        h = np.round(np.random.default_rng(1).uniform(-1, 40, (300, 300)), 3)
        h[0, :8] = 0, 0.25, 0.251, 2, 2.001, 2.5, 5, 5.001
        light = heights.to_light(h, np.zeros_like(h))
        for limit in (0.25, 0.5, 1, 2, 5):
            np.testing.assert_array_equal(light > limit * 100, h > limit)

    def test_step_and_gaps(self):
        h = np.array([[-0.3, 0.01, 2.51, np.nan]])
        self.assertEqual(heights.to_light(h, np.zeros_like(h)).tolist(), [[0, 5, 275, heights.NO_HEIGHT]])


class FreeGround(unittest.TestCase):
    def test_trees_their_edge_and_gaps_in_the_data(self):
        light = np.zeros((7, 7), np.uint16)
        light[1, 1], light[5, 5], light[6, 0] = 800, 60, heights.NO_HEIGHT
        free = heights.free_of_trees(light)
        self.assertEqual(free.sum(), 49 - 9 - 4)
        self.assertTrue(free[5, 5])


class Summary(unittest.TestCase):
    def test_bands(self):
        light = np.zeros((500, 500), np.uint16)
        light[:12, :12] = 800  # the first cell is all trees
        light[250:262, 250:262] = 30  # one cell of low shrubs
        light[499, 499] = heights.NO_HEIGHT
        s = heights.summary(light)
        self.assertEqual(s[:4, 0, 0].tolist(), [100, 100, 32, 0])
        self.assertEqual(s[4, 0, 0], heights.NO_CELL)
        self.assertEqual(s[:, 20, 20].tolist(), [0, 0, 1, 100, 100, 0, 0])
        self.assertEqual(s[:, 10, 10].tolist(), [0, 0, 0, 100, 0, 0, 0])
        self.assertTrue((s[:, 39, 39] == heights.NO_CELL).all())


class WholeRun(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        heights.ORIGINALS, heights.LIGHT = f'{self.folder.name}/country', f'{self.folder.name}/light'
        rng = np.random.default_rng(2)
        self.root = f'{heights.ORIGINALS}/test'
        for number, x, y in (('100200', 5000, 9000), ('101200', 6000, 9000), ('101198', 6000, 7000)):
            ground = rng.uniform(100, 101, (500, 500))
            write(f'{self.root}/MDT-2m/MDT-2m-{number}-06-2024_v01.tif', ground, x, y)
            write(f'{self.root}/MDS-2m/MDS-2m-{number}-06-2024_v01.tif', ground + rng.uniform(0, 12, (500, 500)), x, y)

    def tearDown(self):
        self.folder.cleanup()

    def quiet(self, function, *a):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            function(*a)
        return out.getvalue()

    def files(self):
        return sorted(f for _, _, names in os.walk(self.root) for f in names)

    def test_copy_check_delete(self):
        write(f'{self.root}/MDT-2m/MDT-2m-300300-06-2024_v01.tif', np.zeros((500, 500)), 1000, 1000)  # no partner
        for kind in heights.KINDS:
            write(f'{self.root}/{kind}/{kind}-400400-06-2024_v01.tif', np.zeros((100, 100)), 8000, 9000, cell=10)  # not 2 m
        with open(f'{self.root}/MDS-2m/MDS-2m-500500-06-2024_v01.tif', 'wb') as f:
            f.write(b'half a download')
        with open(f'{self.root}/MDT-2m/MDT-2m-500500-06-2024_v01.tif', 'wb') as f:
            f.write(b'half a download')
        said = self.quiet(heights.shrink, 'test')
        self.assertIn('3 squares of 1 km copied', said)
        self.assertIn('300300', said)
        ds = gdal.Open(f'{heights.LIGHT}/heights-test.tif')
        surface, ground = (heights.open_square(f'{self.root}/{k}/{k}-101198-06-2024_v01.tif')[2] for k in heights.KINDS)
        t = ds.GetGeoTransform()
        np.testing.assert_array_equal(ds.ReadAsArray(int((6000 - t[0]) / 2), int((t[3] - 7000) / 2), 500, 500), heights.to_light(surface, ground))
        self.assertTrue((ds.ReadAsArray(int((5000 - t[0]) / 2), int((t[3] - 8000) / 2), 500, 500) == heights.NO_HEIGHT).all())
        ds = None
        self.assertEqual(len(self.files()), 11)
        self.assertIn('6 original files can be deleted', self.quiet(heights.clean, 'test', False))
        self.assertEqual(len(self.files()), 11)
        touched = f'{self.root}/MDS-2m/MDS-2m-100200-06-2024_v01.tif'
        os.utime(touched, (1, 1))  # changed after the check
        self.quiet(heights.clean, 'test', True)
        left = self.files()
        self.assertEqual(len(left), 6)
        self.assertIn(os.path.basename(touched), left)
        with self.assertRaises(SystemExit):  # never write over a file whose originals are gone
            self.quiet(heights.shrink, 'test')

    def test_squares_cut_at_the_coast(self):
        for kind, height in (('MDT-2m', 10), ('MDS-2m', 13)):  # 100 x 50 pixels, 3.5 m off the west side, ends at the south side
            write(f'{self.root}/{kind}/{kind}-102197-04-2024_v01.tif', np.full((50, 100), height), 7003.5, 6099.5)
        self.assertIn('4 pairs found, all accounted for', self.quiet(heights.shrink, 'test'))
        ds = gdal.Open(f'{heights.LIGHT}/heights-test.tif')
        t = ds.GetGeoTransform()
        square = ds.ReadAsArray(int((7000 - t[0]) / 2), int((t[3] - 7000) / 2), 500, 500)
        rows, columns = np.nonzero(square != heights.NO_HEIGHT)
        self.assertEqual((rows.min(), rows.max(), columns.min(), columns.max()), (450, 499, 2, 101))
        self.assertEqual(square[450, 2], 300)

    def test_coast_squares_halfway_between_two_pixels(self):
        for kind, height in (('MDT-2m', 10), ('MDS-2m', 13)):
            write(f'{self.root}/{kind}/{kind}-102197-04-2024_v01.tif', np.full((197, 384), height), 7233, 6393)  # 1 m over the east side
            write(f'{self.root}/{kind}/{kind}-103197-04-2024_v01.tif', np.full((197, 384), height), 8235, 6500)  # 3 m over: refused
        said = self.quiet(heights.shrink, 'test')
        self.assertIn('4 squares of 1 km copied', said)
        self.assertIn('Could not be read, NOT to delete, download again: 1: 103197', said)
        ds = gdal.Open(f'{heights.LIGHT}/heights-test.tif')
        t = ds.GetGeoTransform()
        square = ds.ReadAsArray(int((7000 - t[0]) / 2), int((t[3] - 7000) / 2), 500, 500)
        rows, columns = np.nonzero(square != heights.NO_HEIGHT)
        self.assertEqual((rows.min(), rows.max(), columns.min(), columns.max()), (303, 499, 116, 499))
        self.assertTrue((square[303:, 116:] == 300).all())

    def test_same_square_twice(self):
        rng = np.random.default_rng(3)
        for kind in heights.KINDS:
            write(f'{self.root}/{kind}/{kind}-100200-09-2025_v01.tif', rng.uniform(0, 9, (500, 500)), 5000, 9000)
        self.assertIn('Copy differs from the original', self.quiet(heights.shrink, 'test'))
        self.assertIn('6 original files can be deleted', self.quiet(heights.clean, 'test', False))

    def test_nothing_checked_nothing_deleted(self):
        with self.assertRaises(SystemExit):
            heights.clean('test', True)
        self.assertEqual(len(self.files()), 6)


if __name__ == '__main__':
    unittest.main()
