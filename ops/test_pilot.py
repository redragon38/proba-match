import asyncio, json, sqlite3, tempfile, time, unittest
from pathlib import Path
from unittest.mock import patch
from aiohttp import web
import pilot as p

class Tests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.path=Path(self.temp.name)/'audit.sqlite'
        self.db=sqlite3.connect(self.path)
        self.hits=[]
        self.busy=self.peak=0
        self.mode=''
        self.ok=True
        app=web.Application()
        app.router.add_get('/{path:.*}',self.route)
        self.runner=web.AppRunner(app,access_log=None)
        await self.runner.setup()
        server=web.TCPSite(self.runner,'127.0.0.1',0)
        await server.start()
        self.site='http://127.0.0.1:'+str(self.runner.addresses[0][1])

    async def asyncTearDown(self):
        await self.runner.cleanup()
        self.db.close()
        self.temp.cleanup()

    async def route(self,r):
        self.hits.append((time.monotonic(),r.path))
        self.busy+=1
        self.peak=max(self.peak,self.busy)
        try:
            if self.mode=='permit':
                self.ok=False
            if self.mode=='timeout':await asyncio.sleep(.35)
            if self.mode in ('403','429'):return web.Response(status=int(self.mode))
            if r.path=='/robots.txt':
                return web.Response(text='User-agent: *\nDisallow: /blocked\n')
            if r.path=='/sitemap.xml':
                paths=['blocked','api/cron/live','admin','x?token=hidden']+['page-'+str(i) for i in range(90)]
                return web.Response(text='<urlset>'+''.join('<url><loc>'+self.site+'/'+x+'</loc></url>' for x in paths)+'</urlset>')
            if self.mode=='slow':await asyncio.sleep(.4)
            if self.mode=='errors':return web.Response(status=503)
            if self.mode=='redirect':return web.Response(status=301,headers={'Location':'/unexpected'})
            if self.mode=='size':return web.Response(body=b'x'*12000)
            if self.mode=='404':return web.Response(status=404)
            if self.mode=='overlap':await asyncio.sleep(1.35)
            return web.Response(text='<h1>Match</h1><link rel="canonical" href="'+self.site+r.path+'">')
        finally:self.busy-=1

    async def batch(self,mode='',limit=5,workers=2):
        self.mode=mode
        b=p.Pilot(self.db,[],lambda:self.ok,limit=limit,workers=workers,delay=1,site=self.site)
        await b.run()
        self.assertEqual(len(self.hits),b.sent)
        return b

    async def test_spacing(self):
        b=await self.batch('overlap')
        self.assertEqual((b.sent,b.finished,b.bad,b.reason,self.peak),(5,5,0,'',2))
        intervals=[y[0]-x[0] for x,y in zip(self.hits,self.hits[1:])]
        self.assertGreaterEqual(min(intervals),1)
        print('loopback GET',b.sent,'min spacing',min(intervals),'peak',self.peak)
        self.assertTrue(self.db.execute("select 1 from pages where issue='robots'").fetchone())
        self.assertFalse(any('blocked' in x or 'api/' in x for _,x in self.hits))
        self.hits=[]
        b=await self.batch(limit=3)
        self.assertEqual(self.hits[-1][1],'/page-1')
        self.assertEqual(self.db.execute('select count(*) from journal').fetchone()[0],9)

    async def test_new_and_stale(self):
        b=p.Pilot(self.db,[],lambda:True,site=self.site,limit=5,delay=1)
        b.seed()
        b.add(self.site+'/previous',4,'sitemap')
        self.db.commit()
        await b.run()
        self.assertEqual(self.hits[-1][1],'/page-0')
        signal=self.path.with_suffix('.json')
        receipt=dict(utc=int(time.time()),samples=11,window_s=600,ovh_checked=True,stable=True,maintenance=False,ram_mib=1636,
                     free_mib=2614,cpu_pct=30,oom_delta=0,restarts_delta=0)
        signal.write_text(json.dumps(receipt))
        self.assertTrue(p.permitted(signal))
        for key,val in [('utc',int(time.time())-301),('cpu_pct',50),('maintenance',True),('oom_delta',1),('ram_mib',1400)]:
            signal.write_text(json.dumps({**receipt,key:val}))
            self.assertFalse(p.permitted(signal))

    async def test_full(self):
        b=await self.batch('',62)
        self.assertEqual((b.sent,b.finished,b.bad,b.skipped),(62,62,0,1))
        self.assertFalse(any(a[1]=='/blocked' for a in self.hits))
        self.assertGreaterEqual(self.hits[-1][0]-self.hits[0][0],61)
        self.assertEqual(self.db.execute('select count(*) from journal').fetchone()[0],63)

    async def test_budget(self):
        for args in [dict(limit=63),dict(workers=3),dict(delay=.9)]:
            with self.assertRaises(ValueError):p.Pilot(self.db,[],lambda:True,**args)
        with patch.object(p,'DURATION',.25):
            self.assertEqual((await self.batch()).reason,'duration')
        self.assertEqual(len(self.hits),1)
        self.hits=[]
        self.assertEqual((await self.batch('permit')).reason,'resources')
        self.assertEqual(len(self.hits),1)

    async def test_stop(self):
        for code in ('403','429'):
            self.hits=[]
            self.assertEqual((await self.batch(code)).reason,'blocked')
            self.assertEqual(len(self.hits),1)
        self.hits=[]
        self.assertEqual((await self.batch('errors',limit=10)).reason,'repeated-5xx')
        self.assertEqual(len(self.hits),4)

    async def test_bounds(self):
        with patch.object(p,'TIMEOUT',.1):
            self.assertEqual((await self.batch('timeout')).reason,'transport-or-content')
        self.hits=[]
        with patch.object(p,'SLOW',.25):
            self.assertEqual((await self.batch('slow')).reason,'latency')
        self.hits=[]
        with patch.object(p,'BODY',10000):
            self.assertEqual((await self.batch('size')).reason,'transport-or-content')
        self.assertEqual(len(self.hits),3)

    async def test_no_follow(self):
        b=await self.batch('redirect',3)
        self.assertEqual((b.bad,len(self.hits)),(1,3))
        self.hits=[]
        b=await self.batch('404',3)
        self.assertEqual(b.bad,1)
        self.assertEqual(self.db.execute('select status from journal order by rowid desc limit 1').fetchone()[0],404)

    def test_checks(self):
        with p.locks(self.path):
            with self.assertRaises(OSError):
                with p.locks(self.path.with_name('other.sqlite')):pass
        self.assertFalse(p.permitted(self.path.with_suffix('.json')))
        root=p.SITE+'/'
        h='<h1>Foot</h1><link rel="canonical" href="'+p.SITE+'">'
        self.assertEqual(p.inspect_html(root,2,'',h,None)[0],'')
        g={'intro':'Texte original','source':{'url':'https://example.org/source'}}
        self.assertIn('article-content',p.inspect_html(root,0,'',h,g)[0])
        self.assertIn('inspect-content',p.inspect_html(root,2,'',h+'Cette page est introuvable',None)[0])
        for body,header in [(h,'noindex'),(h+'<meta name="robots" content="noindex">',''),('<h1>x</h1>','')]:
            self.assertIn('canonical-or-index',p.inspect_html(root,2,header,body,None)[0])
        self.assertEqual(p.inspect_html(root,0,'',h+'<p>Texte original</p><a href="https://example.org/source">Source</a>',g)[0],'')

if __name__=='__main__':unittest.main()
