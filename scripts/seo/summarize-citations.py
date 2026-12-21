#!/usr/bin/env python3
"""Count observed citation URLs once per public AI answer, including repeat rounds."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
from urllib.parse import urlsplit

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('responses', type=Path)
args = parser.parse_args()
rows = [json.loads(line) for line in args.responses.read_text().splitlines() if line.strip()]
citations = defaultdict(list)
for row in rows:
    for url in set(row['citedUrls']):
        host = urlsplit(url).hostname or ''
        if host == 'tentare.app' or host.endswith('.tentare.app'):
            continue
        citations[url].append({'queryId': row['queryId'], 'round': row['round']})
ordered = sorted(citations, key=lambda url: (-len(citations[url]), url))[:10]
print(json.dumps([{
    'url': url,
    'responsesCiting': len(citations[url]),
    'primaryQueries': sorted({x['queryId'] for x in citations[url] if x['round'] == 1}),
    'observations': citations[url],
} for url in ordered], ensure_ascii=False, indent=2))
