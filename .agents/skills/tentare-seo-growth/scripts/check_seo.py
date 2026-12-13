#!/usr/bin/env python3
"""Bounded, read-only SEO checks against server HTML. Python standard library only."""
import argparse
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import defaultdict
from html.parser import HTMLParser


class Document(HTMLParser):
    def __init__(self, source):
        super().__init__(convert_charrefs=True)
        self.meta = defaultdict(list)
        self.canonicals, self.titles, self.schemas = [], [], []
        self.h1 = 0
        self.capture = None
        self.buffer = ''
        self.feed(source)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'meta':
            self.meta[(a.get('name') or a.get('property') or '').lower()].append(a.get('content', ''))
        if tag == 'link' and 'canonical' in (a.get('rel') or '').lower().split():
            self.canonicals.append(a.get('href', ''))
        if tag == 'h1':
            self.h1 += 1
        if tag == 'title' or (tag == 'script' and a.get('type', '').lower() == 'application/ld+json'):
            self.capture, self.buffer = tag, ''

    def handle_data(self, data):
        if self.capture:
            self.buffer += data

    def handle_endtag(self, tag):
        if self.capture == tag:
            (self.titles if tag == 'title' else self.schemas).append(self.buffer.strip())
            self.capture = None


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'TentareSEOCheck/1.0'})
    try:
        response = urllib.request.urlopen(req, timeout=20)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        raw = response.read(8_000_001)
        if len(raw) > 8_000_000:
            raise ValueError('Response exceeds 8 MB inspection limit')
        return response.status, response.url, dict(response.headers.items()), raw.decode('utf-8', errors='replace')


def robot_allowed(text, path):
    """Generic (*) group, longest-match Allow/Disallow, wildcards and terminal $."""
    groups, agents, rules = [], [], []
    for line in text.splitlines() + ['User-agent: __end__']:
        line = line.split('#', 1)[0].strip()
        if ':' not in line:
            continue
        key, value = (part.strip() for part in line.split(':', 1))
        key = key.lower()
        if key == 'user-agent':
            if rules:
                groups.append((agents, rules))
                agents, rules = [], []
            agents.append(value.lower())
        elif key in ('allow', 'disallow') and agents and value:
            rules.append((key, value))
    matches = []
    for agents, rules in groups:
        if '*' not in agents:
            continue
        for key, pattern in rules:
            end = pattern.endswith('$')
            raw = pattern[:-1] if end else pattern
            regex = '^' + re.escape(raw).replace(r'\*', '.*') + ('$' if end else '')
            if re.search(regex, path):
                matches.append((len(raw.replace('*', '')), key == 'allow'))
    return max(matches, default=(0, True))[1]


def normalized(url):
    parsed = urllib.parse.urlsplit(url)
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, parsed.path or '/', parsed.query, ''))


def inspect(url, final, status, headers, source, private=False):
    doc = Document(source)
    errors, warnings = [], []
    robots = ','.join(doc.meta['robots'] + doc.meta['googlebot'] + [v for k, v in headers.items() if k.lower() == 'x-robots-tag']).lower()
    noindex = bool(re.search(r'\b(noindex|none)\b', robots))
    if private:
        if not (status in (401, 403) or noindex):
            errors.append('Private URL does not return 401/403 or noindex (inspect redirect destination)')
    else:
        if status != 200:
            errors.append(f'HTTP {status}')
        if noindex:
            errors.append('Public page has noindex')
        if len(doc.titles) != 1 or not doc.titles[0]:
            errors.append('Expected one nonempty title')
        if len(doc.meta['description']) != 1 or not doc.meta['description'][0]:
            errors.append('Expected one nonempty description')
        if len(doc.canonicals) != 1:
            errors.append('Expected exactly one canonical')
        elif not urllib.parse.urlparse(doc.canonicals[0]).netloc:
            errors.append('Canonical is not absolute')
        elif normalized(doc.canonicals[0]) != normalized(final):
            warnings.append('Canonical differs from final URL; verify deliberate consolidation')
        if doc.h1 != 1:
            warnings.append(f'Expected one H1, found {doc.h1}')
        for name in ('og:title', 'og:description', 'og:url', 'og:image', 'twitter:card'):
            if not any(doc.meta[name]):
                warnings.append(f'Missing {name}')
    types = []
    for raw in doc.schemas:
        try:
            data = json.loads(raw)
            roots = data if isinstance(data, list) else [data]
            for root in roots:
                if not isinstance(root, dict):
                    errors.append('JSON-LD root must be object or array of objects')
                    continue
                if '@context' not in root:
                    warnings.append('JSON-LD root has no @context')
                for node in root.get('@graph', [root]):
                    if not isinstance(node, dict):
                        errors.append('Invalid JSON-LD graph node')
                        continue
                    typ = node.get('@type')
                    if typ:
                        types.extend(typ if isinstance(typ, list) else [typ])
                    elif '@id' not in node:
                        warnings.append('JSON-LD node has neither @type nor @id')
        except (ValueError, TypeError) as error:
            errors.append(f'Invalid JSON-LD: {error}')
    if not types and not private:
        warnings.append('No typed JSON-LD; assess relevance before adding')
    return {'url': url, 'finalUrl': final, 'status': status, 'title': doc.titles,
            'description': doc.meta['description'], 'canonical': doc.canonicals,
            'noindex': noindex, 'h1': doc.h1, 'schemaTypes': types, 'errors': errors, 'warnings': warnings}


