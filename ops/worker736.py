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
        encrypted.close()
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
WEB=BASE/'release-736f897961b6/app.json'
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
    webcheck()
    for p in (CONFIG,WEB,OLD,CADDY):
        require(digest(p)==digest(STATE/(p.name+'.before')),'configuration drift')
    for name in ['app','scheduler','cache','caddy']:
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
    for p in (CONFIG,WEB,OLD,CADDY): save(p.name+'.before',p.read_bytes())
    for s in ('app','scheduler','cache','caddy'): save(s,run('docker','inspect','-f','{{.Id}}','app-'+s+'-1').encode())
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
    gate();validate_image()
    require(current('worker')==OLD_WORKER,'unexpected worker')
    resources();unchanged()
    try:switch(True)
    except (Exception,KeyboardInterrupt):
        print('Rolling back worker');switch(False);raise

WEBID='sha256:4907a468da10d9a74aa67a32afc80059b7422af60b603467eb6d73f6a6a58d4a'
WEBREV='736f897961b6f2451932c9e5dd0575e3a7446d67'
TAG='proba-worker:4d48637'
BACK='proba-rollback-worker:before-4d48637'
M=1<<20
def webcheck():
    require(current('app')==WEBID and healthy('app'),'web mismatch')
    require(run('docker','image','inspect','-f','{{index .Config.Labels "org.opencontainers.image.revision"}}',WEBID)==WEBREV,'web revision')
    require(run('docker','inspect','-f','{{.State.Status}}','app-scheduler-1')=='running','scheduler state')
def tagid(t):
    ids=run('docker','image','ls','--no-trunc','--format','{{.ID}}',t).splitlines()
    require(len(ids)<=1,'ambiguous image')
    return ids[0] if ids else None
def validate_image():
    require(tagid(TAG)==NEW and tagid(BACK)==OLD_WORKER,'tag drift')
    require(run('docker','image','inspect','-f','{{index .Config.Labels "org.opencontainers.image.revision"}}',NEW)==REV,'worker revision')
def budget(size):
    return 2048+600+(size+M-1)//M
def audit():
    webcheck()
    require(current('worker')==OLD_WORKER and healthy('worker'),'old worker mismatch')
    for name,path in [('app',WEB),('worker',OLD)]:
        tag=json.loads(path.read_text())['services'][name]['image']
        require(run('docker','image','inspect','-f','{{.Id}}',tag)==current(name),'override mismatch')
    run(*compose(OLD),'config','-q')
    require(tagid(BACK) in (None,OLD_WORKER) and tagid(TAG) in (None,NEW),'tag collision')
    p=STATE/'worker.zip'
    for f in (p,BASE/'recipient.key'):
        require(safe(f) and f.is_file() and f.stat().st_nlink==1,'unsafe input')
    require(digest(p)==ZIP,'zip mismatch')
    with zipfile.ZipFile(p) as z:
        require(z.namelist()==['worker.age'],'members')
        size=z.getinfo('worker.age').file_size
        require(0<size<250000000,'size')
        with z.open('worker.age') as src:require(streamhash(src)==AGE,'ciphertext mismatch')
    storage=run('docker','info','--format','{{.DockerRootDir}}')
    free=min(shutil.disk_usage(p).free,shutil.disk_usage(storage).free)//M
    need=budget(size) if not tagid(TAG) else 2049
    print('verified ZIP and ciphertext; free/required MiB',free,need)
    resources();require(free>=need,'insufficient stage space')
def gate():
    f=STATE/'approval736.json'
    require(f.is_file() and safe(f) and f.stat().st_size<4096,'missing root approval')
    a=json.loads(f.read_text())
    require(a['target']==REV and a['web']==WEBREV and a['worker']==run('docker','inspect','-f','{{.Id}}','app-worker-1'),'approval identity')
    require(0<=time.time()-a['checkedUTC']<=300 and 0<=a['checkedUTC']-a['restorePointUTC']<=3600,'stale approval')
    for k in ('restoreVerified','strictDatasourceVerified','idleWindowVerified'):
        require(a[k] is True,'unverified prerequisite')
def main(action):
    os.umask(0o077)
    require(os.geteuid()==0 and safe(STATE) and STATE.is_dir(),'unsafe state')
    require(not any(os.getenv(k) for k in ('DOCKER_HOST','DOCKER_CONTEXT','DOCKER_CONFIG')),'nonlocal Docker settings')
    os.environ['DOCKER_HOST']='unix:///var/run/docker.sock'
    fd=os.open(STATE,os.O_DIRECTORY);fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
    if action=='audit':audit();return
    if action=='stage':
        audit();snapshot()
        if not tagid(TAG):load_image(STATE,REV,ZIP,AGE,NEW[7:])
        validate_image();save('worker.json',spec());unchanged();resources()
        run(*compose(OVERRIDE),'config','-q')
        print('staged only')
    elif action=='deploy':start()
    elif action=='undo':
        require(current('worker')==NEW and tagid(BACK)==OLD_WORKER,'unexpected rollback state')
        switch(False)
    else:raise RuntimeError('use audit/stage/deploy/undo')
if __name__=='__main__':
    try:main(sys.argv[1])
    except RuntimeError as e:raise SystemExit('STOP '+str(e))
    except Exception as e:raise SystemExit('STOP '+type(e).__name__)
