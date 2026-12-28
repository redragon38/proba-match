"""Run as root via git show PIN:ops/ship.py | sudo python3 - ACTION."""
import fcntl, hashlib, json, os, shutil, subprocess, sys, tempfile, time, zipfile
from pathlib import Path

ROOT=Path('/opt/proba-match/app')
STATE=ROOT.parent/'verified-490989d'
CONFIG=ROOT/'compose.production.yml'
REPO='redragon38/proba-match'
IMAGES={
 'app':('490989dec9ba0e0274aa4442213e1102cd3deef4','proba-guides:8c30602','18070775288',
 '023cca579d2532eda031b48089b798564c371045f779d78b78d391b1e91d4200',
 '115543ebf175159a17730df7ad9ce16c6b8a9fbcc4f0d1060a13ad7f0d10caef'),
 'worker':('db7a9aa370ebe450ae8e0395ad15d0635b9aca58','proba-worker:isolated','18070392992',
 '6d37a409e79235f38e4ceddb8bf99bf1216944982ea500a4a6afe0c301f803bc',
 '519e2dfd1ac91c7bf2533b6e835a7d974496e97adf72935f1ee9db98b272b888')}
def require(ok,msg):
    if not ok: raise SystemExit(msg)
def run(*args):
    return subprocess.check_output(args,text=True).strip()