def sitemap_urls(base, limit):
    pending, visited, urls, errors = [base + '/sitemap.xml'], set(), [], []
    while pending and len(visited) < 20:
        url = pending.pop(0)
        if url in visited:
            continue
        visited.add(url)
        status, final, _, body = fetch(url)
        if status != 200:
            errors.append(f'{url}: HTTP {status}')
            continue
        root = ET.fromstring(body)
        locations = [x.text.strip() for x in (root.findall('./{*}sitemap/{*}loc') if root.tag.endswith('sitemapindex') else root.findall('./{*}url/{*}loc')) if x.text]
        if root.tag.endswith('sitemapindex'):
            for child in locations:
                if urllib.parse.urlparse(child).netloc != urllib.parse.urlparse(base).netloc:
                    errors.append('Cross-host sitemap skipped: ' + child)
                else:
                    pending.append(child)
        else:
            urls.extend(locations)
    if pending:
        errors.append('Sitemap index limit reached; coverage incomplete')
    if len(urls) != len(set(urls)):
        errors.append('Duplicate sitemap URLs')
    for url in urls:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ('http', 'https') or parsed.netloc != urllib.parse.urlparse(base).netloc or parsed.fragment:
            errors.append('Noncanonical sitemap URL: ' + url)
    safe = [u for u in dict.fromkeys(urls) if urllib.parse.urlparse(u).netloc == urllib.parse.urlparse(base).netloc]
    return safe[:limit], {'totalUrls': len(urls), 'sampledUrls': min(limit, len(safe)), 'errors': errors}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base', default='https://www.tentare.app')
    parser.add_argument('--path', action='append', default=[])
    parser.add_argument('--private-path', action='append', default=[])
    parser.add_argument('--sitemap', action='store_true')
    parser.add_argument('--max-pages', type=int, default=20)
    args = parser.parse_args()
    base = args.base.rstrip('/')
    if not 1 <= args.max_pages <= 200:
        parser.error('--max-pages must be 1..200')
    status, _, _, robots = fetch(base + '/robots.txt')
    report = {'base': base, 'robots': {'status': status, 'errors': []}, 'pages': []}
    if status != 200:
        report['robots']['errors'].append(f'robots.txt HTTP {status}')
    if not re.search(r'^sitemap:\s*https?://', robots, re.I | re.M):
        report['robots']['errors'].append('Missing absolute Sitemap directive')
    urls = [base + p for p in (args.path or ['/'])]
    if args.sitemap:
        sampled, report['sitemap'] = sitemap_urls(base, args.max_pages)
        urls += sampled
    for url in dict.fromkeys(normalized(u) for u in urls):
        status, final, headers, body = fetch(url)
        result = inspect(url, final, status, headers, body)
        parsed = urllib.parse.urlparse(url)
        if not robot_allowed(robots, parsed.path + ('?' + parsed.query if parsed.query else '')):
            result['errors'].append('Public URL disallowed by generic robots rules')
        report['pages'].append(result)
    for path in args.private_path:
        url = base + path
        status, final, headers, body = fetch(url)
        report['pages'].append(inspect(url, final, status, headers, body, private=True))
    for field in ('title', 'description'):
        values = defaultdict(list)
        for page in report['pages']:
            for value in page[field]:
                if value:
                    values[value].append(page['url'])
        report['duplicate' + field.title()] = [v for v in values.values() if len(v) > 1]
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return int(any(p['errors'] for p in report['pages']) or bool(report['robots']['errors']) or bool(report.get('sitemap', {}).get('errors')))


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, ValueError, ET.ParseError) as error:
        print(json.dumps({'executionError': str(error)}))
        sys.exit(2)
