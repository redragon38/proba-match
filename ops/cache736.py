"""Read-only Docker Engine builder inventory. No arguments or mutation endpoints."""
import datetime as dt,http.client,json,os,pathlib,re,shutil,signal,socket,subprocess
M=1<<20
def need(test):
    if not test: raise ValueError()
class Local(http.client.HTTPConnection):
    def connect(self):
        self.sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
        self.sock.settimeout(12)
        self.sock.connect('/var/run/docker.sock')
def read(path):
    conn=Local('localhost')
    try:
        conn.request('GET',path)
        r=conn.getresponse()
        need(r.status==200)
        buf=r.read(4*M+1)
        need(len(buf)<=4*M)
        return json.loads(buf)
    finally:conn.close()
def age(s,now):
    stamp=dt.datetime.fromisoformat(s.replace('Z','+00:00'))
    need(stamp.year>=2014 and stamp.tzinfo is not None)
    return (now-stamp).days
import collections,hashlib,stat,itertools
def inventory(rows,now):
    need(isinstance(rows,list) and len(rows)<=200)
    children=collections.Counter();parents={}
    for r in rows:
        ps=set((r.get('Parents') or [])+(r.get(' Parents') or []))
        if r.get('Parent'):ps.add(r['Parent'])
        need(r['ID'] not in parents)
        parents[r['ID']]=ps;children.update(ps)
    busy=sum(r.get('InUse') is not False for r in rows)
    print('records',len(rows),'busy or unknown',busy)
    total=0;review=[]
    for r in rows:
        if r.get('Shared') is not False or r.get('InUse') is not False:continue
        n=r['Size'];key=r['ID'];total+=max(0,n)
        kind=r.get('Type')
        if kind not in ('regular','internal','frontend','exec.cachemount','source.local','source.git.checkout'):kind='other'
        desc=next((tag for tag,pat in [('npm-ci',r'\bnpm ci\b'),('compile',r'\b(npm run build|next build)\b'),('copy',r'\bCOPY\b'),('deps',r'\bapt-get|npm install|apk add\b'),('base',r'\bFROM\b')] if re.search(pat,r.get('Description') or '',re.I)),'unknown')
        def days(k):
            try:return age(r[k],now)
            except (ValueError,TypeError,AttributeError,KeyError):return -1
        created,last=days('CreatedAt'),days('LastUsedAt')
        valid=bool(re.fullmatch('[a-z0-9]{20,64}',key))
        why=[k for k,b in [('id',not valid),('parent',children[key]>0),('type',kind!='regular'),('size',not 64*M<=n<=768*M),('step',desc not in ('compile','npm-ci')),('date',not 0<=last<=created),('recent',0<=last<7)] if b]
        print(key if valid else 'hidden',n//1024,'KiB',kind,desc,'days created/idle',created,last,'parents/children',len(parents[key]),children[key],'excluded',','.join(why) or 'none')
        if not busy and why in ([],['recent']) and n<=218*M:review.append(key)
    print('private unused KiB',total//1024,'reviewable',len(review))
    return review
def extra():
    for name,root,pattern in [('fonts','/var/cache/fontconfig',r'[a-f0-9]{32}-[a-z0-9_]+\.cache-\d+'),('ts','/opt/proba-match/app',r'tsconfig\.tsbuildinfo'),('webpack','/opt/proba-match/app/.next/cache/webpack/client-production',r'(index|\d+)\.pack(\.gz)?')]:
        p=pathlib.Path(root)
        if p.resolve()!=p or not p.is_dir():continue
        size=0
        with os.scandir(p) as scan:
            for f in itertools.islice(scan,300):
                if re.fullmatch(pattern,f.name):
                    st=f.stat(follow_symlinks=False)
                    if stat.S_ISREG(st.st_mode) and st.st_nlink==1:size+=st.st_blocks*512
        print(name,'sample KiB',size//1024)
    for name,args in [('images',['image','ls','-a','--no-trunc','--format','{{.ID}} {{.Repository}}:{{.Tag}}']),('containers',['ps','-a','--no-trunc','--format','{{.ID}} {{.Image}} {{.Names}}']),('volumes',['volume','ls','-q'])]:
        lines=subprocess.check_output(['docker','--host','unix:///var/run/docker.sock',*args],stderr=subprocess.DEVNULL,timeout=3).splitlines()
        print(name,len(lines),hashlib.sha256(b'\n'.join(sorted(lines))).hexdigest())
def main():
    os.nice(15);signal.alarm(20)
    version=read('/version')['ApiVersion']
    need(re.fullmatch(r'1\.\d+',version) and int(version[2:])>=42)
    root=subprocess.check_output(['docker','--host','unix:///var/run/docker.sock','info','--format','{{.DockerRootDir}}'],text=True,timeout=5,stderr=subprocess.DEVNULL).strip()
    need(os.path.isabs(root))
    base='/opt/proba-match/web-20261228'
    for label,p in [('web',base),('docker',root)]:
        print(label,'free MiB',shutil.disk_usage(p).free//M,'free inodes',os.statvfs(p).f_favail,flush=True)
    print('same filesystem',os.stat(base).st_dev==os.stat(root).st_dev,flush=True)
    ram=next(int(l.split()[1])//1024 for l in pathlib.Path('/proc/meminfo').read_text().splitlines() if l.startswith('MemAvailable:'))
    print('available RAM MiB',ram,flush=True)
    need(ram>=512)
    data=read('/v'+version+'/system/df?type=build-cache')
    need(not any(data.get(k) for k in ('Images','Containers','Volumes')))
    for key in inventory(data['BuildCache'],dt.datetime.now(dt.timezone.utc)):print('REVIEW ONLY',key)
    extra()
    print('No deletion; inventory does not prove inactivity')
if __name__=='__main__':
    try:main()
    except Exception as e:raise SystemExit('STOP '+type(e).__name__)
