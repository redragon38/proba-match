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
OLD_APP='sha256:85e0824adcfbae6b44b90476f6e2c22f593780e2ace0625de58eb3d1f29f49fc'
OLD_WORKER='sha256:4cf368cff5a91fdffd6c8ed375a7e5a8892a9f449822f7d390520c646dc4572c'
OLD_COMMIT='8c30602993227928e74e90de98224abb70ac3485'
ORIGIN='https://proba-match.com'
NEW_ARTICLES=[
 'coventry-chelsea-triple-joao-pedro-27-decembre-2026',
 'manchester-united-nottingham-forest-27-decembre-2026',
 'crystal-palace-arsenal-disasi-27-decembre-2026',
 'losc-rio-mavuba-staff-diego-nogales-28-decembre-2026',
 'troyes-rennes-entrainement-31-decembre-2026',
]
OLD_ARTICLE='gambardella-fc-bondues-losc-tirage-novembre-2026'
OLD_PATH='/equipe/manchester-city-fc-5db9065c'
NEW_PATH='/equipe/manchester-city-fc-fc24e65d'

# Pinned values supplied through command line only after CI passes.
def require(ok,msg):
    if not ok: raise RuntimeError(msg)
def run(*args):
    return subprocess.check_output(args,text=True,timeout=45).strip()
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
def check_preflight(state):
    require(os.getuid()==0,'run as root')
    require(not BASE.is_symlink() and BASE.stat().st_uid==0,'bad key directory')
    require(not state.is_symlink() and state.stat().st_uid==0,'bad state directory')
    require(run('git','-c','safe.directory='+str(ROOT),'rev-parse','HEAD')==OLD_COMMIT,'source checkout differs')
    require(current('app')==OLD_APP and current('worker')==OLD_WORKER,'production image differs')
    require(healthy('app') and healthy('worker'),'containers not healthy')
    require(digest(PREV/'app.compose')==digest(CONFIG),'compose changed since verified deployment')
    require(shutil.disk_usage(state).free>2*1024**3,'less than 2 GiB free')
    mem=next(int(l.split()[1]) for l in Path('/proc/meminfo').read_text().splitlines() if l.startswith('MemAvailable:'))
    require(mem>=1024**2,'less than 1 GiB available')
    run(*cfg(PREV/'app.json'),'config','-q')
    require(run('uname','-m')=='x86_64','amd64 required')

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None

def fetch_archive(state, expected):
    dest=state/'web.zip'
    if dest.exists() and digest(dest)==expected:
        print('Encrypted ZIP already verified'); return
    # Accept only the supplied signed HTTPS URL to the file host; entered as hex without echo.
    print('Preflight OK; the encrypted archive URL must be entered on the terminal.',flush=True)
    raw=getpass.getpass('Paste URL encoded as hexadecimal (hidden): ')
    try:
        url=bytes.fromhex(raw).decode('utf-8'); parsed=urllib.parse.urlsplit(url)
    except (ValueError,UnicodeError): raise RuntimeError('invalid URL encoding') from None
    require(parsed.scheme=='https' and parsed.hostname=='sdmntprdenmarkeast.oaiusercontent.com' and not parsed.username and not parsed.password and parsed.port in (None,443),'unexpected download host')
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
        require(tar.tell()<250_000_000,'unexpected compressed image size');tar.seek(0)
        require(tar.read(2)==b'\x1f\x8b','not gzip');tar.seek(0)
        os.lseek(tar.fileno(),0,os.SEEK_SET) # Child process consumes the actual descriptor offset.
        subprocess.run(['docker','load'],stdin=tar,check=True)
    tag='proba-guides:'+rev
    meta=json.loads(run('docker','image','inspect',tag))[0]
    require(meta['Id']=='sha256:'+imageid,'image fingerprint mismatch')
    require(meta['Architecture']=='amd64' and meta['Os']=='linux','wrong image platform')
    require(meta['Config']['Labels']['org.opencontainers.image.revision']==rev,'revision mismatch')
    allow={'PATH','NODE_VERSION','YARN_VERSION','NODE_ENV','NEXT_TELEMETRY_DISABLED','PORT','HOSTNAME'}
    require(all(v.split('=',1)[0] in allow for v in meta['Config']['Env']),'unexpected image environment')
    return meta['Id']

def candidate_caddy(data):
    text=data.decode('utf-8')
    default='redir https://proba-match.com{uri} permanent'; rule='redir '+OLD_PATH+' '+ORIGIN+NEW_PATH+' 301'
    if rule in text: return data
    require(text.count(default)==1,'ambiguous www redirect')
    lines=text.splitlines(keepends=True)
    matches=[i for i,line in enumerate(lines) if line.strip()==default]
    require(len(matches)==1,'unexpected redirect syntax')
    i=matches[0]; indent=lines[i][:len(lines[i])-len(lines[i].lstrip())]
    require('www.proba-match.com {' in ''.join(lines[:i]),'www site not found')
    lines.insert(i,indent+rule+'\n')
    return ''.join(lines).encode()

def write_same_inode(path,data):
    require(path.is_file() and not path.is_symlink(),'unexpected Caddyfile')
    with open(path,'r+b') as out:
        out.write(data);out.truncate();out.flush();os.fsync(out.fileno())

def bound_caddy_hash():
    return hashlib.sha256(subprocess.check_output(['docker','exec','app-caddy-1','cat','/etc/caddy/Caddyfile'])).hexdigest()

