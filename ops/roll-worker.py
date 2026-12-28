import fcntl, getpass, hashlib, json, os, re, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request, zipfile
from pathlib import Path

ROOT=Path('/opt/proba-match/app')
BASE=ROOT.parent/'web-20261228'
PREV=ROOT.parent/'verified-490989d'
CONFIG=ROOT/'compose.production.yml'
CADDY=ROOT/'Caddyfile'
OLD_WORKER='sha256:4cf368cff5a91fdffd6c8ed375a7e5a8892a9f449822f7d390520c646dc4572c'
def require(ok,msg):
    if not ok: raise RuntimeError(msg)
def run(*args):
    return subprocess.check_output(args,text=True,timeout=45).strip()
def digest(path):
    with open(path,'rb') as f: return streamhash(f)
def current(service):
    return run('docker','inspect','-f','{{.Image}}','app-'+service+'-1')
def healthy(service):
    return run('docker','inspect','-f','{{.State.Health.Status}}','app-'+service+'-1')=='healthy'
def load_image(state,rev,expected,inner,imageid):
    archive=state/'worker.zip'
    require(digest(archive)==expected,'ZIP digest mismatch')
    age=shutil.which('age') or str(BASE/'tools/usr/bin/age')
    key=BASE/'recipient.key'
    require(key.is_file() and not key.is_symlink() and key.stat().st_uid==0 and key.stat().st_mode&0o077==0,'unsafe recipient key')
    with zipfile.ZipFile(archive) as z, tempfile.TemporaryFile(dir=state,buffering=0) as encrypted, tempfile.TemporaryFile(dir=state,buffering=0) as tar:
        require(z.namelist()==['worker.age'],'unexpected ZIP members')
        i=z.getinfo('worker.age'); require(i.file_size<250_000_000,'bad age size')
        with z.open(i) as src: shutil.copyfileobj(src,encrypted)
        encrypted.seek(0); require(encrypted.read(len(b'age-encryption.org/v1\n'))==b'age-encryption.org/v1\n','not age encrypted'); encrypted.seek(0)
        require(streamhash(encrypted)==inner,'ciphertext digest mismatch'); os.lseek(encrypted.fileno(),0,os.SEEK_SET)
        # Complete authentication/decryption before calling docker load.
        subprocess.run([age,'--decrypt','-i',str(key)],stdin=encrypted,stdout=tar,check=True)
        require(tar.tell()<250_000_000,'unexpected compressed image size');tar.seek(0)
        require(tar.read(2)==b'\x1f\x8b','not gzip');tar.seek(0)
        os.lseek(tar.fileno(),0,os.SEEK_SET) # Child process consumes the actual descriptor offset.
        subprocess.run(['docker','load'],stdin=tar,check=True)
    tag='proba-worker:4d48637'
    meta=json.loads(run('docker','image','inspect',tag))[0]
    require(meta['Id']=='sha256:'+imageid,'image fingerprint mismatch')
    require(meta['Architecture']=='amd64' and meta['Os']=='linux','wrong image platform')
    require(meta['Config']['Labels']['org.opencontainers.image.revision']==rev,'revision mismatch')
    allow={'PATH','NODE_VERSION','YARN_VERSION','NODE_ENV','NEXT_TELEMETRY_DISABLED','PORT','HOSTNAME'}
    require(all(v.split('=',1)[0] in allow for v in meta['Config']['Env']),'unexpected image environment')
    return meta['Id']
REV='4d4863748397869b3d9b52ecf0e36c093df00683'
ZIP='e1f8dc7e2ea17cd68a2f00f56d28dd4958ed8aff31972515fad46ee15c0b9f23'
AGE='9bfef1716f8d9a1845f0a4fa025486622d2306a707fa0aa36f2216872e36f5fb'
NEW='sha256:5a6e6fafd0f5672d77f26611c67c7d218d1680823f9cd23154b16a8e0822c92b'
WEB=BASE/'release-18f45cc81aa0/app.json'
OLD=PREV/'worker.json'
STATE=ROOT.parent/'worker-4d48637'
OVERRIDE=STATE/'worker.json'
def streamhash(f):
    h=hashlib.sha256()
    for b in iter(lambda:f.read(1048576),b''): h.update(b)
    return h.hexdigest()
def safe(p):
    return not p.is_symlink() and p.stat().st_uid==0 and not p.stat().st_mode&0o077
def compose(path):
    return ['docker','compose','-p','app','-f',str(CONFIG),'-f',str(WEB),'-f',str(path)]
def resources():
    storage=run('docker','info','--format','{{.DockerRootDir}}')
    for p in (storage,STATE): require(shutil.disk_usage(p).free>2*1024**3,'less than 2 GiB free')
    mem=next(int(l.split()[1]) for l in Path('/proc/meminfo').read_text().splitlines() if l.startswith('MemAvailable:'))
    require(mem>=1024**2,'less than 1 GiB available')
def unchanged():
    for p in (CONFIG,WEB,OLD):
        require(digest(p)==digest(STATE/(p.name+'.before')),'configuration drift')
    for name in ['app','scheduler']:
        require(run('docker','inspect','-f','{{.Id}}','app-'+name+'-1')==(STATE/name).read_text(),'other container changed')
def save(name,b):
    p=STATE/name
    if not p.exists():
        with p.open('xb') as f:f.write(b)
    require(safe(p) and p.read_bytes()==b,'snapshot changed')
