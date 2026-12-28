import io,sqlite3,unittest,tempfile,contextlib
from pathlib import Path
from unittest.mock import patch
import crawl,ship

class Audit(unittest.TestCase):
    def test_resume(self):
        db=sqlite3.connect(':memory:')
        guides=[dict(slug='test',intro='Texte original',source=dict(url='https://source.example'))]
        calls=[]
        def get(url):
            calls.append(url)
            if url.endswith('robots.txt'): return 200,{},'User-agent: *\nDisallow: /api/'
            if url.endswith('.xml'): return 200,{},'<urlset><url><loc>https://proba-match.com/a</loc></url></urlset>'
            if url.endswith('/bad'): return 404,{},''
            return 200,{},f'<link rel="canonical" href="{url}"><h1>Title</h1>Texte original<a href="https://source.example"></a><a href="/bad#foo"></a><a href="/api/cron/live"></a><a href="/a?page=2"></a><a href="/a?match=123"></a>'
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertGreater(crawl.crawl(db,guides,1,0,'pages',get),0)
            self.assertEqual(crawl.crawl(db,guides,25,0,'pages',get),1)
        self.assertEqual(calls.count(crawl.SITE+'/guides-football/test'),1)
        self.assertFalse(any('/api/' in x or '?match' in x for x in calls))
        self.assertEqual(db.execute('select count(*) from pages where status=404').fetchone()[0],1)
        self.assertEqual(db.execute('select count(*) from pages where status is null').fetchone()[0],1)
    def test_untrusted(self):
        for path in ('//evil.example/','/admin','/api/cron','/%61pi/foo','/x?token=abc','/a.png','mailto:a@b.c'):
            self.assertIsNone(crawl.normalize(crawl.SITE,path))
    def test_fail_closed(self):
        with tempfile.TemporaryDirectory() as d,patch.object(ship,'STATE',Path(d)),patch.object(ship.subprocess,'run') as run:
            (Path(d)/'app.zip').write_bytes(b'bad')
            with self.assertRaises(SystemExit): ship.load('app')
            run.assert_not_called()
    def test_compose_scope(self):
        with tempfile.TemporaryDirectory() as d,patch.object(ship,'STATE',Path(d)),patch.object(ship,'run'),patch.object(ship,'current',return_value='sha256:abc'),patch.object(ship.subprocess,'run') as run:
            ship.switch('app','sha256:abc')
            args=run.call_args.args[0]
            self.assertIn('--no-deps',args)
            self.assertIn('--no-build',args)
            self.assertEqual(args[-1],'app')
    def test_public_pins(self):
        import json
        for svc in ship.IMAGES:
            ref='ghcr.io/redragon38/proba-match-'+svc+'-transfer-'+ship.IMAGES[svc][0][:12]+'@sha256:'+ship.PINS[svc]
            m={'Architecture':'amd64','Os':'linux','Id':'test','RepoDigests':[ref],'Config':{'Labels':{'org.opencontainers.image.revision':ship.IMAGES[svc][0]}}}
            with patch.object(ship.subprocess,'run') as call,patch.object(ship,'run',return_value=json.dumps([m])):
                self.assertEqual(ship.pull(svc),'test')
                self.assertEqual(call.call_args.args[0][-1],ref)
            m['RepoDigests']=[]
            with patch.object(ship.subprocess,'run'),patch.object(ship,'run',return_value=json.dumps([m])):
                with self.assertRaises(SystemExit): ship.pull(svc)
    def test_auto_rollback(self):
        import os
        cwd=os.getcwd()
        self.addCleanup(os.chdir,cwd)
        with tempfile.TemporaryDirectory() as d,patch.object(ship,'STATE',Path(d)/'state'),patch.object(ship,'ROOT',Path(d)),patch.object(ship,'CONFIG',Path(d)/'compose.yml'),patch.object(ship.os,'getuid',return_value=0),patch.object(ship,'preflight'),patch.object(ship,'load',return_value='new'),patch.object(ship,'run',return_value='8c30602993227928e74e90de98224abb70ac3485'),patch.object(ship,'current',return_value='old'),patch.object(ship,'switch',side_effect=[RuntimeError('unhealthy'),None]) as switch:
            ship.CONFIG.write_text('services: {}')
            with self.assertRaises(RuntimeError): ship.main('app')
            self.assertEqual([c.args for c in switch.call_args_list],[('app','new'),('app','old')])
            os.chdir(cwd)
if __name__=='__main__': unittest.main()
