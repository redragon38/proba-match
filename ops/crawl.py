"""One resumable run per SQLite file. Use a NEW file after a release."""
import argparse, csv, json, re, sqlite3, time, urllib.error, urllib.request, urllib.robotparser
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit, unquote, parse_qsl

SITE = 'https://proba-match.com'
UA = 'ProbaMatchAudit/1.0'
HOT = ('gambardella-fc-bondues-', 'ligue-champions-j6-decembre-', 'treve-hivernale-ligue-1-decembre-', 'france-maroc-feminines-sochaux-')
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None

class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.text, self.canon = set(), [], []
        self.hidden = self.h1 = 0
        self.noindex = False
    def handle_starttag(self,t,a):
        d=dict(a)
        if t in ('script','style'): self.hidden+=1
        if t=='h1': self.h1+=1
        if t=='a' and d.get('href'): self.links.add(d['href'])
        if t=='link' and 'canonical' in (d.get('rel') or '').lower().split(): self.canon.append(d.get('href'))
        if t=='meta' and d.get('name') in ('robots','googlebot') and 'noindex' in (d.get('content') or '').lower(): self.noindex=True
    def handle_endtag(self,t):
        if t in ('script','style'): self.hidden=max(0,self.hidden-1)
    def handle_data(self,s):
        if not self.hidden: self.text.append(s)

def normalize(base,href):
    try:
        u=urlsplit(urljoin(base,href))
        if u.scheme not in ('http','https') or u.netloc.lower() not in ('proba-match.com','www.proba-match.com'): return
        path=unquote(u.path or '/').lower()
        if any(ord(c)<32 for c in href) or len(href)>2048 or re.search(r'(^|/)(api|admin|_next|logout|deconnexion|\.\.)(/|$)',path): return
        if re.search(r'\.(png|jpe?g|svg|gif|ico|js|css|webp|woff2?|pdf|zip|mp4)$',path): return
        if any(re.search('token|secret|auth|password|email|session|signature|key',k,re.I) for k,v in parse_qsl(u.query)): return
        return u._replace(fragment='',path=u.path or '/').geturl()
    except ValueError: return

def fetch(url):
    req=urllib.request.Request(url,headers={'User-Agent':UA})
    try: r=urllib.request.build_opener(NoRedirect).open(req,timeout=18)
    except urllib.error.HTTPError as exc: r=exc
    with r:
        b=r.read(8000001)
        if len(b)>8000000: raise ValueError('size')
        return r.status,r.headers,b.decode('utf-8','replace')

