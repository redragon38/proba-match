"""Read-only smoke check of the local standalone build with the public VPS origin."""
from urllib.request import urlopen
from urllib.parse import urlparse
from xml.etree import ElementTree as ET
from html.parser import HTMLParser
import json

base = 'http://127.0.0.1:3098'
origin = 'https://proba-match.com'

class Head(HTMLParser):
    def __init__(self):
        super().__init__()
        self.canonical, self.robots = [], []
    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if tag == 'link' and fields.get('rel') == 'canonical':
            self.canonical.append(fields.get('href'))
        if tag == 'meta' and fields.get('name') == 'robots':
            self.robots.append(fields.get('content', ''))

with urlopen(base + '/robots.txt') as response:
    assert response.status == 200
    assert 'Sitemap: ' + origin + '/sitemap.xml' in response.read().decode()
with urlopen(base + '/sitemap.xml') as response:
    assert response.status == 200
    root = ET.fromstring(response.read())
ns = '{http://www.sitemaps.org/schemas/sitemap/0.9}'
urls = [entry.text for entry in root.findall(ns + 'url/' + ns + 'loc')]
assert urls and len(set(urls)) == len(urls)
assert all(url.startswith(origin + '/') for url in urls)
paths = ['/', '/matchs', '/equipes', '/joueurs', '/competitions', '/bilan-predictions', '/methodologie']
for prefix in ['/match/', '/equipe/', '/joueur/', '/competition/']:
    paths.append(next(urlparse(url).path for url in urls if urlparse(url).path.startswith(prefix)))
checks = []
for path in paths:
    with urlopen(base + path, timeout=90) as response:
        html = response.read().decode()
        head = Head()
        head.feed(html)
        assert response.status == 200
        # The root origin with or without '/' denotes the same URL.
        canonical = [url.rstrip('/') for url in head.canonical]
        assert canonical == [(origin + path).rstrip('/')], (path, head.canonical)
        assert all('noindex' not in value.lower() for value in head.robots), path
        assert 'vercel.app' not in html, path
        checks.append(dict(path=path, http=response.status, canonical=head.canonical[0], robots=head.robots, bytes=len(html.encode())))
print(json.dumps(dict(result='PASS', runtime='Next standalone; APP_ENV=production; isolated PostgreSQL', robots='PASS', sitemapUrls=len(urls), pages=checks), ensure_ascii=False, indent=2))
