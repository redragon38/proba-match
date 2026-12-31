"""External pilot only. Python 3.11+, aiohttp==3.14.5. See PILOT.md."""
import argparse, asyncio, csv, fcntl, json, os, re, sqlite3, stat, time
from contextlib import contextmanager, closing
from pathlib import Path
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser
from xml.etree import ElementTree as ET
import ssl
from urllib.request import getproxies, proxy_bypass
import aiohttp
from crawl import SITE, UA, HOT, Page, normalize

BODY = 8_000_000
TIMEOUT = 12
DURATION = 240
SLOW = 6
CLOCK = time.monotonic

class Halt(Exception):
    pass

def network(site):
    if site.startswith('http://127.0.0.1:'):
        return {}
    try:
        proxy = getproxies()['https']
        u = urlsplit(proxy)
        if (proxy_bypass(urlsplit(site).hostname) or u.scheme != 'http'
                or not u.hostname or u.path not in ('','/') or u.query or u.fragment
                or u.username is not None or u.port == 0):
            raise ValueError()
        return dict(proxy=proxy, ssl=ssl.create_default_context())
    except Exception:
        raise Halt() from None

def eligible(site, url):
    if not url or not url.startswith(site+'/'):
        return False
    u = urlsplit(url)
    return (bool(re.fullmatch(r'/[a-zA-Z0-9_./-]*', u.path))
            and not any(x in ('.','..','api','admin','_next','logout','deconnexion','auth','login','account') for x in u.path.lower().split('/'))
            and not u.fragment and (not u.query or re.fullmatch(r'page=[1-9][0-9]{0,4}', u.query)))

