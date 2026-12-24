"""Reads the official lists of schools and tourist lodging and writes NAME-places.json, one record for each place.

The box can be a village or all mainland Portugal (NAME portugal, box -9.6 36.9 -6.1 42.2). The services answer in pages; nothing needs a key.

    python tools/buildings/fetch_uses.py FOLDER NAME WEST SOUTH EAST NORTH
    python tools/buildings/fetch_uses.py sources/buildings loriga -7.73 40.28 -7.64 40.36
"""
import json
import math
import os
import re
import sys
import time
import urllib.parse
import urllib.request

import fetch

TOURISM = 'https://geo.turismodeportugal.pt/server/rest/services/TDP/'
LISTS = {
    'schools': 'https://services-eu1.arcgis.com/pXkWEYl9JkoX4UHe/arcgis/rest/services/RedeEscolar_mapa/FeatureServer/0',
    'hotels': TOURISM + 'OpenData_ETExistentes/MapServer/0',
    'local lodging': TOURISM + 'OpenData_AL/MapServer/6',
}
PAGE = 1000
# The lodging service drops some connections: fewer, larger pages, with only the columns that are used (no names or addresses).
LARGE = {'local lodging': {'fields': 'OBJECTID,NrUtentes,CodigoPostal', 'page': 10_000}}
MAX_PAGES = 300
PAUSE = 0.3  # seconds between pages


def text(value, longest=150):
    return re.sub(r'\s+', ' ', value).strip()[:longest] or None if isinstance(value, str) else None


def whole(value):
    return int(value) if isinstance(value, (int, float)) and math.isfinite(value) and 0 < value < 100_000 else 0


def school(p):
    level, kind = text(p.get('CICLO')) or '', text(p.get('TIPOLOGIA')) or ''
    small = kind == 'Jardim de Infância' or level == 'Pré-escolar'
    return {'use': 'kindergarten' if small else 'school', 'name': text(p.get('NOME')), 'capacity': None}


def hotel(p):
    campers = whole(p.get('NrCampistas'))
    camp = 'Campismo' in (text(p.get('TipologiaET')) or '')
    return {'use': 'camp site' if camp else 'lodging', 'name': text(p.get('Denominacao')), 'capacity': whole(p.get('NrCamasFixas')) + campers or None}


def lodging(p):
    """Without the name: many are homes, and the name can be that of a person."""
    return {'use': 'lodging', 'name': None, 'capacity': whole(p.get('NrUtentes')) or None, 'postcode': text(p.get('CodigoPostal'))}


READ = {'schools': school, 'hotels': hotel, 'local lodging': lodging}


def in_range(geometry, area):
    """True when every corner is a number near the box."""
    def corners(c):
        if c and isinstance(c[0], (int, float)):
            yield c
        else:
            for part in c:
                yield from corners(part)
    try:
        found = list(corners(geometry['coordinates']))
        return bool(found) and all(area[0] - 1 < x < area[2] + 1 and area[1] - 1 < y < area[3] + 1 for x, y, *_ in found)
    except (TypeError, ValueError, KeyError, IndexError):
        return False


def ask(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=fetch.AGENT), timeout=60) as reply:
        return json.loads(reply.read(50_000_000))


def pages(url, area, get=ask, pause=PAUSE, number='OBJECTID', fields='*', page=PAGE):
    query = {'where': '1=1', 'geometry': ','.join(map(str, area)), 'geometryType': 'esriGeometryEnvelope', 'inSR': 4326, 'outSR': 4326,
             'spatialRel': 'esriSpatialRelIntersects', 'outFields': fields, 'orderByFields': number, 'resultRecordCount': page, 'f': 'geojson'}
    seen = set()
    for n in range(MAX_PAGES):
        reply = fetch.patient(get, f'{url}/query?{urllib.parse.urlencode({**query, "resultOffset": len(seen)})}')
        rows = reply.get('features') if isinstance(reply, dict) else None
        if not isinstance(rows, list):
            raise SystemExit(f'unexpected answer from {urllib.parse.urlparse(url).hostname}: {str(reply)[:200]}')
        fresh = [r for r in rows if r['properties'][number] not in seen]
        if not fresh:
            return
        yield from fresh
        seen.update(r['properties'][number] for r in fresh)
        time.sleep(pause)
    raise SystemExit('the list is longer than expected')


def collect(area, get=ask, pause=PAUSE):
    found, bad = [], {}
    for source, url in LISTS.items():
        count = bad[source] = 0
        for row in pages(url, area, get, pause, **LARGE.get(source, {})):
            if in_range(row.get('geometry'), area):
                found.append({**READ[source](row['properties']), 'src': source, 'geometry': row['geometry']})
                count += 1
            else:
                bad[source] += 1
        print(f'{source:15s} {count:7d}   without a usable position: {bad[source]}', flush=True)
    return found


def main(argv):
    if len(argv) != 7:
        raise SystemExit(__doc__)
    folder, name, area = argv[1], argv[2], fetch.read_box(argv[3:7])
    if not re.fullmatch(r'[a-z0-9-]+', name):
        raise SystemExit('the name may have small letters, digits and hyphens only')
    places = collect(area)
    path = os.path.join(folder, f'{name}-places.json')
    with open(path, 'w', encoding='utf8') as fh:
        json.dump({'read': time.strftime('%Y-%m-%d'), 'box': area, 'places': places}, fh, ensure_ascii=False)
    print(f'{os.path.getsize(path) / 1e6:.1f} MB   {path}')


if __name__ == '__main__':
    main(sys.argv)