def change_caddy(state,original):
    backup=state/'Caddyfile.before'
    require(not backup.exists(),'Caddy backup already exists; inspect first')
    require(bound_caddy_hash()==hashlib.sha256(original).hexdigest(),'Caddy bind differs')
    backup.write_bytes(original)
    candidate=candidate_caddy(original); path=state/'Caddyfile.candidate';path.write_bytes(candidate)
    dest='/tmp/proba-deploy-candidate'
    run('docker','cp',str(path),'app-caddy-1:'+dest)
    run('docker','exec','app-caddy-1','caddy','validate','--config',dest,'--adapter','caddyfile')
    # Preserve the bind mount inode (rename is not safe for a file mount).
    write_same_inode(CADDY,candidate)
    require(bound_caddy_hash()==hashlib.sha256(candidate).hexdigest(),'updated Caddy bind differs')
    run('docker','exec','app-caddy-1','caddy','reload','--config','/etc/caddy/Caddyfile','--adapter','caddyfile')

def restore_caddy(original):
    write_same_inode(CADDY,original)
    run('docker','exec','app-caddy-1','caddy','validate','--config','/etc/caddy/Caddyfile','--adapter','caddyfile')
    run('docker','exec','app-caddy-1','caddy','reload','--config','/etc/caddy/Caddyfile','--adapter','caddyfile')

def switch(override,target):
    run(*cfg(override),'config','-q')
    subprocess.run(cfg(override)+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150','app'],check=True)
    require(current('app')==target and current('worker')==OLD_WORKER and healthy('app') and healthy('worker'),'post-switch health or image mismatch')

def http(url):
    req=urllib.request.Request(url,headers={'User-Agent':'ProbaMatchDeploy/1.0','Accept':'text/html'})
    with urllib.request.urlopen(req,timeout=25) as r:
        return r.status,r.read(4_000_000).decode('utf-8','replace'),r.geturl()

def check_articles():
    for slug in [OLD_ARTICLE]+NEW_ARTICLES:
        p=ORIGIN+'/guides-football/'+slug
        code,html,final=http(p)
        require(code==200 and final==p and '<h1' in html and 'rel="canonical" href="'+p+'"' in html,'article HTTP/content/canonical failed: '+slug)
        require('name="robots" content="noindex' not in html,'article noindex: '+slug)
        print('Article 200',slug,flush=True)
    # Test the newly deployed app's sitemap directly; reverse-proxy cache may still hold the previous generation.
    sitemap=run('docker','exec','app-app-1','node','-e',
      "fetch('http://127.0.0.1:3000/sitemap.xml',{signal:AbortSignal.timeout(20000)}).then(async r=>{if(!r.ok)process.exit(1);console.log(await r.text())}).catch(()=>process.exit(1))")
    require(all(ORIGIN+'/guides-football/'+x in sitemap for x in NEW_ARTICLES),'new application sitemap missing guides')

def check_redirect():
    for host in ['https://proba-match.com','https://www.proba-match.com']:
        try: urllib.request.build_opener(NoRedirect()).open(host+OLD_PATH,timeout=20)
        except urllib.error.HTTPError as e:
            require(e.code==301 and e.headers.get('Location')==ORIGIN+NEW_PATH,'old Manchester URL not direct 301')
        else: raise RuntimeError('old Manchester URL did not redirect')
    code,html,final=http(ORIGIN+NEW_PATH)
    require(code==200 and 'Manchester City' in html and final==ORIGIN+NEW_PATH,'Manchester City target missing')

def deploy(state,rev,expected,inner,imageid):
    check_preflight(state); require(not (state/'deployed').exists(),'release already marked deployed')
    target=load_image(state,rev,expected,inner,imageid)
    override=state/'app.json'; run('docker','tag',target,'proba-verified-app:'+target[7:19])
    override.write_text(json.dumps({'services':{'app':{'image':'proba-verified-app:'+target[7:19]}}}))
    orig=CADDY.read_bytes(); require(bound_caddy_hash()==digest(CADDY),'Caddyfile mismatch')
    shutil.copyfile(CONFIG,state/'compose.before'); (state/'app.before').write_text(OLD_APP)
    (state/'app.after').write_text(target)
    run('docker','tag',OLD_APP,'proba-before-app:'+OLD_APP[7:19])
    attempted=False
    changed=False
    try:
        attempted=True; switch(override,target)
        # Proxy DNS may need a little time following app recreation.
        for _ in range(5):
            try: check_articles();break
            except (RuntimeError,urllib.error.URLError,TimeoutError): time.sleep(12)
        else: raise RuntimeError('article/sitemap smoke did not pass')
        changed=True; change_caddy(state,orig); check_redirect()
    except (Exception,KeyboardInterrupt):
        print('Deployment failed, restoring previous configuration',flush=True)
        if changed:
            try: restore_caddy(orig)
            except Exception: print('Caddy rollback requires inspection',flush=True)
        if attempted: switch(PREV/'app.json',OLD_APP)
        raise
    (state/'deployed').write_text(rev+'\n');print('DEPLOYED',rev,target,'worker unchanged')

def main():
    require(len(sys.argv)==6,'usage: action rev ZIP_SHA age_SHA imageID')
    action,rev,expected,inner,imageid=sys.argv[1:]
    pin(rev,40);pin(expected,64);pin(inner,64);pin(imageid,64)
    os.umask(0o077);require(os.getuid()==0,'run as root');os.chdir(ROOT)
    state=BASE/('release-'+rev[:12]);state.mkdir(exist_ok=True)
    with open(BASE/'rollout.lock','a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if action=='fetch': check_preflight(state);fetch_archive(state,expected)
        elif action=='deploy': deploy(state,rev,expected,inner,imageid)
        else: raise RuntimeError('invalid action')

if __name__=='__main__':
    try: main()
    except Exception as e:
        # The signed URL is never included in the raised messages; subprocess diagnostics may be printed separately.
        print('FAILED:',str(e) if isinstance(e,RuntimeError) else type(e).__name__,file=sys.stderr)
        sys.exit(1)
