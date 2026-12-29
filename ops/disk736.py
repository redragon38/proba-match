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
def inventory(rows,now):
    need(isinstance(rows,list))
    parents=set()
    for r in rows:
        for k in ('Parents',' Parents'):
            v=r.get(k) or []
            need(isinstance(v,list))
            parents.update(v)
        parents.add(r.get('Parent'))
    out=[]; total=0; private=0
    for r in rows:
        size=r['Size']
        if type(size)!=int or size<=0:continue
        total+=size
        if r.get('Shared') is not False or r.get('InUse') is not False:continue
        private+=size
        key=r['ID']
        if key in parents or not re.fullmatch('[a-z0-9]{20,64}',key):continue
        if r.get('Type')!='regular' or not 64*M<=size<=768*M:continue
        if not r.get('LastUsedAt') or not r.get('CreatedAt'):continue
        days=min(age(r['LastUsedAt'],now),age(r['CreatedAt'],now))
        if days<7:continue
        if not re.search(r'\bnpm (?:ci|run build)\b|\bnext build\b',r.get('Description','')):continue
        out.append((size//M,days,key))
    print('records',len(rows),'reported MiB',total//M,'private unused MiB',private//M,'reviewable',len(out))
    return sorted(out,reverse=True)[:3]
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
    for mib,days,key in inventory(data['BuildCache'],dt.datetime.now(dt.timezone.utc)):
        print('REVIEW ONLY',key,mib,'MiB',days,'days')
    print('No deletion. Sizes are estimates.')
if __name__=='__main__':
    try:main()
    except Exception as e:raise SystemExit('STOP inventory unavailable '+type(e).__name__)
