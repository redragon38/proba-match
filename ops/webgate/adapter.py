"""Web-only local adapter. No network listener. Run installed copy with -I -B."""
import os,json,sys,time,fcntl,stat,subprocess,hashlib,re,tempfile,shutil,math
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=Path('/var/lib/pm-web')
CONF=Path('/etc/pm-web')
BASE=Path('/opt/proba-match')
INITIAL='559ff478b1a9c227a01120800f688f339a3ad36a'
FIRST=BASE/'web-20261230-seo'
FILES=[BASE/'app/compose.production.yml',BASE/'verified-490989d/worker.json',BASE/'web-20261228/release-736f897961b6/app.json']
AGE=BASE/'web-20261228/tools/usr/bin/age'
def need(x):
    if not x:raise ValueError()
def secure(p,private=False):
    for d in reversed(p.parents):
        s=d.lstat()
        need(stat.S_ISDIR(s.st_mode) and s.st_uid==0 and not s.st_mode&0o022)
    s=p.lstat()
    need(s.st_uid==0 and not s.st_mode&(0o077 if private else 0o022))
    need(stat.S_ISDIR(s.st_mode) or (stat.S_ISREG(s.st_mode) and s.st_nlink==1))
    return p
def sha(p):return hashlib.sha256(secure(p).read_bytes()).hexdigest()
def obj(p):return json.loads(secure(p,True).read_bytes())
def verify_install():
    secure(ROOT,True)
    pins=obj(CONF/'pins')
    for p in [HERE/x for x in ('adapter.py','receiver.py','pilot559.py','next30.py')]+FILES+[AGE,CONF/'publisher.pem']:
        need(sha(p)==pins[str(p)])
    need(sha(HERE/'next30.py')=='e9bb5746c43c5cdf6eac8b1e8596aca96905249cbc889df3554af2d0c9b1b15d')
    secure(BASE/'web-20261228/recipient.key',True)
    secure(CONF/'publisher.pem')
    for p in ROOT.iterdir():secure(p,True)
    for name in ('gate.lock','lock','sample.lock','audit'):
        need(not (ROOT/name).exists() or (ROOT/name).is_file())
if __name__=='__main__':
    try:verify_install()
    except Exception:sys.exit('REFUSED installation')
sys.path.insert(0,str(HERE))
import receiver as r, pilot559 as pilot, next30
def lock(name):
    f=(ROOT/name).open('a')
    fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
    return f
def folder(rev):
    need(re.fullmatch('[0-9a-f]{40}',rev))
    return FIRST if rev==INITIAL else ROOT/rev
def fingerprint(d):
    h=hashlib.sha256()
    for p in sorted(d.rglob('*')):
        rel=str(p.relative_to(d))
        if p.is_symlink():
            need(p.lstat().st_uid==0 and re.fullmatch(r'node_modules/@prisma/client-[0-9a-f]{16}',rel)
                 and os.readlink(p)=='../../../node_modules/@prisma/client')
            val='link'
        else:val='dir' if secure(p).is_dir() else sha(p)
        h.update(json.dumps([rel,val]).encode())
    return h.hexdigest()
def identity(rev):
    d=secure(folder(rev),True)
    pin,tree=obj(ROOT/'revisions')[rev]
    need(fingerprint(d/'payload/.next')==tree)
    need(sha(d/'release.json')==pin)
    m=obj(d/'release.json')
    need(m['base']==r.BASE and m['target']==rev and m['runtime']==r.RUNTIME)
    if rev==INITIAL:need((rev,pin,m['build'],str(d))==ORIGINAL)
    pilot.WEB_DELTA=(rev,pin,m['build'],str(d))
    return d,m
ORIGINAL=pilot.WEB_DELTA
def moment(rev):
    identity(rev)
    ids,cpu,ram,disk=pilot.snapshot()
    return [time.time(),time.monotonic(),r.digest(json.dumps(ids).encode()),cpu,ram,disk]