def snapshot():
    require(current('worker')==OLD_WORKER and healthy('worker') and healthy('app'),'unexpected running state')
    for s,f in [('app',WEB),('worker',OLD)]:
        tag=json.loads(f.read_text())['services'][s]['image']
        require(run('docker','image','inspect','-f','{{.Id}}',tag)==current(s),'override mismatch')
    run(*compose(OLD),'config','-q')
    for p in (CONFIG,WEB,OLD): save(p.name+'.before',p.read_bytes())
    for s in ('app','scheduler'): save(s,run('docker','inspect','-f','{{.Id}}','app-'+s+'-1').encode())
    run('docker','tag',OLD_WORKER,'proba-rollback-worker:before-4d48637')
def spec():
    return json.dumps({'services':{'worker':{'image':'proba-worker:4d48637','environment':{'FOOTBALL_SCHEDULER':'cron'}}}}).encode()
def switch(new):
    unchanged()
    target,path=(NEW,OVERRIDE) if new else (OLD_WORKER,OLD)
    if new:require(path.read_bytes()==spec(),'override changed')
    tag=json.loads(path.read_text())['services']['worker']['image']
    require(run('docker','image','inspect','-f','{{.Id}}',tag)==target,'image changed')
    cmd=compose(path)
    run(*cmd,'config','-q')
    subprocess.run(cmd+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150','worker'],check=True)
    require(current('worker')==target and healthy('worker'),'worker mismatch')
    run('docker','exec','app-worker-1','node','-e',"fetch('http://127.0.0.1:3000/api/health',{signal:AbortSignal.timeout(15000)}).then(r=>{if(r.status!==401)process.exit(1)})")
    if new:run('docker','exec','app-worker-1','node','-e',"if(process.env.FOOTBALL_SCHEDULER!=='cron')process.exit(1)")
    unchanged()
def start():
    require(current('worker')==OLD_WORKER,'unexpected worker')
    resources();unchanged()
    try:switch(True)
    except (Exception,KeyboardInterrupt):
        print('Rolling back worker');switch(False);raise
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None

def fetch_archive(state, expected):
    dest=state/'worker.zip'
    if dest.exists() and digest(dest)==expected:
        print('Encrypted ZIP already verified'); return
    # Accept only the supplied signed HTTPS URL to the file host; entered as hex without echo.
    print('Preflight OK; the encrypted archive URL must be entered on the terminal.',flush=True)
    raw=getpass.getpass('Paste URL encoded as hexadecimal (hidden): ')
    try:
        url=bytes.fromhex(raw).decode('utf-8'); parsed=urllib.parse.urlsplit(url)
    except (ValueError,UnicodeError): raise RuntimeError('invalid URL encoding') from None
    require(parsed.scheme=='https' and parsed.hostname and parsed.hostname.endswith('.oaiusercontent.com') and not parsed.username and not parsed.password and parsed.port in (None,443),'unexpected download host')
    fd,tmp=tempfile.mkstemp(prefix='incoming-',dir=state)
    try:
        with os.fdopen(fd,'wb') as out:
            h=hashlib.sha256(); size=0
            try:
                resp=urllib.request.build_opener(NoRedirect()).open(url,timeout=60)
                with resp:
                    require(resp.status==200,'download not HTTP 200')
                    for block in iter(lambda:resp.read(1024*1024),b''):
                        size+=len(block); require(size<250_000_000,'archive too large'); h.update(block); out.write(block)
            except urllib.error.HTTPError as ex: raise RuntimeError('download HTTP '+str(ex.code)) from None
            except (urllib.error.URLError,TimeoutError): raise RuntimeError('download failed') from None
            out.flush(); os.fsync(out.fileno())
        require(h.hexdigest()==expected,'encrypted ZIP digest mismatch')
        os.replace(tmp,dest); print('Encrypted ZIP verified',size)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)

def check():
    js="""(async()=>{
      const r=await fetch('http://127.0.0.1:3000/api/health',{redirect:'error',headers:{Authorization:'Bearer '+process.env.CRON_SECRET},signal:AbortSignal.timeout(15000)});
      if(![200,503].includes(r.status))process.exit(1);
      const h=await r.json();
      console.log(r.status,h.worker?.mode,h.worker?.state,h.worker?.checkedAt,h.issues);
      if(h.worker?.mode!=='cron'||h.worker?.state!=='active')process.exit(2)
    })().catch(()=>process.exit(1))"""
    subprocess.run(['docker','exec','app-worker-1','node','-e',js],check=True)
def main(action):
    require(os.geteuid()==0,'root required')
    os.umask(0o077);os.chdir(ROOT)
    STATE.mkdir(mode=0o700,exist_ok=True)
    require(safe(STATE),'unsafe state')
    with (PREV/'lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if action=='check':check()
        elif action=='fetch':
            resources();fetch_archive(STATE,ZIP)
        elif action=='prepare':
            resources();snapshot()
            require(safe(STATE/'worker.zip'),'expected root-only worker.zip')
            load_image(STATE,REV,ZIP,AGE,NEW[7:])
            save('worker.json',spec())
            run(*compose(OVERRIDE),'config','-q')
        elif action=='deploy':start()
        elif action=='undo':
            require(current('worker') in (NEW,OLD_WORKER),'unexpected worker')
            switch(False)
        else:raise RuntimeError('fetch/prepare/deploy/check/undo')
        print('OK',action,current('worker'))
if __name__=='__main__':main(sys.argv[1])