def crawl(db, guides, limit, delay, mode, get=fetch):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS pages(url TEXT PRIMARY KEY, priority INTEGER, ref TEXT, status INTEGER, issue TEXT, ms INTEGER);
    CREATE INDEX IF NOT EXISTS todo ON pages(status,priority);
    CREATE TABLE IF NOT EXISTS journal(at INTEGER,url TEXT,status INTEGER,issue TEXT,ms INTEGER);
    """)
    def add(url,p,ref):
        if url:
            db.execute('INSERT INTO pages(url,priority,ref) VALUES(?,?,?) ON CONFLICT(url) DO UPDATE SET priority=min(priority,excluded.priority)',(url,p,ref))
    inventory={SITE+'/guides-football/'+g['slug']:g for g in guides}
    if len(inventory)!=len(guides): raise ValueError('duplicate slug')
    for url,g in inventory.items(): add(url,0 if g['slug'].startswith(HOT) else 1,'catalogue')
    add(SITE+'/guides-football',2,'seed')
    add(SITE+'/',2,'seed')
    add(SITE+'/sitemap.xml',3,'seed')
    db.commit()
    status,_,body=get(SITE+'/robots.txt')
    if status!=200: raise RuntimeError('robots unavailable')
    rules=urllib.robotparser.RobotFileParser()
    rules.parse(body.splitlines())
    pause=max(delay,rules.crawl_delay(UA) or 0)
    cap={'hot':0,'guides':3,'pages':5,'variants':6}[mode]
    errors=0
    for i in range(limit):
        row=db.execute('SELECT url,priority FROM pages WHERE status IS NULL AND priority<=? ORDER BY priority,rowid LIMIT 1',(cap,)).fetchone()
        if not row: break
        url,p=row
        time.sleep(pause)
        start=time.monotonic()
        issue=''
        code=0
        try:
            if not rules.can_fetch(UA,url): issue='robots'
            else:
                code,h,body=get(url)
                if code==200 and p==3:
                    root=ET.fromstring(body)
                    kind=root.tag.split('}')[-1]
                    if kind not in ('sitemapindex','urlset'): raise ValueError('xml')
                    for loc in root.findall('.//{*}loc'):
                        add(normalize(url,loc.text or ''),3 if kind=='sitemapindex' else 4,url)
                elif code==200:
                    page=Page()
                    page.feed(body)
                    visible=' '.join(' '.join(page.text).split())
                    if not page.h1 or 'Cette page est introuvable' in visible: issue='inspect-content'
                    if url in inventory:
                        g=inventory[url]
                        if ' '.join(g['intro'].split()) not in visible or g['source']['url'] not in page.links: issue='article-content'
                    if p<=4 and (page.canon!=[url] or page.noindex or 'noindex' in h.get('X-Robots-Tag','').lower()): issue+=' canonical-or-index'
                    for href in page.links:
                        target=normalize(url,href)
                        if target:
                            q=parse_qsl(urlsplit(target).query)
                            add(target,6 if q and any(k!='page' for k,v in q) else 5,url)
                elif 300<=code<400:
                    issue='redirect'
                    if h.get('Location'): add(normalize(url,h['Location']),5,url)
                else: issue='HTTP '+str(code)
        except Exception as exc:
            issue=type(exc).__name__
            code=0
        ms=round((time.monotonic()-start)*1000)
        db.execute('UPDATE pages SET status=?,issue=?,ms=? WHERE url=?',(code,issue,ms,url))
        db.execute('INSERT INTO journal VALUES(?,?,?,?,?)',(int(time.time()),url,code,issue,ms))
        db.commit()
        if issue or i%25==0: print(i+1,code,ms,issue,url,flush=True)
        errors=errors+1 if code>=500 or (code==0 and issue!='robots') else 0
        if code in (403,429) or errors>=3 or (p==3 and code!=200): break
        pause=max(delay,rules.crawl_delay(UA) or 0, min(10,ms/1000) if ms>2000 or errors else 0)
    print('priority, HTTP (None=pending), count, mean ms')
    for row in db.execute('SELECT priority,status,count(*),round(avg(ms)) FROM pages GROUP BY priority,status'): print(row)
    return db.execute('SELECT count(*) FROM pages WHERE priority<=? AND (status IS NULL OR status!=200 OR issue!="")',(cap,)).fetchone()[0]

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('state')
    parser.add_argument('mode',choices=['hot','guides','pages','variants'])
    parser.add_argument('--limit',type=int,default=150)
    parser.add_argument('--delay',type=float,default=1)
    parser.add_argument('--retry',action='store_true')
    a=parser.parse_args()
    db=sqlite3.connect(a.state)
    if a.retry and db.execute("SELECT 1 FROM sqlite_master WHERE name='pages'").fetchone():
        with db: db.execute("UPDATE pages SET status=NULL WHERE status!=200 OR issue!=''")
    guides=json.loads((Path(__file__).resolve().parents[1]/'content/guides-football.json').read_text())
    result=crawl(db,guides,a.limit,max(.5,a.delay),a.mode)
    with open(a.state+'.csv','w',newline='') as out:
        writer=csv.writer(out)
        writer.writerow(['url','priority','ref','status','issue','ms'])
        writer.writerows(db.execute('SELECT * FROM pages ORDER BY priority,rowid'))
    raise SystemExit(1 if result else 0)
