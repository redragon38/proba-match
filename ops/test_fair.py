import sqlite3,unittest
from pilot import fair,family

class Selection(unittest.TestCase):
    def test_resume(self):
        db=sqlite3.connect(':memory:')
        db.executescript('CREATE TABLE pages(url TEXT PRIMARY KEY,priority,ref,status,issue,ms); CREATE TABLE journal(at,url,status,issue,ms);')
        rows=[('https://example.org/'+path+str(i),4) for path in ('matchs?page=','joueur/','equipe/','competition/','match/','info') for i in range(1,101)]
        db.executemany("INSERT INTO pages VALUES(?,?,'seed',NULL,NULL,NULL)",rows)
        def queue():
            return list(fair(db,db.execute('SELECT url,priority FROM pages WHERE status IS NULL ORDER BY rowid').fetchall()))
        expected=queue()
        self.assertEqual(expected,queue())
        self.assertEqual(len(set(expected)),600)
        self.assertEqual(len(set(family(u) for u,p in expected[:6])),6)
        prefix=[('sitemap',3),('home',2),('hot',0),('guide',1)]
        self.assertEqual(list(fair(db,prefix+rows)),prefix+expected)
        for u,p in expected[:17]:
            self.assertEqual(queue()[0],(u,p))
            db.execute('UPDATE pages SET status=200 WHERE url=?',(u,))
            db.execute("INSERT INTO journal VALUES(0,?,200,'',10)",(u,))
            db.commit()
        self.assertEqual(queue(),expected[17:])
        self.assertEqual(db.execute("SELECT count(*) FROM pages WHERE ref='seed'").fetchone()[0],600)
        self.assertEqual(db.execute("SELECT count(*) FROM journal").fetchone()[0],17)

class SitemapPromotion(unittest.IsolatedAsyncioTestCase):
    async def test_run_boundary(self):
        from pilot import Pilot
        site='http://127.0.0.1:18999'
        for extra in ([],['joueur/new','equipe/new','match/new']):
            db=sqlite3.connect(':memory:')
            def runner():
                return Pilot(db,[],lambda:True,site=site,workers=1)
            p=runner()
            p.seed()
            db.execute("UPDATE pages SET status=200")
            old=[('matchs?page=1',4),('match/five',5),('equipe/old',4),
                 ('joueur/five',5),('match/old',4),('joueur/old',4)]
            for path,tier in old:p.add(site+'/'+path,tier,'prior')
            if extra:
                p.add(site+'/hot',0,'catalogue')
                p.add(site+'/guide',1,'catalogue')
            db.commit()
            fresh=['matchs?page=99999','matchs?page=99998']+extra
            xml='<urlset>'+''.join('<url><loc>'+site+'/'+x+'</loc></url>' for x in fresh)+'</urlset>'
            async def collect(p):
                calls=[]
                async def offline(session,u,tier):
                    if u==p.robots:p.rules.parse(['User-agent: *','Allow: /'])
                    elif u==p.sitemap:p.parse(u,3,xml,{})
                    else:calls.append((u[len(site)+1:],tier))
                p.get=offline
                await p.run()
                return calls
            calls=await collect(p)
            prefix=([('hot',0),('guide',1)] if extra else [])+[(x,4) for x in fresh]
            self.assertEqual(calls[:len(prefix)],prefix)
            self.assertCountEqual(calls,prefix+old)
            self.assertEqual([t for _,t in calls[len(prefix):]],[4]*4+[5]*2)
            self.assertEqual(calls[0][0],'hot' if extra else 'matchs?page=99999')
            for path,_ in prefix:
                p.record(site+'/'+path,200,'',7)
            before=list(db.iterdump())
            resumed=await collect(runner())
            self.assertCountEqual(resumed,old)
            self.assertEqual(resumed,await collect(runner()))
            self.assertEqual(list(db.iterdump()),before)
            db.close()