@contextmanager
def locks(path):
    # Same external host, regardless of the selected state file.
    flags = os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK
    with os.fdopen(os.open('/tmp/proba-match-pilot.lock',flags,0o600),'r+') as guard, path.with_suffix('.crawl.lock').open('a') as f:
        if not stat.S_ISREG(os.fstat(guard.fileno()).st_mode):raise RuntimeError('invalid lock')
        for handle in (guard,f):fcntl.flock(handle,fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield

def family(url):
    u=urlsplit(url)
    if re.fullmatch(r'page=[1-9][0-9]*',u.query):return 'pagination'
    head=u.path.split('/')[1]
    return head if head in ('joueur','equipe','competition','match') else 'other' if u.query else 'static'

def fair(db,queue,previous=None):
    """Preserve every priority slot. Rotate each discovery tier by last journal use."""
    from collections import deque
    # Pin newly inserted sitemap rows to their exact SQL slots for this run.
    promoted=set() if previous is None else {u for (u,) in db.execute(
        'SELECT url FROM pages WHERE rowid>? AND priority=4 AND status IS NULL',(previous,))}
    groups={4:{},5:{}}
    for row in queue:
        u,p=row
        if p in groups and u not in promoted:groups[p].setdefault(family(u),deque()).append(row)
    last={}
    for url,p,n in db.execute("""SELECT pages.url,priority,max(journal.rowid)
        FROM pages JOIN journal USING(url) WHERE priority IN (4,5) GROUP BY pages.url"""):
        key=(p,family(url))
        last[key]=max(n,last.get(key,0))
    rings={p:deque(sorted(g,key=lambda f:(last.get((p,f),0),f))) for p,g in groups.items()}
    for row in queue:
        p=row[1]
        if p not in groups or row[0] in promoted:
            yield row
            continue
        f=rings[p].popleft()
        q=groups[p][f]
        yield q.popleft()
        if q:rings[p].append(f)

def permitted(path):
    try:
        p = json.loads(path.read_text())
        return (p['stable'] is True and p['maintenance'] is False and
                p['samples']==11 and 600<=p['window_s']<=605 and p['ovh_checked'] is True and
                all(type(p[k]) is int for k in ('utc','ram_mib','free_mib','cpu_pct','oom_delta','restarts_delta','window_s')) and
                0 <= time.time()-p['utc'] <= 300 and p['ram_mib'] >= 1536 and
                p['free_mib'] >= 2320 and 0 <= p['cpu_pct'] < 50 and
                p['oom_delta'] == 0 and p['restarts_delta'] == 0)
    except (OSError, ValueError, KeyError, TypeError):
        return False

def inspect_html(url, priority, headers, body, guide):
    page = Page()
    page.feed(body)
    page.close()
    text = ' '.join(' '.join(page.text).split())
    issues = []
    if page.h1 != 1 or 'Cette page est introuvable' in text:
        issues.append('inspect-content')
    if guide and (' '.join(guide['intro'].split()) not in text or guide['source']['url'] not in page.links):
        issues.append('article-content')
    canon = [SITE+'/' if x == SITE else x for x in page.canon]
    if priority <= 4 and (canon != [url] or page.noindex or 'noindex' in headers.lower()):
        issues.append('canonical-or-index')
    return ' '.join(issues), page.links

class Pilot:
    def __init__(self, db, guides, permit, *, limit=62, workers=1, delay=2, site=SITE):
        if not (1 <= limit <= 62 and workers in (1,2) and 1 <= delay <= 60):
            raise ValueError('bounds')
        if site != SITE and not re.fullmatch(r'https?://127\.0\.0\.1:[0-9]+',site):
            raise ValueError('host')
        self.db, self.permit, self.site = db, permit, site
        self.limit, self.workers, self.delay = limit, workers, delay
        self.floor = delay
        self.guides = {site+'/guides-football/'+g['slug']:g for g in guides}
        if len(self.guides)!=len(guides): raise ValueError('duplicate slug')
        self.robots, self.sitemap = site+'/robots.txt',site+'/sitemap.xml'
        self.rules = RobotFileParser()
        self.guard = asyncio.Lock()
        self.sent = self.failures = self.finished = self.bad = self.skipped = 0
        self.reason = ''
        self.last = float('-inf')
        self.active = {}
        self.times = []

    def seed(self):
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS pages(url TEXT PRIMARY KEY, priority INTEGER, ref TEXT, status INTEGER, issue TEXT, ms INTEGER);
        CREATE INDEX IF NOT EXISTS todo ON pages(status,priority);
        CREATE TABLE IF NOT EXISTS journal(at INTEGER,url TEXT,status INTEGER,issue TEXT,ms INTEGER);
        """)
        for u in self.guides:
            self.add(u,0 if self.guides[u]['slug'].startswith(HOT) else 1,'catalogue')
        self.add(self.site+'/',2,'seed')
        self.add(self.site+'/guides-football',2,'seed')
        self.add(self.sitemap,3,'seed')
        self.db.commit()

    def add(self,u,p,ref):
        if eligible(self.site,u) and u!=self.robots:
            self.db.execute('INSERT INTO pages(url,priority,ref) VALUES(?,?,?) ON CONFLICT(url) DO UPDATE SET priority=min(priority,excluded.priority)',(u,p,ref))

    def stop(self,why):
        self.reason = self.reason or why

    def check(self):
        if CLOCK()-self.start >= DURATION: self.stop('duration')
        if any('start' in c and CLOCK()-c['start']>=SLOW for c in self.active.values()):self.stop('latency')
        if not self.permit(): self.stop('resources')
        if self.reason: raise Halt()

    async def gate(self,session,ctx,params):
        # aiohttp 3.14.5 awaits this callback before serialising GET headers.
        async with self.guard:
            while True:
                self.check()
                remaining = self.last + self.delay + .10 - CLOCK()
                if remaining <= 0: break
                await asyncio.sleep(min(.1,remaining))
            if self.sent >= self.limit or params.method!='GET':
                self.stop('budget')
                raise Halt()
            self.sent += 1
            self.last = ctx.trace_request_ctx['start'] = CLOCK()

    def record(self,u,code,issue,ms):
        with self.db:
            if u != self.robots:
                self.db.execute('UPDATE pages SET status=?,issue=?,ms=? WHERE url=?',(None if issue=='interrupted' else code,issue,ms,u))
            self.db.execute('INSERT INTO journal VALUES(?,?,?,?,?)',(int(time.time()),u,code,issue,ms))
        if issue=='robots': self.skipped+=1
        elif issue: self.bad += 1
        print(self.sent,code,ms,issue,u,flush=True)

    def parse(self,u,p,body,headers):
        if u==self.robots:
            if not re.search(r'(?im)^\s*user-agent\s*:',body): raise ValueError()
            self.rules.parse(body.splitlines())
            rate=self.rules.request_rate(UA)
            self.floor=max(self.floor,self.rules.crawl_delay(UA) or 0,
                           rate.seconds/rate.requests if rate else 0)
            self.delay=self.floor
            return ''
        if p==3:
            if '<!DOCTYPE' in body.upper(): raise ValueError()
            root=ET.fromstring(body)
            kind=root.tag.split('}')[-1]
            if kind not in ('sitemapindex','urlset'): raise ValueError()
            locs=[(e.text or '').strip() for e in root.findall('.//{*}loc')]
            if not locs or len(locs)>50000: raise ValueError()
            for loc in locs:
                self.add(loc,3 if kind=='sitemapindex' else 4,u)
            return ''
        issue,links=inspect_html(u,p,headers,body,self.guides.get(u))
        if self.site==SITE:
            for link in links:self.add(normalize(u,link),5,u)
        return issue

    async def get(self,s,u,p):
        ctx={}
        code=0
        issue=''
        self.active[u]=ctx
        try:
            async with s.get(u,**self.route,allow_redirects=False,trace_request_ctx=ctx) as r:
                code=r.status
                if code in (403,429): self.stop('blocked')
                if code>=500:
                    self.failures+=1
                    self.delay=max(4,self.delay)
                    if self.failures>=2:self.stop('repeated-5xx')
                if code!=200:
                    issue='redirect' if 300<=code<400 else 'HTTP '+str(code)
                    if 300<=code<400 and self.site==SITE:
                        self.add(normalize(u,r.headers.get('Location','')),5,u)
                else:
                    if r.headers.get('Content-Encoding','identity')!='identity':raise ValueError()
                    cap=512000 if u==self.robots else BODY
                    if (r.content_length or 0)>cap: raise OverflowError()
                    b=bytearray()
                    async for chunk in r.content.iter_chunked(65536):
                        if len(b)+len(chunk)>cap:raise OverflowError()
                        b.extend(chunk)
                    issue=self.parse(u,p,b.decode('utf-8','replace'),','.join(r.headers.getall('X-Robots-Tag',[])))
            self.finished+=1
        except Halt:
            return
        except asyncio.CancelledError:
            code,issue=0,'interrupted'
            raise
        except Exception as e:
            code,issue=0,type(e).__name__
            self.stop('transport-or-content')
        finally:
            self.active.pop(u,None)
            if 'start' in ctx or issue not in ('','interrupted'):
                ms=round(1000*(CLOCK()-ctx.get('start',CLOCK())))
                self.record(u,code,issue,ms)
                self.times.append(ms)
                if p==3 and (issue or code!=200):self.stop('control')
                if ms>=SLOW*1000 or (len(self.times)>=4 and sum(self.times[-4:])>=16000):self.stop('latency')
                if ms>=3000:self.delay=max(self.delay,3)

    async def run(self):
        self.start=CLOCK()
        self.check()
        try:self.route=network(self.site)
        except Halt:
            self.stop('proxy-policy')
            return
        self.seed()
        previous=self.db.execute("SELECT coalesce(max(rowid),0) FROM pages").fetchone()[0]
        trace=aiohttp.TraceConfig()
        trace.on_request_headers_sent.append(self.gate)
        async with aiohttp.ClientSession(connector=aiohttp.TCPConnector(force_close=True,limit=self.workers),
                headers={'User-Agent':UA,'Accept-Encoding':'identity'},trust_env=False,  # explicit system proxy only, never netrc
                cookie_jar=aiohttp.DummyCookieJar(),auto_decompress=False,
                timeout=aiohttp.ClientTimeout(total=TIMEOUT,connect=5,ceil_threshold=1000),
                trace_configs=[trace]) as s:
            tasks=set()
            try:
                await self.get(s,self.robots,3)
                self.check()
                if self.floor>5:self.stop('robots-delay');return
                if self.sent<self.limit:
                    if not self.rules.can_fetch(UA,self.sitemap):self.stop('sitemap-robots');return
                    await self.get(s,self.sitemap,3)
                self.check()
                if self.sent>=self.limit:return
                queue=self.db.execute("""SELECT url,priority FROM pages
                    WHERE status IS NULL AND priority<=5
                    ORDER BY CASE WHEN priority=3 THEN -2 WHEN priority=2 THEN -1 WHEN priority=4 AND rowid>? THEN 2 ELSE priority END,rowid""",(previous,)).fetchall()
                scheduled=self.sent
                for u,p in fair(self.db,queue,previous):
                    self.check()
                    if scheduled>=self.limit:break
                    if not eligible(self.site,u) or u==self.robots:continue
                    if not self.rules.can_fetch(UA,u):
                        self.record(u,0,'robots',0)
                        continue
                    while len(tasks)>=self.workers:
                        done,tasks=await asyncio.wait(tasks,timeout=.1,return_when=asyncio.FIRST_COMPLETED)
                        for task in done:task.result()
                        self.check()
                    scheduled+=1
                    tasks.add(asyncio.create_task(self.get(s,u,p)))
                while tasks:
                    done,tasks=await asyncio.wait(tasks,timeout=.1,return_when=asyncio.FIRST_COMPLETED)
                    for task in done:task.result()
                    self.check()
            except Halt:pass
            finally:
                for task in tasks:task.cancel()
                await asyncio.gather(*tasks,return_exceptions=True)

def main():
    a=argparse.ArgumentParser()
    a.add_argument('state',type=Path)
    a.add_argument('--guides',type=Path,required=True)
    a.add_argument('--permit',type=Path,required=True)
    a.add_argument('--limit',type=int,default=62)
    a.add_argument('--workers',type=int,default=1)
    a.add_argument('--delay',type=float,default=2)
    args=a.parse_args()
    if aiohttp.__version__!='3.14.5':a.error('requires aiohttp==3.14.5')
    os.umask(0o077)
    path=args.state.resolve()
    with locks(path),closing(sqlite3.connect(path,timeout=1)) as db:
        pilot=Pilot(db,json.loads(args.guides.read_text()),lambda:permitted(args.permit),
                    workers=args.workers,limit=args.limit,delay=args.delay)
        time.sleep(1.01)  # Separate successive invocations even after an early halt.
        try:asyncio.run(pilot.run())
        except Halt:pass
        print('GET',pilot.sent,'finished',pilot.finished,'robots_skipped',pilot.skipped,'issues',pilot.bad,'stop',pilot.reason or 'none')
        if pilot.sent:
            dst=Path(str(path)+'.csv')
            tmp=Path(str(dst)+'.pending')
            with tmp.open('w',newline='') as f:
                w=csv.writer(f)
                w.writerow(['url','priority','ref','status','issue','ms'])
                w.writerows(db.execute('SELECT * FROM pages ORDER BY priority,rowid'))
            tmp.replace(dst)
        return 2 if pilot.reason else int(bool(pilot.bad))

if __name__=='__main__':raise SystemExit(main())