def sample():
    with lock('sample.lock'):
        s=obj(ROOT/'state')
        need('pending' not in s)
        point=moment(s['current'])
        h=obj(ROOT/'history') if (ROOT/'history').exists() else []
        r.write(ROOT,'history',(h+[point])[-11:])
def stability(h,live):
    need(len(h)==11 and 600<=h[-1][1]-h[0][1]<=605)
    need(0<=live[1]-h[-1][1]<=45)
    peak=0
    for i,b in enumerate(h+[live]):
        need(b[2]==live[2] and abs(b[0]-live[0]-b[1]+live[1])<=2)
        need(b[4]>=1536 and b[5]>=2324)
        if i:
            a=h[i-1]
            if i<=10:need(55<=b[1]-a[1]<=65 and abs(b[1]-h[0][1]-60*i)<=5)
            delta=[v-u for u,v in zip(a[3],b[3])]
            need(len(delta)==8 and min(delta)>=0)
            if not sum(delta):need(i==11);continue
            peak=max(peak,math.ceil(100*(sum(delta)-delta[3])/sum(delta)))
    need(peak<50)
    return dict(samples=11,window_s=int(h[-1][1]-h[0][1]),utc=int(h[-1][0]),cpu_pct=peak,
        ram_mib=min(x[4] for x in h+[live]),free_mib=min(x[5] for x in h+[live]),oom_delta=0,restarts_delta=0)
def peers():
    names=[x for x in pilot.names if x!='app-app-1']
    s=pilot.docker('inspect','-f',pilot.ROW_FORMAT,*names)
    need(len(s.splitlines())==5)
    return r.digest(s.encode())
def clear():
    proof=obj(CONF/'ovh-clear')
    need(proof['maintenance'] is False and 0<=time.time()-proof['utc']<=45)
    need(not os.path.lexists(CONF/'hold'))
def probe(t):
    clear()
    rev=t['prior']
    p=stability(obj(ROOT/'history'),moment(rev))
    ph=peers()
    if (ROOT/'transaction').exists() and obj(ROOT/'transaction')['seq']==t['seq']:
        need(obj(ROOT/'transaction')['peers']==ph)
    else:r.write(ROOT,'transaction',dict(seq=t['seq'],peers=ph))
    return dict(p,base=r.BASE,runtime=r.RUNTIME,current=rev,healthy=True,stable=True,maintenance=False,ovh_checked=True)
def stage(t):
    rev=t['target']
    d=folder(rev)
    need(rev!=INITIAL)
    refs=obj(ROOT/'revisions')
    if rev in refs:
        need(refs[rev][0]==t['manifest'])
        return
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        src=Path(tmp)
        for name in ('release.json','delta.age'):
            shutil.copyfile(secure(ROOT/name,True),src/name)
        next30.stage(src,rev,t['manifest'])
        # Never reuse the temporary absolute source in Compose.
        cfg=obj(src/'web.json')
        cfg['services']['app']['volumes'][0]['source']=str(d/'payload/.next')
        r.write(src,'web.json',cfg)
        for p in sorted(src.rglob('*'),reverse=True)+[src]:
            if not p.is_symlink():
                fd=os.open(secure(p),os.O_RDONLY)
                os.fsync(fd)
                os.close(fd)
        need(not d.exists())
        src.rename(d)
    refs[rev]=[t['manifest'],fingerprint(d/'payload/.next')]
    r.write(ROOT,'revisions',refs)
