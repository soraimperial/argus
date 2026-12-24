"""Downloads the two sources of building outlines: Microsoft's outlines and OpenStreetMap.

Microsoft publishes one packed file per map square (Bing quadkey, zoom 9); every square that touches the box is
downloaded whole. OpenStreetMap comes as Geofabrik's daily file of all Portugal (about 430 MB), the same for any box.
Nothing needs a key. Files that are already there are kept; delete them to download again.

    python tools/buildings/fetch.py FOLDER WEST SOUTH EAST NORTH
    python tools/buildings/fetch.py sources/buildings -7.73 40.28 -7.64 40.36
"""
import csv
import http.client
import io
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

INDEX = 'https://bfppub.blob.core.windows.net/%24web/2026-11-12/dataset-links.csv'
OSM = 'https://download.geofabrik.de/europe/portugal-latest.osm.pbf'
OSM_FILE = 'portugal-latest.osm.pbf'
AGENT = {'User-Agent': 'argus-buildings-tool'}
COUNTRY = 'Portugal'
ZOOM = 9
MAX_BYTES = 1_000_000_000
PIECE = 1 << 20
BUSY = (429, 502, 503, 504)
WAITS = (15, 30, 60)  # seconds before asking a busy service again


def read_box(texts):
    try:
        w, s, e, n = (float(t) for t in texts)
    except ValueError:
        raise SystemExit('the box must be four numbers: west south east north') from None
    if not (-180 <= w < e <= 180 and -85 <= s < n <= 85):
        raise SystemExit('the box must be west south east north, in degrees')
    return w, s, e, n


def tile_of(lon, lat, zoom=ZOOM):
    size = 2 ** zoom
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2
    return min(size - 1, int((lon + 180) / 360 * size)), min(size - 1, int(y * size))


def quadkey(x, y, zoom=ZOOM):
    return ''.join(str(((x >> i) & 1) + 2 * ((y >> i) & 1)) for i in range(zoom - 1, -1, -1))


def quadkeys(box):
    w, s, e, n = box
    x0, y0 = tile_of(w, n)
    x1, y1 = tile_of(e, s)
    return [quadkey(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]


def links(index_text, keys):
    rows = [r for r in csv.DictReader(io.StringIO(index_text)) if r['Location'] == COUNTRY and r['QuadKey'] in keys]
    if not rows:
        raise SystemExit(f'Microsoft lists no file for {COUNTRY} in this box')
    for r in rows:
        host = urllib.parse.urlparse(r['Url'])
        if host.scheme != 'https' or not (host.hostname or '').endswith('.core.windows.net'):
            raise SystemExit(f'unexpected address in the list: {r["Url"]}')
    return [(r['QuadKey'], r['Url']) for r in rows]


def patient(ask, url, sleep=time.sleep):
    """Asks again, with longer and longer waits, while the service says it is busy."""
    host = urllib.parse.urlparse(url).hostname
    for wait in (*WAITS, None):
        try:
            return ask(url)
        except urllib.error.HTTPError as err:
            if err.code not in BUSY or wait is None:
                raise SystemExit(f'{host} answered {err.code}; try again in a few minutes') from None
            print(f'{host} is busy, asking again in {wait} s', flush=True)
            sleep(wait)
        except (OSError, http.client.HTTPException) as err:
            if wait is None:
                raise SystemExit(f'{host} could not be reached: {err}. Run the same command again: what is already there is kept') from None
            print(f'the connection to {host} failed, trying again in {wait} s', flush=True)
            sleep(wait)


def copy(reply, target):
    """Copies an answer piece by piece; a cut or oversized answer is an error."""
    expected, done, told = int(reply.headers.get('Content-Length') or 0), 0, 0
    while piece := reply.read(PIECE):
        target.write(piece)
        done += len(piece)
        if done > MAX_BYTES:
            raise SystemExit('the file is larger than expected')
        if done - told >= 50_000_000:
            told = done
            print(f'   {done / 1e6:.0f} of {expected / 1e6:.0f} MB', flush=True)
    if not done or (expected and done != expected):
        raise SystemExit('the download was cut; run the command again')
    return done


def download(url, target):
    def ask(address):
        target.seek(0)
        target.truncate()
        with urllib.request.urlopen(urllib.request.Request(address, headers=AGENT), timeout=60) as reply:
            return copy(reply, target)
    return patient(ask, url)


def save(path, url):
    if os.path.exists(path):
        print(f'already there  {path}')
        return
    print(f'downloading    {path}', flush=True)
    with open(path + '.part', 'wb') as fh:
        size = download(url, fh)
    os.replace(path + '.part', path)
    print(f'{size / 1e6:6.1f} MB      {path}')


def microsoft_path(folder, key):
    return os.path.join(folder, f'microsoft-{key}.csv.gz')


def main(argv):
    if len(argv) != 6:
        raise SystemExit(__doc__)
    folder, box = argv[1], read_box(argv[2:6])
    os.makedirs(folder, exist_ok=True)
    index = io.BytesIO()
    download(INDEX, index)
    for key, url in links(index.getvalue().decode('utf-8-sig'), set(quadkeys(box))):
        save(microsoft_path(folder, key), url)
    save(os.path.join(folder, OSM_FILE), OSM)
    print('done: now run merge.py')


if __name__ == '__main__':
    main(sys.argv)
