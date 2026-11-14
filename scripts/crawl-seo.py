"""Read-only, bounded-concurrency audit of a saved public sitemap (stdlib only)."""
import concurrent.futures
import hashlib
import gzip
from html.parser import HTMLParser
import json
from pathlib import Path
import time
import ssl
import urllib.request
import xml.etree.ElementTree as ET

OUT = Path('artifacts/seo-2026-11-13')
TLS = ssl.create_default_context(cafile='/etc/ssl/cert.pem') if Path('/etc/ssl/cert.pem').exists() else ssl.create_default_context()
class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title = []; self.h1 = []; self.text = []; self.links = []
        self.canonicals = []; self.meta = {}; self.stack = []; self.skip = 0
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ('script', 'style'): self.skip += 1
        if tag in ('title', 'h1', 'main'): self.stack.append(tag)
        if tag == 'link' and a.get('rel') == 'canonical': self.canonicals.append(a.get('href'))
        if tag == 'meta': self.meta[a.get('name', a.get('property', ''))] = a.get('content', '')
        if tag == 'a' and a.get('href'): self.links.append(a['href'])
    def handle_endtag(self, tag):
        if tag in ('script', 'style'): self.skip = max(0, self.skip - 1)
        if tag in self.stack: self.stack.remove(tag)
    def handle_data(self, data):
        if self.skip: return
        if 'title' in self.stack: self.title.append(data)
        if 'h1' in self.stack: self.h1.append(data)
        if 'main' in self.stack: self.text.append(data)

def crawl(url):
    start = time.monotonic()
    try:
        req = urllib.request.Request(url, headers={'Accept-Encoding': 'gzip', 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'})
        with urllib.request.urlopen(req, timeout=40, context=TLS) as r:
            html = r.read(); status = r.status; final = r.url; headers = dict(r.headers)
            if r.headers.get("Content-Encoding") == "gzip": html = gzip.decompress(html)
        p = Page(); p.feed(html.decode('utf-8', errors='replace'))
        text = ' '.join(' '.join(p.text).split())
        return dict(url=url, status=status, final=final, seconds=round(time.monotonic()-start,3), bytes=len(html), title=''.join(p.title), description=p.meta.get('description',''), robots=p.meta.get('robots',''), xRobots=headers.get('X-Robots-Tag',''), canonical=p.canonicals, h1=' '.join(p.h1), words=len(text.split()), textHash=hashlib.sha256(text.encode()).hexdigest(), links=list(dict.fromkeys(p.links)), cache=headers.get('X-Vercel-Cache',headers.get('x-vercel-cache','')))
    except Exception as e:
        return dict(url=url,status=getattr(e,'code',None),error=str(e),seconds=round(time.monotonic()-start,3))

if __name__ == '__main__':
    urls = [n.text for n in ET.parse(OUT/'sitemap.xml').findall('.//{*}loc')]
    target = OUT/'crawl.jsonl'
    done = {json.loads(line)['url'] for line in target.read_text().splitlines()} if target.exists() else set()
    print(f'{len(urls)} sitemap URLs; {len(done)} already checked', flush=True)
    with target.open('a') as output, concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for i, row in enumerate(pool.map(crawl, [u for u in urls if u not in done]),1):
            output.write(json.dumps(row,ensure_ascii=False)+'\n'); output.flush()
            if i % 100 == 0: print(f'{len(done)+i}/{len(urls)} checked',flush=True)
