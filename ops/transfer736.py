"""Deploy a verified encrypted web image only, never touch database or worker.
Run from an existing approved VPS shell, as root. No secrets in output.
"""
import fcntl, getpass, hashlib, json, os, re, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.parse, urllib.request, zipfile
from pathlib import Path

ROOT=Path('/opt/proba-match/app')
BASE=ROOT.parent/'web-20261228'
PREV=ROOT.parent/'verified-490989d'
CONFIG=ROOT/'compose.production.yml'
CADDY=ROOT/'Caddyfile'
OLD_WORKER='sha256:4cf368cff5a91fdffd6c8ed375a7e5a8892a9f449822f7d390520c646dc4572c'
OLD_COMMIT='8c30602993227928e74e90de98224abb70ac3485'
def require(ok,msg):
    if not ok: raise RuntimeError(msg)
def run(*args):
    return subprocess.check_output(args,text=True,timeout=270).strip()
def digest(path):
    with open(path,'rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
def current(service):
    return run('docker','inspect','-f','{{.Image}}','app-'+service+'-1')
def healthy(service):
    return run('docker','inspect','-f','{{.State.Health.Status}}','app-'+service+'-1')=='healthy'
def pin(value,size):
    require(re.fullmatch('[a-f0-9]{'+str(size)+'}',value),'invalid pin')
    return value
def cfg(override):
    return ['docker','compose','-p','app','-f',str(CONFIG),'-f',str(override),'-f',str(PREV/'worker.json')]

REV='736f897961b6f2451932c9e5dd0575e3a7446d67'
OLD='18f45cc81aa0bb0fd0d18819f5ee55aaee86bd8a'
ZIP='ab78419cf70c7db5a208763bf58ed93e66439f1969b00ae637780a2c128b62c4'
INNER='65a90de0ec3c093cc6f2ba566c33b84efc537793c1207f6b7f791f972c8dd531'
IMAGE='4907a468da10d9a74aa67a32afc80059b7422af60b603467eb6d73f6a6a58d4a'
SIZE=141943154
INBOX=BASE/('incoming-'+REV[:12]+'.zip')
STATE=BASE/('release-'+REV[:12])
BEFORE=BASE/('release-'+OLD[:12])/'app.json'
AFTER=STATE/'app.json'
TAG='proba-guides:'+REV
def capacity(extra):
    free=min(shutil.disk_usage(p).free for p in [BASE,run('docker','info','-f','{{.DockerRootDir}}')])
    mem=next(int(l.split()[1]) for l in Path('/proc/meminfo').read_text().splitlines() if l.startswith('MemAvailable:'))
    print('Free / required MiB',free>>20,(2*1024**3+extra+1048575)>>20,'RAM MiB',mem>>10)
    require(free>=2*1024**3+extra and mem>=1024**2,'insufficient resources')
def snapshot():
    return [run('docker','inspect','-f','{{.Id}} {{.Image}} {{.State.Running}} {{.RestartCount}}','app-'+s+'-1') for s in ['worker','scheduler','caddy','cache']]+[digest(p) for p in (CONFIG,CADDY,BEFORE,PREV/'worker.json')]
def check_image(tag,rev):
    meta=json.loads(run('docker','image','inspect',tag))[0]
    require(meta['Config']['Labels']['org.opencontainers.image.revision']==rev,'revision drift')
    return meta['Id']
def save(p,data):
    if p.exists(): require(p.read_bytes()==data,'state drift '+p.name)
    else:
        with p.open('xb') as f:
            f.write(data);f.flush();os.fsync(f.fileno())
def verify(dest=STATE/'web.zip'):
    require(not dest.is_symlink() and dest.is_file() and dest.stat().st_uid==0 and dest.stat().st_mode&0o7777==0o600,'unsafe ZIP')

    require(dest.stat().st_size==SIZE and digest(dest)==ZIP,'wrong ZIP')
    with zipfile.ZipFile(dest) as z:
        require(z.namelist()==['web.age'] and z.getinfo('web.age').file_size<SIZE,'wrong ZIP contents')
        with z.open('web.age') as src: require(src.readline(40)==b'age-encryption.org/v1\n','not age')
        with z.open('web.age') as src: require(hashlib.file_digest(src,'sha256').hexdigest()==INNER,'wrong age')
    print('VERIFIED ZIP',ZIP,'age',INNER)
URL='https://github.com/redragon38/proba-match/releases/download/tmp-seo-736f897961b6-18134256177/web.zip'
class SignedAsset(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        u=urllib.parse.urlsplit(newurl)
        require(req.full_url==URL and u.scheme=='https' and u.netloc=='release-assets.githubusercontent.com' and u.path.startswith('/github-production-release-asset/'),'unexpected redirect')
        return super().redirect_request(req,fp,code,msg,headers,newurl)
def download():
    if INBOX.exists() or INBOX.is_symlink():
        verify(INBOX);return
    client=urllib.request.build_opener(urllib.request.ProxyHandler({}),SignedAsset())
    with tempfile.NamedTemporaryFile(dir=BASE,prefix='.seo-') as tmp:
        os.fchmod(tmp.fileno(),0o600)
        with client.open(URL,timeout=45) as src:
            require(src.status==200 and int(src.headers.get('Content-Length','0'))==SIZE,'wrong length or status')
            start=time.monotonic()
            for chunk in iter(lambda:src.read(1024**2),b''):
                require(tmp.tell()+len(chunk)<=SIZE and time.monotonic()-start<240,'download bounds')
                tmp.write(chunk)
        tmp.flush();os.fsync(tmp.fileno())
        verify(Path(tmp.name))
        os.link(tmp.name,INBOX,follow_symlinks=False)
    verify(INBOX)
    print('RECEIVED',SIZE,ZIP,INNER)
def fetch():
    dest=STATE/'web.zip'
    if not dest.exists():
        require(INBOX.is_file() and not INBOX.is_symlink() and INBOX.stat().st_uid==0 and not INBOX.stat().st_mode&0o077,'supply private root-only ZIP')
        require(INBOX.stat().st_size==SIZE and digest(INBOX)==ZIP,'bad inbox')
        os.link(INBOX,dest,follow_symlinks=False)
    verify()

def load_image(state,rev,expected,inner,imageid):
    archive=state/'web.zip'
    require(digest(archive)==expected,'ZIP digest mismatch')
    age=shutil.which('age') or str(BASE/'tools/usr/bin/age')
    key=BASE/'recipient.key'
    require(key.is_file() and not key.is_symlink() and key.stat().st_uid==0 and key.stat().st_mode&0o077==0,'unsafe recipient key')
    with zipfile.ZipFile(archive) as z, tempfile.TemporaryFile(dir=state,buffering=0) as encrypted, tempfile.TemporaryFile(dir=state,buffering=0) as tar:
        require(z.namelist()==['web.age'],'unexpected ZIP members')
        i=z.getinfo('web.age'); require(i.file_size<250_000_000,'bad age size')
        with z.open(i) as src: shutil.copyfileobj(src,encrypted)
        encrypted.seek(0); require(encrypted.read(len(b'age-encryption.org/v1\n'))==b'age-encryption.org/v1\n','not age encrypted'); encrypted.seek(0)
        require(hashlib.file_digest(encrypted,'sha256').hexdigest()==inner,'ciphertext digest mismatch'); encrypted.seek(0)
        # Complete authentication/decryption before calling docker load.
        subprocess.run([age,'--decrypt','-i',str(key)],stdin=encrypted,stdout=tar,check=True)
        require(tar.tell()<SIZE,'unexpected compressed image size');tar.seek(0)
        require(tar.read(2)==b'\x1f\x8b','not gzip');tar.seek(0)
        os.lseek(tar.fileno(),0,os.SEEK_SET) # Child process consumes the actual descriptor offset.
        encrypted.close()
        capacity(600*1024**2)
        subprocess.run(['docker','load'],stdin=tar,check=True)
    tag='proba-guides:'+rev
    meta=json.loads(run('docker','image','inspect',tag))[0]
    require(meta['Id']=='sha256:'+imageid,'image fingerprint mismatch')
    require(meta['Architecture']=='amd64' and meta['Os']=='linux','wrong image platform')
    require(meta['Config']['Labels']['org.opencontainers.image.revision']==rev,'revision mismatch')
    allow={'PATH','NODE_VERSION','YARN_VERSION','NODE_ENV','NEXT_TELEMETRY_DISABLED','PORT','HOSTNAME'}
    require(all(v.split('=',1)[0] in allow for v in meta['Config']['Env']),'unexpected image environment')
    return meta['Id']

def switch(override,target):
    run(*cfg(override),'config','-q')
    subprocess.run(cfg(override)+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150','app'],check=True)
    require(current('app')==target and current('worker')==OLD_WORKER and healthy('app') and healthy('worker'),'post-switch health or image mismatch')


def main():
    global OLD,BEFORE
    os.umask(0o077)
    require(os.getuid()==0 and len(sys.argv)==2,'root: check fetch stage deploy rollback')
    os.chdir(ROOT)
    act=sys.argv[1]
    require(act in ('check','download','fetch','stage','deploy','rollback'),'invalid action')
    require(sys.version_info>=(3,11),'Python 3.11 required')
    require(BASE.resolve()==BASE and BASE.stat().st_uid==0 and not BASE.stat().st_mode&0o022,'unsafe base')
    if STATE.exists() or STATE.is_symlink():
        require(STATE.resolve()==STATE and STATE.stat().st_uid==0 and not STATE.stat().st_mode&0o077,'unsafe state')
    lock=os.open(BASE/'rollout.lock' if (BASE/'rollout.lock').exists() else BASE,os.O_RDONLY)
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    record=STATE/'from'
    if record.exists(): OLD=record.read_text().strip()
    else:
        OLD=run('docker','inspect','-f','{{index .Config.Labels "org.opencontainers.image.revision"}}','app-app-1')
    require(OLD in ['18f45cc81aa0bb0fd0d18819f5ee55aaee86bd8a','3af665179ecc80b1e189091bb6a201deabfa5c11'],'unknown previous revision')
    BEFORE=BASE/('release-'+OLD[:12])/'app.json'
    oldtag=json.loads(BEFORE.read_text())['services']['app']['image']
    oldid=check_image(oldtag,OLD)
    require(current('worker')==OLD_WORKER and healthy('worker'),'worker drift')
    run(*cfg(BEFORE),'config','-q')
    snap=snapshot()
    require(all(' true ' in x for x in snap[:4]),'stopped dependency')
    def unchanged(): require(snapshot()==snap,'dependency or config drift')
    if act=='rollback':
        require(current('app') in (oldid,'sha256:'+IMAGE),'unknown web')
        switch(BEFORE,oldid);unchanged();print('RESTORED',OLD);return
    require(current('app')==oldid and healthy('app'),'unexpected current web')
    require(run('uname','-m')=='x86_64' and digest(PREV/'app.compose')==digest(CONFIG),'platform or compose drift')
    key=BASE/'recipient.key'
    require(key.is_file() and not key.is_symlink() and key.stat().st_uid==0 and not key.stat().st_mode&0o077,'key permissions')
    require(shutil.which('age') or os.access(BASE/'tools/usr/bin/age',os.X_OK),'age unavailable')
    capacity(0 if act=='deploy' else 600*1024**2+SIZE+(0 if (STATE/'web.zip').exists() or INBOX.exists() else SIZE))
    if act=='check': print('PREFLIGHT OK',oldid);return
    if act=='download': download();unchanged();return
    STATE.mkdir(exist_ok=True)
    save(record,OLD.encode())
    save(STATE/'baseline.json',json.dumps([oldid,snap]).encode())
    if act=='fetch': fetch();unchanged();return
    verify()
    if act=='stage':
        tags=run('docker','image','ls','--no-trunc','--format','{{.ID}}',TAG)
        require(tags in ('','sha256:'+IMAGE),'tag collision')
        if not tags: load_image(STATE,REV,ZIP,INNER,IMAGE)
        save(AFTER,json.dumps({'services':{'app':{'image':TAG}}}).encode())
        save(STATE/'previous.json',BEFORE.read_bytes())
    require(json.loads(AFTER.read_text())=={'services':{'app':{'image':TAG}}},'override drift')
    require(check_image(TAG,REV)=='sha256:'+IMAGE,'image drift')
    run(*cfg(AFTER),'config','-q')
    capacity(0);unchanged()
    require(current('app')==oldid,'web drift')
    if act=='stage': print('READY',REV);return
    try:
        switch(AFTER,'sha256:'+IMAGE);unchanged()
        print('HEALTHY',REV)
    except BaseException:
        switch(BEFORE,oldid);unchanged();print('RESTORED',OLD);raise

if __name__=='__main__':
    try: main()
    except Exception as e:
        # The signed URL is never included in the raised messages; subprocess diagnostics may be printed separately.
        print('FAILED:',str(e) if isinstance(e,RuntimeError) else type(e).__name__,file=sys.stderr)
        sys.exit(1)