def compose(rev):
    d,m=identity(rev)
    override=d/'web.json'
    labels={'com.proba.web.revision':rev,'com.proba.web.manifest':sha(d/'release.json'),'com.proba.web.build':m['build']}
    mount=dict(type='bind',source=str(d/'payload/.next'),target='/app/.next',read_only=True,bind={'create_host_path':False})
    need(obj(override)==dict(services=dict(app=dict(labels=labels,volumes=[mount]))))
    pilot.verify_web(list(labels.values()),[dict(Type='bind',Source=mount['source'],Destination='/app/.next',RW=False)])
    cmd=['/usr/bin/docker','--host=unix:///var/run/docker.sock','compose','-p','app']
    for p in FILES+[override]:cmd.extend(['-f',str(secure(p))])
    selected=pilot.docker(*cmd[2:],'config','--images','app')
    need(pilot.docker('image','inspect','-f','{{.Id}}',selected)==r.BASE)
    cmd+=['up','-d','--no-build','--pull','never','--no-deps','--force-recreate','--wait','--wait-timeout','120','app']
    subprocess.run(cmd,check=True,timeout=180,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                   cwd=BASE/'app',env={'PATH':'/usr/bin:/bin','HOME':'/root'})
def activate(rev,reverting=False):
    if not reverting:
        clear()
        need(peers()==obj(ROOT/'transaction')['peers'])
    compose(rev)
    moment(rev)
    pilot.docker('exec','app-app-1','node','-e',
        "fetch('http://127.0.0.1:3000/guides-football',{redirect:'error'}).then(async x=>{if(x.status!==200||!(await x.text()).includes('<h1'))process.exit(1)}).catch(()=>process.exit(1))")
    return dict(current=rev,healthy=True,peers_same=peers()==obj(ROOT/'transaction')['peers'])
def local(k,t):
    if k=='probe':return probe(t)
    if k=='stage':return stage(t)
    if k=='switch':return activate(t['target'])
    if k=='rollback':return activate(t['current'],True)
    raise ValueError()

def fetch(name,limit):
    # Separate unprivileged process, no token or implicit configuration.
    url='https://github.com/redragon38/proba-match/releases/download/pm-web-approved/'+name
    need(name in ('ticket','ticket.sig','release.json','delta.age'))
    with tempfile.TemporaryFile(dir=ROOT) as f:
        subprocess.run(['/usr/bin/curl','-q','--silent','--fail','--proto','=https','--proto-redir','=https',
          '--location','--max-redirs','2','--max-time','25','--max-filesize',str(limit),url],
          user=65534,group=65534,extra_groups=[],cwd='/',env={},timeout=30,stdout=f,stderr=subprocess.DEVNULL,check=True)
        f.seek(0)
        data=f.read(limit+1)
        need(0<len(data)<=limit)
        return data
def receive():
    with lock('gate.lock'):
        state=obj(ROOT/'state')
        if 'pending' not in state:
            clear()
            stability(obj(ROOT/'history'),moment(state['current']))
            with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
                files={'ticket':2048,'ticket.sig':64,'release.json':4096,'delta.age':13*1048576}
                for name,limit in files.items():
                    (Path(tmp)/name).write_bytes(fetch(name,limit))
                    if name=='ticket.sig':
                        # Reject identical last ticket before fetching large files.
                        need(not (ROOT/'last').exists() or obj(ROOT/'last')['sha']!=sha(Path(tmp)/'ticket'))
                r.authorize(Path(tmp),CONF/'publisher.pem',state)
                for name in files:os.replace(Path(tmp)/name,ROOT/name)
        result=r.cycle(ROOT,CONF/'publisher.pem',local)
        if result in ('accepted','rolled-back'):r.write(ROOT,'last',dict(sha=sha(ROOT/'ticket')))
        return result
if __name__=='__main__':
    os.umask(0o077)
    try:
        need(os.getuid()==0)
        if sys.argv[1:]==['sample']:sample();sys.exit(0)
        need(sys.argv[1:]==['receive'])
        result=receive()
    except Exception:result='refused-or-recovery-required'
    with (ROOT/'audit').open('a+') as f:
        if f.tell()>65536:f.truncate(0)
        f.write(str(int(time.time()))+' '+result+'\n')
    print(result)
    sys.exit(0 if result in ('accepted','recovered') else 1)
