"""Summarize the captured crawl; no network or production writes."""
import collections
import csv
import json
from pathlib import Path
import statistics
from urllib.parse import urlsplit, urlunsplit, parse_qs
import xml.etree.ElementTree as ET

OUT = Path('artifacts/seo-2026-11-13')
ORIGIN = 'https://proba-match.com'

def normalize(url):
    u = urlsplit(url)
    return urlunsplit((u.scheme, u.netloc, u.path or '/', u.query, ''))

def link_target(href):
    if not href.startswith('/') or href.startswith('//'):
        return None
    u = urlsplit(ORIGIN + href)
    query = parse_qs(u.query)
    page = query.get('page', ['1'])[0]
    suffix = f'?page={page}' if u.path in ('/joueurs', '/equipes', '/competitions') and page != '1' else ''
    return normalize(ORIGIN + u.path + suffix)

if __name__ == '__main__':
    expected = [n.text for n in ET.parse(OUT/'sitemap.xml').findall('.//{*}loc')]
    rows = list({r['url']: r for r in (json.loads(line) for line in (OUT/'crawl.jsonl').read_text().splitlines())}.values())
    by_url = {normalize(r['url']): r for r in rows}
    links = {target for r in rows for href in r.get('links', []) if (target := link_target(href))}
    depth = {ORIGIN+'/': 0}; queue = collections.deque(depth)
    while queue:
        source = queue.popleft()
        for href in by_url.get(source, {}).get('links', []):
            target = link_target(href)
            if target in by_url and target not in depth:
                depth[target] = depth[source]+1; queue.append(target)
    duplicates = {}
    for field in ('title', 'description', 'textHash'):
        groups = collections.defaultdict(list)
        for row in rows:
            if row.get(field): groups[row[field]].append(row['url'])
        duplicates[field] = [urls for urls in groups.values() if len(urls)>1]
    successful = [r for r in rows if r.get('status') == 200]
    summary = {
        'sitemapUrls': len(expected), 'sitemapUniqueUrls': len(set(expected)),
        'sitemapBytes': (OUT/'sitemap.xml').stat().st_size,
        'analyzedUrls': len(rows), 'remainingUrls': [u for u in expected if normalize(u) not in by_url],
        'statusCounts': dict(collections.Counter(str(r.get('status')) for r in rows)),
        'byType': dict(collections.Counter(urlsplit(r['url']).path.split('/')[1] or 'home' for r in rows)),
        'errors': [r for r in rows if r.get('status') != 200],
        'redirects': [r['url'] for r in successful if normalize(r['final']) != normalize(r['url'])],
        'noindex': [r['url'] for r in successful if 'noindex' in (r.get('robots','')+' '+r.get('xRobots','')).lower()],
        'canonicalMismatch': [r['url'] for r in successful if [normalize(c) for c in r['canonical']] != [normalize(r['url'])]],
        'missingMetadata': [r['url'] for r in successful if not r.get('title') or not r.get('description') or not r.get('h1')],
        'duplicates': duplicates,
        'under100MainWords': [r['url'] for r in successful if r['words'] < 100],
        'over1Mb': [{'url': r['url'], 'bytes': r['bytes']} for r in successful if r['bytes'] > 1000000],
        'over2MbCount': sum(r['bytes'] > 2000000 for r in successful),
        'titleOver60CharactersCount': sum(len(r['title']) > 60 for r in successful),
        'descriptionOver160CharactersCount': sum(len(r['description']) > 160 for r in successful),
        'htmlMedianBytes': statistics.median(r['bytes'] for r in successful),
        'httpMedianSeconds': statistics.median(r['seconds'] for r in successful),
        'withoutIncomingLinkFromSitemapPages': [r['url'] for r in rows if normalize(r['url']) not in links],
        'unreachableInSitemapOnlyGraph': [r['url'] for r in rows if normalize(r['url']) not in depth],
        'maximumSitemapGraphDepth': max(depth.values()),
        'additionalInternalPaths': sorted(links-set(by_url)),
    }
    (OUT/'summary.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2))
    with (OUT/'urls.csv').open('w') as f:
        fields = ['url','status','final','canonical','robots','xRobots','title','description','h1','words','bytes','seconds']
        writer = csv.DictWriter(f, fieldnames=fields, extrasaction='ignore'); writer.writeheader()
        writer.writerows({**r, 'canonical': '|'.join(r.get('canonical',[]))} for r in rows)
    print(json.dumps({k:v for k,v in summary.items() if k not in ('additionalInternalPaths','over1Mb','unreachableInSitemapOnlyGraph')}, ensure_ascii=False, indent=2))
    print(f'Additional internal paths: {len(summary["additionalInternalPaths"])}')
