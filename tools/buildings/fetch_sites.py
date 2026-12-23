"""Reads the energy sites of mainland Portugal from two public services and writes energy-sources.json.

COS 2025 (Direção-Geral do Território, land cover map) gives outlines without names; DGEG gives names, power and licences.

    python tools/buildings/fetch_sites.py FOLDER
"""
import json
import os
import sys
import time

import fetch
from fetch_uses import ask, in_range, pages, text

PORTUGAL = (-9.6, 36.9, -6.1, 42.2)
COS = 'https://ogcapi.dgterritorio.gov.pt/collections/cos2025v1/items'
CLASSES = {'1.4.1.1': 'hydro', '1.4.1.2': 'solar', '1.4.1.3': 'wind', '1.4.1.4': 'other renewable', '1.4.2.1': 'thermal', '1.4.3.1': 'substation'}
DGEG = 'https://servergeo.dgeg.gov.pt/arcgis/rest/services/Visualizadores/'
LAYERS = {'CH': 'hydro', 'CS': 'solar', 'CE': 'wind', 'CT': 'thermal', 'CC': 'thermal'}
PAGE = 100  # the most that the COS service gives at once
PAUSE = 3  # seconds; the COS service refuses quick requests


def cos(kind_code, get=ask, pause=PAUSE):
    found = []
    while True:
        reply = fetch.patient(get, f'{COS}?f=json&limit={PAGE}&offset={len(found)}&cos25v1_n4_c={kind_code}')
        rows, total = reply.get('features'), reply.get('numberMatched')
        if not isinstance(rows, list) or not isinstance(total, int) or total > 20_000:
            raise SystemExit(f'unexpected answer from COS: {str(reply)[:200]}')
        found += rows
        if len(found) >= total:
            return found
        if not rows:
            raise SystemExit(f'COS gave {len(found)} of {total} shapes')
        time.sleep(pause)


def power(p):
    """kVA installed, else kW of the generators."""
    for key in ('potencia_instaladakva', 'potencia_geradorkw'):
        if isinstance(p.get(key), (int, float)) and 0 < p[key] < 1e8:
            return p[key]
    return None


def record(p, kind):
    return {'kind': kind, 'process': str(p.get('processo') or p.get('nome')), 'name': text(p.get('nome')), 'power': power(p),
            'operating': bool(p.get('lic_exploracao')), 'src': 'dgeg'}


def collect(get=ask, pause=PAUSE):
    found = []
    for code, kind in CLASSES.items():
        rows = [r for r in cos(code, get, pause) if in_range(r.get('geometry'), PORTUGAL)]
        found += [{'kind': kind, 'src': 'cos', 'geometry': r['geometry']} for r in rows]
        print(f'COS {code} {kind:16s} {len(rows):6d}', flush=True)
        time.sleep(pause)
    for layer, kind in LAYERS.items():
        rows = [r for r in pages(f'{DGEG}{layer}/MapServer/0', PORTUGAL, get, min(pause, 0.3), 'objectid') if in_range(r.get('geometry'), PORTUGAL)]
        found += [{**record(r['properties'], kind), 'geometry': r['geometry']} for r in rows]
        print(f'DGEG {layer:7s} {kind:16s} {len(rows):6d}', flush=True)
    return found


def main(argv):
    if len(argv) != 2:
        raise SystemExit(__doc__)
    path = os.path.join(argv[1], 'energy-sources.json')
    sites = collect()
    with open(path, 'w', encoding='utf8') as fh:
        json.dump({'read': time.strftime('%Y-%m-%d'), 'sites': sites}, fh, ensure_ascii=False)
    print(f'{os.path.getsize(path) / 1e6:.1f} MB   {path}')


if __name__ == '__main__':
    main(sys.argv)
