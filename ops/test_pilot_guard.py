import asyncio,json,os,ssl,subprocess,time,unittest
from unittest.mock import patch
import test_pilot, pilot, pilot_permit as m
from aiohttp import web

class Permit(unittest.TestCase):
    def measure(self,change=None,drift=0):
        t=[0]
        def sleep(s):t[0]+=s+drift
        def snap():
            n=t[0]
            data=[('boot',0),(n,3*n,0,6*n),1900,2500]
            if change and n==240:data[change[0]]=change[1]
            return data
        return m.observe(snap,lambda:t[0],lambda:time.time()-600+t[0],sleep)

    def test_window(self):
        data=self.measure()
        self.assertEqual((data['window_s'],data['cpu_pct']),(600,40))
        for change in [(0,('boot',1)),(1,(240,720,0,1160)),(2,1535),(3,2319)]:
            with self.assertRaises(ValueError):self.measure(change)
        with self.assertRaises(ValueError):self.measure(drift=7)
        with self.assertRaises(ValueError):m.attest(data,'')
        permit=m.attest(data,'OVH-CLEAR')
        for changes,ok in [({},True),({'maintenance':True},False),({'samples':10},False),({'utc':0},False)]:
            with patch('pathlib.Path.read_text',return_value=json.dumps(permit|changes)):
                self.assertEqual(pilot.permitted(m.Path('fake')),ok)

    def test_snapshot(self):
        rows=[]
        for i,(name,s) in enumerate(m.names.items()):
            health='healthy' if s in m.pins else 'none'
            rows.append(f"/{name} {str(i)*64} sha256:{m.pins.get(s,'a'*64)} running false epoch {20+i} 1 {health} app|{s}")
        def read(path):
            if path.name=='cgroup':return '0::/docker/'+str(int(path.parent.name)-20)*64
            if path.name=='stat':return 'cpu 1 2 3 4 5 6 7 8'
            return 'boot'
        fields=dict(max=0,high=0,oom=0,oom_kill=0,MemAvailable=2048000)
        with patch.object(m,'docker',side_effect=lambda *args:('null\nnull\nnull\n[]' if len(args)==5 else '\n'.join(rows)) if args[0]=='container' else '/docker'), \
             patch.object(m.Path,'read_text',read),patch.object(m.Path,'resolve',lambda p,strict:p), \
             patch.object(m,'fields',return_value=fields),patch.object(m,'free',return_value=2500):
            self.assertEqual(m.snapshot()[2:],(2000,2500))
            rows[0]=rows[0].replace(' healthy ',' unhealthy ')
            with self.assertRaises(ValueError):m.snapshot()
            rows[0]=rows[0].replace(' unhealthy ',' healthy ').replace(m.pins['cache'],'b'*64)
            with self.assertRaises(ValueError):m.snapshot()

    def test_refusal(self):
        with patch.object(m,'metrics',{'samples':0}):
            with self.assertRaises(ValueError):self.measure((2,1535))
            self.assertEqual(m.refusal(ValueError('sensitive'))['code'],'RAM')
            self.assertNotIn('sensitive',json.dumps(m.refusal(PermissionError('sensitive'))))
            with self.assertRaises(ValueError):self.measure((3,2319))
            self.assertEqual(m.stage,'DISK')
            with self.assertRaises(ValueError):self.measure((1,(240,720,0,1160)))
            self.assertEqual(m.stage,'CPU')
            with self.assertRaises(ValueError):self.measure((0,('boot',1)))
            self.assertEqual(m.stage,'COUNTERS_OR_HOST_CHANGE')

    def test_profile(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            root=m.Path(d).resolve()
            payload=root/'payload/.next'
            payload.mkdir(parents=True)
            rev='a'*40
            raw=json.dumps(dict(target=rev,base='sha256:'+m.pins['app'],build='TEST')).encode()
            (root/'release.json').write_bytes(raw)
            (payload/'BUILD_ID').write_text('TEST')
            labels=[rev,m.hashlib.sha256(raw).hexdigest(),'TEST']
            mount=dict(Destination='/app/.next',Source=str(payload),RW=False,Type='bind')
            m.verify_web([None]*3,[])
            with self.assertRaises(ValueError):m.verify_web(labels,[mount])
            with patch.object(m,'WEB_DELTA',(*labels,str(root))):
                m.verify_web(labels,[mount])
                for mounts in ([],[mount,mount],[mount|dict(RW=True)],[mount|dict(Source='/bad')]):
                    with self.assertRaises(ValueError):m.verify_web(labels,mounts)
                with self.assertRaises(ValueError):m.verify_web([None]*3,[mount])
                (payload/'BUILD_ID').write_text('wrong')
                with self.assertRaises(ValueError):m.verify_web(labels,[mount])
                (root/'release.json').write_bytes(raw+b' ')
                with self.assertRaises(ValueError):m.verify_web(labels,[mount])
                self.assertEqual(m.stage,'WEB_MANIFEST')

    def test_policy(self):
        for env in [{},{'https_proxy':'http://127.0.0.1:9','no_proxy':'*'},{'https_proxy':'socks5://localhost'}]:
            with patch.dict(os.environ,env,clear=True),self.assertRaises(pilot.Halt):
                pilot.network('https://127.0.0.1:1234')

class Tunnel(unittest.IsolatedAsyncioTestCase):
    asyncSetUp=test_pilot.Tests.asyncSetUp
    asyncTearDown=test_pilot.Tests.asyncTearDown
    route=test_pilot.Tests.route
    batch=test_pilot.Tests.batch

    async def test_connect(self):
        key=self.path.with_suffix('.key')
        crt=self.path.with_suffix('.crt')
        await asyncio.to_thread(subprocess.run,['openssl','req','-x509','-newkey','rsa:2048','-nodes',
            '-keyout',key,'-out',crt,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],
            check=True,stderr=subprocess.DEVNULL)
        ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(crt,key)
        server=web.TCPSite(self.runner,'127.0.0.1',0,ssl_context=ctx)
        await server.start()
        port=server._server.sockets[0].getsockname()[1]
        self.site='https://127.0.0.1:'+str(port)
        tunnels=[]
        async def pump(r,w):
            try:
                while chunk:=await r.read(8192):
                    w.write(chunk)
                    await w.drain()
            finally:w.close()
        async def connect(r,w):
            line=await r.readuntil(b'\r\n\r\n')
            tunnels.append(line.splitlines()[0])
            if not line.startswith(f'CONNECT 127.0.0.1:{port} HTTP/1.1\r\n'.encode()):
                w.close()
                return
            a,b=await asyncio.open_connection('127.0.0.1',port)
            w.write(b'HTTP/1.1 200 Connection established\r\n\r\n')
            await asyncio.gather(pump(a,w),pump(r,b),return_exceptions=True)
        async with await asyncio.start_server(connect,'127.0.0.1',0) as proxy:
            env={'HTTPS_PROXY':'http://127.0.0.1:'+str(proxy.sockets[0].getsockname()[1]),'SSL_CERT_FILE':str(crt)}
            with patch.dict(os.environ,env,clear=True):
                b=await self.batch(limit=4)
            self.assertEqual((b.sent,b.bad,len(tunnels)),(4,0,4))
            self.assertGreaterEqual(min(y[0]-x[0] for x,y in zip(self.hits,self.hits[1:])),1)
