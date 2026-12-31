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