def digest(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for chunk in iter(lambda:f.read(1048576),b''): h.update(chunk)
    return h.hexdigest()
def preflight():
    require(run('uname','-m')=='x86_64','amd64 required')
    storage=run('docker','info','--format','{{.DockerRootDir}}')
    for path in (STATE,storage):
        require(shutil.disk_usage(path).free>2*1024**3,'less than 2 GiB free')
    mem=next(int(l.split()[1]) for l in Path('/proc/meminfo').read_text().splitlines() if l.startswith('MemAvailable:'))
    require(mem>=1024**2,'less than 1 GiB available')
def fetch():
    preflight()
    # Use Ubuntu's signed package, extracted only into temporary storage.
    require(run('findmnt','-n','-o','FSTYPE','-T','/run')=='tmpfs','temporary RAM filesystem required')
    with tempfile.TemporaryDirectory(dir='/run') as tmp:
        env=dict(os.environ,GH_CONFIG_DIR=tmp,GH_NO_UPDATE_NOTIFIER='1',GH_NO_EXTENSION_UPDATE_NOTIFIER='1',HOME=tmp)
        for k in ('GH_TOKEN','GITHUB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN'): env.pop(k,None)
        gh=shutil.which('gh')
        if not gh:
            subprocess.run(['apt-get','download','gh'],cwd=tmp,check=True)
            subprocess.run(['dpkg-deb','-x',str(next(Path(tmp).glob('gh_*.deb'))),tmp],check=True)
            gh=tmp+'/usr/bin/gh'
        require('--insecure-storage' in run(gh,'auth','login','--help'),'gh version too old for ephemeral login')
        print('GitHub device login. Temporary private configuration in /run only. Do not enter a token.')
        with open('/dev/tty','r') as tty:
            subprocess.run([gh,'auth','login','--web','--hostname','github.com','--git-protocol','https','--insecure-storage'],stdin=tty,env=env,check=True)
        for svc,(_,_,aid,expected,_) in IMAGES.items():
            dest=STATE/(svc+'.zip')
            if dest.exists() and digest(dest)==expected: continue
            part=dest.with_suffix('.part')
            with open(part,'wb') as out:
                subprocess.run([gh,'api','repos/'+REPO+'/actions/artifacts/'+aid+'/zip'],env=env,stdout=out,check=True)
            require(digest(part)==expected,'bad ZIP digest')
            part.replace(dest)
            print(svc,'verified')
def load(svc):
    rev,tag,_,expected,inner=IMAGES[svc]
    archive=STATE/(svc+'.zip')
    require(digest(archive)==expected,'bad ZIP digest')
    with zipfile.ZipFile(archive) as z, tempfile.TemporaryFile(dir=STATE) as f:
        info=z.getinfo('guides.tar.gz')
        require(info.file_size<250000000,'unexpected size')
        with z.open(info) as src: shutil.copyfileobj(src,f)
        f.seek(0)
        h=hashlib.sha256()
        for b in iter(lambda:f.read(1048576),b''): h.update(b)
        require(h.hexdigest()==inner,'bad tar digest')
        f.seek(0)
        subprocess.run(['docker','load'],stdin=f,check=True)
    label=run('docker','image','inspect','-f','{{index .Config.Labels "org.opencontainers.image.revision"}}',tag)
    require(label==rev,'revision mismatch')
    return run('docker','image','inspect','-f','{{.Id}}',tag)
PINS = {
    'app': '85e0824adcfbae6b44b90476f6e2c22f593780e2ace0625de58eb3d1f29f49fc',
    'worker': '4cf368cff5a91fdffd6c8ed375a7e5a8892a9f449822f7d390520c646dc4572c',
}

def pull(svc):
    rev=IMAGES[svc][0]
    digest=PINS[svc]
    require(len(digest)==64 and all(c in '0123456789abcdef' for c in digest),'missing registry digest')
    ref='ghcr.io/redragon38/proba-match-'+svc+'-transfer-'+rev[:12]+'@sha256:'+digest
    with tempfile.TemporaryDirectory() as empty:
        subprocess.run(['docker','--config',empty,'pull','--platform','linux/amd64',ref],check=True)
    meta=json.loads(run('docker','image','inspect',ref))[0]
    require(meta['Architecture']=='amd64' and meta['Os']=='linux','wrong platform')
    require(meta['Config']['Labels']['org.opencontainers.image.revision']==rev,'wrong release')
    require(ref in meta['RepoDigests'],'registry digest mismatch')
    return meta['Id']

def current(svc):
    return run('docker','inspect','-f','{{.Image}}','app-'+svc+'-1')
def switch(svc,target):
    tag='proba-verified-'+svc+':'+target[7:19]
    run('docker','tag',target,tag)
    override=STATE/(svc+'.json')
    override.write_text(json.dumps({'services':{svc:{'image':tag}}}))
    cmd=['docker','compose','-p','app','-f',str(CONFIG),'-f',str(override)]
    run(*cmd,'config','-q')
    subprocess.run(cmd+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150',svc],check=True)
    if current(svc)!=target: raise RuntimeError('wrong image')
    run('docker','exec','app-'+svc+'-1','node','-e',"fetch('http://127.0.0.1:3000/healthz.txt',{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)process.exit(1)})")
def main(action):
    require(os.getuid()==0,'run as root')
    os.umask(0o077)
    os.chdir(ROOT)
    STATE.mkdir(exist_ok=True)
    with open(STATE/'lock','a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        operate(action)
def operate(action):
    if action=='fetch': return fetch()
    if action=='pull':
        for svc in IMAGES:
            preflight()
            print(svc,pull(svc))
        return
    public=action in ('web','jobs')
    action={'web':'app','jobs':'worker'}.get(action,action)
    svc=action.removeprefix('undo-')
    require(svc in IMAGES,'pull | web | jobs | undo-worker | undo-app | fetch | app | worker')
    before=STATE/(svc+'.before')
    after=STATE/(svc+'.after')
    snapshot=STATE/(svc+'.compose')
    if action.startswith('undo-'):
        require(digest(snapshot)==digest(CONFIG),'compose changed, inspect manually')
        active=subprocess.run(['docker','inspect','-f','{{.Image}}','app-'+svc+'-1'],capture_output=True,text=True)
        if active.returncode==0:
            require(active.stdout.strip() in (before.read_text(),after.read_text()),'unexpected current image')
        return switch(svc,before.read_text())
    require(run('git','-c','safe.directory='+str(ROOT),'rev-parse','HEAD')=='8c30602993227928e74e90de98224abb70ac3485','base changed')
    if svc=='worker': require(current('app')==(STATE/'app.after').read_text(),'verify web first')
    preflight()
    old=current(svc)
    if before.exists():
        require(old==before.read_text() and digest(snapshot)==digest(CONFIG),'already deployed or state changed')
    else:
        shutil.copyfile(CONFIG,snapshot)
        before.write_text(old)
    run('docker','tag',old,'proba-before-'+svc+':'+old[7:19])
    target=pull(svc) if public else load(svc)
    after.write_text(target)
    try:
        switch(svc,target)
        if svc=='worker':
            run('docker','exec','app-worker-1','node','-e',"fetch('http://127.0.0.1:3000/api/health',{signal:AbortSignal.timeout(10000)}).then(r=>{if(r.status!==401)process.exit(1)})")
        if svc=='app':
            for i in range(7):
                try:
                    run('curl','-fsS','--max-time','15','https://proba-match.com/guides-football')
                    path='https://proba-match.com/guides-football/gambardella-fc-bondues-losc-tirage-novembre-2026'
                    html=run('curl','-fsS','--max-time','15',path)
                    if '<h1' in html and 'Bondues' in html and 'rel="canonical" href="'+path+'"' in html: break
                except subprocess.CalledProcessError: pass
                time.sleep(5)
            else: raise RuntimeError('public article failed')
    except (Exception,KeyboardInterrupt):
        print('Restoring previous image',svc)
        switch(svc,old)
        raise
    print('Healthy',svc,target)
if __name__=='__main__': main(sys.argv[1])
