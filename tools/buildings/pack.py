"""Makes the light file to publish from the result of build.py: corners rounded to 1e-7 degrees (about 1 cm), then zipped.
All shapes and fields are kept. Writes buildings-portugal.gpkg.zip in FOLDER, with the text file CREDITS inside.

    python tools/buildings/pack.py FOLDER CREDITS
"""
import os
import sys
import zipfile

from osgeo import gdal, ogr

NAME = 'buildings-portugal.gpkg'
STEP = '1e-7 deg'

gdal.UseExceptions()


def count(path):
    ds = ogr.Open(path)
    return ds.GetLayerByName('buildings').GetFeatureCount()


def main(argv):
    if len(argv) != 3 or not os.path.isfile(argv[2]):
        raise SystemExit(__doc__)
    source = os.path.join(argv[1], NAME)
    if not os.path.exists(source):
        raise SystemExit(f'{source} is missing: run build.py first')
    light, packed = os.path.join(argv[1], 'light.gpkg'), source + '.zip'
    for old in (light, packed):
        if os.path.exists(old):
            os.remove(old)
    print('rounding the corners', flush=True)
    gdal.VectorTranslate(light, source, options=gdal.VectorTranslateOptions(
        format='GPKG', layers=['buildings'], xyRes=STEP, layerCreationOptions=['DISCARD_COORD_LSB=YES']))
    shapes = count(light)
    if shapes != count(source):
        raise SystemExit('shapes were lost: nothing was made')
    print('zipping', flush=True)
    with zipfile.ZipFile(packed + '.part', 'w', zipfile.ZIP_DEFLATED) as z:
        z.write(argv[2], 'README.md')
        z.write(light, NAME)
    os.replace(packed + '.part', packed)
    os.remove(light)
    print(f'{shapes} shapes, {os.path.getsize(packed) / 1e9:.2f} GB: {os.path.abspath(packed)}')


if __name__ == '__main__':
    main(sys.argv)
