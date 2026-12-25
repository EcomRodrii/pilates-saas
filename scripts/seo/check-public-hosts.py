#!/usr/bin/env python3
"""Read-only HTTP evidence, without cookies/auth. Not verified crawler-IP access.

Uses the existing SEO HTML checker. Public marketing paths only; admin panel
routes are never requested. Accepts another base for an authorized staging host.
"""
import argparse
import datetime
import importlib.util
import json
from pathlib import Path
import sys
import urllib.error
import urllib.parse
import urllib.request

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('seo_checker', ROOT / '.agents/skills/tentare-seo-growth/scripts/check_seo.py')
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)
PUBLIC_PATHS = ['/', '/funcionalidades', '/funcionalidades/bonos-y-membresias', '/funcionalidades/plazas-fijas', '/sobre-tentare', '/precios', '/soluciones', '/soluciones/estudio-de-pilates-reformer', '/soluciones/estudio-de-yoga', '/soluciones/estudio-de-barre', '/soluciones/programa-de-gestion-para-estudio-de-pilates', '/comparativa', '/recursos', '/recursos/mejor-software-para-estudios-de-pilates', '/robots.txt', '/sitemap.xml']
ADMIN_PATHS = ['/', '/precios', '/soluciones/estudio-de-pilates-reformer', '/robots.txt', '/sitemap.xml']
AGENTS = ['TentareSEOCheck/1.0', 'Googlebot', 'bingbot', 'OAI-SearchBot']


def probe(url, agent):
    # No redirect following: capture each public signal explicitly. In particular,
    # the admin root may link to login, but this probe does not enter the panel.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None
    opener = urllib.request.build_opener(NoRedirect())
    req = urllib.request.Request(url, headers={'User-Agent': agent})
    row = {'url': url, 'userAgent': agent, 'at': datetime.datetime.now(datetime.timezone.utc).isoformat()}
    try:
        try:
            response = opener.open(req, timeout=20)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            body = response.read(8_000_001)
            if len(body) > 8_000_000:
                raise ValueError('Inspection limited to 8 MB')
            row.update(status=response.status, contentType=response.headers.get('Content-Type'), location=response.headers.get('Location'), xRobotsTag=response.headers.get('X-Robots-Tag'), transportBlock=response.headers.get('X-Mitmproxy-Blocked-Reason'))
            source = body.decode('utf-8', errors='replace')
            if 'text/html' in (row['contentType'] or '') and response.status == 200:
                d = checker.Document(source)
                row.update(title=d.titles, canonical=d.canonicals, robots=d.meta['robots'], h1Count=d.h1)
            elif url.endswith('/robots.txt') and response.status == 200:
                row['robotsText'] = source
                row['publicPathsAllowedByGenericGroup'] = {p: checker.robot_allowed(source, p) for p in PUBLIC_PATHS}
            elif url.endswith('/sitemap.xml') and response.status == 200:
                import xml.etree.ElementTree as ET
                locations = [x.text for x in ET.fromstring(source).findall('.//{*}loc')]
                # No study/profile identifiers in public evidence.
                row['totalLocations'] = len(locations)
                row['commercialLocations'] = [u for u in locations if urllib.parse.urlsplit(u).path in PUBLIC_PATHS]
    except (OSError, ValueError) as error:
        row['executionError'] = str(error)
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--public-base', default='https://www.tentare.app')
    parser.add_argument('--admin-base', default='https://admin.tentare.app')
    parser.add_argument('--output')
    args = parser.parse_args()
    rows = [probe(args.public_base.rstrip('/') + p, ua) for ua in AGENTS for p in PUBLIC_PATHS]
    rows += [probe(args.admin_base.rstrip('/') + p, AGENTS[0]) for p in ADMIN_PATHS]
    # Origin aliases only for the actual public site, never guessed staging hosts.
    if args.public_base.rstrip('/') == 'https://www.tentare.app':
        rows += [probe(base + '/', AGENTS[0]) for base in ['http://tentare.app', 'http://www.tentare.app', 'https://tentare.app']]
    result = {'method': 'Unauthenticated GET, no cookies, no automatic redirects. User-agent probes do not verify real crawler access. robots is not an access control.', 'results': rows}
    text = json.dumps(result, ensure_ascii=False, indent=2) + '\n'
    if args.output:
        Path(args.output).write_text(text)
    else:
        print(text, end='')
    return 2 if any('executionError' in r for r in rows) else 0


if __name__ == '__main__':
    raise SystemExit(main())
