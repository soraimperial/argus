"""Tests of the rules in build.py on small made-up grids.

Run from the repository folder: python -m unittest discover tools/fuel-map
"""
import datetime
import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import build  # noqa: E402

DATE = datetime.date(2027, 1, 1)


def run(cover, trees=50, irrigated=0, shrubs=1, since=0, interval=50, signs=(0, 0), table=None):
    """One cell through the rules. signs = (height maps, % of shrubs in the yearly map or 255)."""
    a = [np.array([[v]]) for v in (cover, trees, irrigated, shrubs, since)]
    found = None if signs is None else build.shrub_signs(np.array([[signs[0]]]), np.array([[signs[1]]]))
    fuel, step = build.fumod(*a, np.array([[float(interval)]]), table or build.page_table(), found)
    return int(fuel[0, 0]), int(step[0, 0])


class ClassTable(unittest.TestCase):
    def test_page_table(self):
        self.assertEqual(run(3111)[0], 232)
        self.assertEqual(run(3121)[0], 231)
        self.assertEqual(run(1111)[0], build.NO_FUEL)
        self.assertEqual(run(0)[0], 0)

    def test_unknown_class_is_refused(self):
        with self.assertRaises(StopIteration):
            run(9999)


class Oaks(unittest.TestCase):
    def test_height_maps_decide_first(self):
        self.assertEqual(run(4211, trees=20, signs=(build.FEW, 90)), (232, build.STEP_MEASURED))
        self.assertEqual(run(4212, trees=20, signs=(build.SHRUBS, 0)), (234, build.STEP_MEASURED))

    def test_yearly_map_where_not_measured(self):
        self.assertEqual(run(4211, trees=20, signs=(0, build.COSC_LIMIT)), (234, build.STEP_COSC))
        self.assertEqual(run(4211, trees=20, signs=(0, build.COSC_LIMIT - 1)), (232, build.STEP_COSC))

    def test_nothing_known(self):
        self.assertEqual(run(4211, trees=20, signs=(0, 255)), (232, 1))
        self.assertEqual(run(5111, trees=20, signs=(0, 255)), (234, 3))

    def test_forest_without_signs_keeps_the_rule_of_the_article(self):
        self.assertEqual(run(5111, trees=5, signs=(build.FEW, 0)), (232, 3))
        self.assertEqual(run(5111, trees=60, signs=(build.FEW, 0)), (222, 1))

    def test_dense_and_mediterranean(self):
        self.assertEqual(run(4211, trees=40, signs=(build.SHRUBS, 0))[0], 222)
        self.assertEqual(run(4211, trees=20, shrubs=2, signs=(build.SHRUBS, 0))[0], 237)

    def test_only_cork_and_holm_oak(self):
        for cover in (4111, 4213, 4221, 3111):
            self.assertEqual(run(cover, trees=20, signs=(build.SHRUBS, 90))[0], 232)

    def test_fire_comes_after(self):
        self.assertEqual(run(4211, trees=20, since=1, signs=(build.SHRUBS, 0)), (build.NO_FUEL, 4))
        self.assertEqual(run(4211, trees=20, since=3, signs=(build.FEW, 0)), (235, 4))


class Irrigation(unittest.TestCase):
    def test_only_temporary_crops_in_argus(self):
        self.assertEqual(run(2111, irrigated=13)[0], build.NO_FUEL)
        self.assertEqual(run(4211, irrigated=13)[0], 232)
        self.assertEqual(run(4211, irrigated=13, signs=None, table=build.STRICT)[0], build.NO_FUEL)


class FireAge(unittest.TestCase):
    def age(self, *fire):
        return int(build.years_completed(DATE)[build.day_number(datetime.date(*fire))])

    def test_birthdays(self):
        self.assertEqual(self.age(2026, 1, 2), 1)  # 364 days: does not burn
        self.assertEqual(self.age(2026, 1, 1), 2)  # one year: burns
        self.assertEqual(self.age(2025, 8, 15), 2)
        self.assertEqual(self.age(2024, 8, 15), 2)
        self.assertEqual(self.age(2017, 6, 17), 9)
        self.assertEqual(self.age(2016, 8, 8), 10)
        self.assertEqual(int(build.years_completed(DATE)[0]), 0)

    def test_day_of_a_fire(self):
        self.assertEqual(build.fire_day({'Ano': 1990}), build.day_number(datetime.date(1990, 8, 1)))
        self.assertEqual(build.fire_day({'Ano': 2017, 'DH_Inicio': None}), build.day_number(datetime.date(2017, 8, 1)))
        self.assertEqual(build.fire_day({'Ano': 2017, 'DH_Inicio': '2017-10-15T05:00:00Z'}), build.day_number(datetime.date(2017, 10, 15)))

    def test_pine_after_ten_years(self):
        self.assertEqual(run(5121, since=9)[0], 233)
        self.assertEqual(run(5121, since=10, interval=25)[0], 4)
        self.assertEqual(run(5121, since=10, interval=12)[0], 233)


class BurntFarmland(unittest.TestCase):
    def test_young_burnt_pine_is_marked_in_argus_only(self):
        for since, step in ((5, 4), (6, build.STEP_YOUNG_PINE), (9, build.STEP_YOUNG_PINE), (10, 7), (30, 7)):
            self.assertEqual(run(build.MARITIME, since=since, interval=8)[1], step)
        self.assertEqual(run(build.MARITIME, since=7), (233, build.STEP_YOUNG_PINE))
        self.assertEqual(run(build.MARITIME, since=7, signs=None), (233, 7))
        for cover in (build.STONE, 5123, build.EUCALYPT, 5111):
            self.assertNotEqual(run(cover, since=7)[1], build.STEP_YOUNG_PINE)

    def test_low_grass_again_after_one_year(self):
        for cover in (2111, 2211, 2231, 2311, 3111, 3121):
            self.assertEqual(run(cover, since=1), (build.NO_FUEL, 4))
            for since in (2, 3, 4, 5):
                self.assertEqual(run(cover, since=since), (232, 4))
        self.assertEqual(run(3121, since=6), (231, 1))  # natural pasture: tall grass again

    def test_land_that_does_not_burn_stays_so(self):
        self.assertEqual(run(2112, since=3)[0], build.NO_FUEL)
        self.assertEqual(run(2111, irrigated=13, since=3)[0], build.NO_FUEL)

    def test_the_article_and_other_land_keep_the_shrubs(self):
        self.assertEqual(run(2111, since=3, signs=None, table=build.STRICT)[0], 235)
        self.assertEqual(run(4111, since=3)[0], 235)


if __name__ == '__main__':
    unittest.main()
