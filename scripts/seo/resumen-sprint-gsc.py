#!/usr/bin/env python3
"""Summarize authorized Spanish GSC CSV ZIPs; keep raw exports outside the repo."""
import argparse
import csv
import datetime
import hashlib
import io
import json
from pathlib import Path
import re
import zipfile


def summarize(path):
    with zipfile.ZipFile(path) as archive:
        tables = {name: list(csv.DictReader(io.StringIO(archive.read(name).decode('utf-8-sig')))) for name in archive.namelist() if name.endswith('.csv')}
    filters = {r['Filtrar']: r['Valor'] for r in tables['Filtros.csv']}
    if filters.get('País') != 'España':
        raise ValueError(f'{path.name}: expected an explicit España filter')
    dates = sorted(r['Fecha'] for r in tables['Gráfico.csv'])
    queries = tables['Consultas.csv']
    site_queries = {'tentare', 'tentare app', 'software para pilates', 'software pilates', 'gestión pilates con app', 'gestión pilates', 'software para centros de pilates', 'software para studio de yoga', 'gestión para pilates', 'app estudios de pilates'}
    safe_queries = [r for r in queries if (
        (r['Consultas principales'].lower() in site_queries if 'Página' not in filters else re.search(r'software|app|gesti[oó]|programa|bonos|cuotas|timp|bsport|momence', r['Consultas principales'], re.I))
        and not re.search(r'@|\d{8}', r['Consultas principales'])
    )]
    return {
        'export': path.name,
        'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
        'filters': filters,
        'period': {'start': dates[0], 'end': dates[-1]},
        'totals': tables['Países.csv'],
        'devices': tables['Dispositivos.csv'],
        'queryRowsExported': len(queries),
        'queryRowsRetained': len(safe_queries),
        'queryClicksExported': sum(int(r['Clics']) for r in queries),
        'queries': safe_queries,
        'pages': [r for r in tables['Páginas.csv'] if re.search(r'/recursos/(mejor-software-para-estudios-de-pilates|software-pilates-gratis)$', r['Páginas principales'])],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--site', type=Path, required=True)
    parser.add_argument('--page', type=Path, action='append', required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    site = summarize(args.site)
    pages = [summarize(path) for path in args.page]
    for page in pages:
        if 'Página' not in page['filters'] or page['period'] != site['period']:
            raise ValueError('Each page export needs an exact URL filter and the same period as the site')
    result = {'capturedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'source': 'Authorized Search Console UI CSV exports; Spain, Web (basada en texto). Exact URL filters verified in UI.', 'site': site, 'pageQueries': pages, 'limitations': ['Complete window still ends before the merged changes: no post-change uplift measured.', 'Query tables may omit anonymous/low-volume rows; do not subtract selected branded clicks from site totals.', 'Mean position is not a fixed SERP rank. Shared queries do not establish harmful cannibalization.', 'Site query rows use an explicit commercial whitelist; page rows use relevance/privacy regexes. Unretained rows are not zero demand. No new search-volume or AI-position estimates.']}
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')


if __name__ == '__main__':
    main()
