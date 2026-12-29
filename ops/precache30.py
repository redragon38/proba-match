"""KVM read-only preflight. No output of requests, env, private names or paths."""
import hashlib,json,os,re,shutil,signal,stat,subprocess,time,zlib
from pathlib import Path
M=1<<20
root=Path('/opt/proba-match/app')
known={'app','worker','scheduler','cache','caddy','app_default','app_nginx-cache','app_caddy-data','app_caddy-config'}
known.update('app-'+x+'-1' for x in list(known))
def need(ok):
    if not ok:raise ValueError()
def sha(b):return hashlib.sha256(b).hexdigest()
def name(v):return v if v in known else 'other-'+sha(v.encode())[:12]
def docker(*args):
    return subprocess.check_output(['docker','--host=unix:///var/run/docker.sock',*args],stderr=subprocess.DEVNULL,timeout=4,text=True).strip()
def attempt(k,f):
    try:f()
    except Exception as e:print(k,'INCOMPLETE',type(e).__name__,flush=True)
def config(p,label):
    need(p.is_absolute() and p.resolve()==p and stat.S_ISREG(p.stat().st_mode) and p.stat().st_size<262144)
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NOATIME)
    with os.fdopen(fd,'rb') as f:b=f.read(262144)
    print(label,sha(b),'inode',p.stat().st_ino,flush=True)
    if label=='nginx':
        print('cache directives',re.findall(rb'\b(?:max_size|inactive|min_free)=[0-9]+[mkghsd]?\b',b.lower())[:12],
              'stdout',bool(re.search(rb'(?m)^\s*access_log\s+/dev/stdout',b)))
    if label=='caddy':
        print('cache:8080 directives',len(re.findall(rb'(?m)^\s*reverse_proxy\s+cache:8080\s*$',b)))
def sample(p):
    # Only a bounded in-memory estimate, no file or text export.
    need(p.is_absolute() and p.resolve()==p and p.name==p.parent.name+'-json.log' and re.fullmatch('[a-f0-9]{64}',p.parent.name))
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NOATIME)
    with os.fdopen(fd,'rb',buffering=0) as f:
        st=os.fstat(fd)
        need(stat.S_ISREG(st.st_mode) and st.st_uid==0 and st.st_size>=8*M)
        n=st.st_size
        sizes=[]
        for i in range(8):
            b=os.pread(fd,M,(n-M)*i//7)
            need(len(b)==M)
            sizes.append(len(zlib.compress(b,3)))
        need(p.stat().st_ino==st.st_ino and p.stat().st_size>=n)
    print('cache log bytes',n,'sample bytes',8*M,'compressed bytes',sum(sizes),
          'estimate bytes',n*sum(sizes)//(8*M),'worst sample projected bytes',n*max(sizes)//M,flush=True)
def inspect(service):
    target='app-'+service+'-1'
    fields=['Id','Image','State.Status','State.OOMKilled','RestartCount','HostConfig.Memory','NetworkSettings.Networks','Mounts','HostConfig.LogConfig','LogPath','State.Pid']
    rows=docker('inspect','-f','\n'.join('{{json .'+x+'}}' for x in fields),target).splitlines()
    cid,img,state,oom,restarts,cap,nets,mounts,log,path,pid=map(json.loads,rows)
    need(re.fullmatch('[a-f0-9]{64}',cid) and re.fullmatch('sha256:[a-f0-9]{64}',img))
    health=docker('inspect','-f','{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}',cid)
    print(service,cid,img,state,health,'oom/restarts/memory',oom,restarts,cap,flush=True)
    for k,v in nets.items():
        print(name(k),v['NetworkID'],[name(a) for a in (v['Aliases'] or [])][:10])
    for m in mounts:
        if m['Type']=='volume':print('volume',name(m['Name']),'rw',m['RW'])
        for loc,host in [('/etc/caddy/Caddyfile',root/'Caddyfile'),('/etc/nginx/nginx.conf',root/'ops/nginx.conf')]:
            if loc==m['Destination']:
                actual=Path('/proc')/str(pid)/'root'/loc[1:]
                print('config bind expected',m['Source']==str(host),'rw',m['RW'],'same inode',actual.samefile(host))
    if service=='cache':
        c=log.get('Config') or {}
        print('json driver',log['Type']=='json-file','limit configured','max-size' in c,flush=True)
        if log['Type']=='json-file' and Path(path).parent.name==cid:sample(Path(path))
def main():
    need(os.geteuid()==0)
    signal.alarm(45);os.nice(15)
    mem=next(int(l.split()[1])//1024 for l in Path('/proc/meminfo').read_text().splitlines() if l.startswith('MemAvailable:'))
    print('UTC',int(time.time()),'RAM available MiB',mem,flush=True)
    need(mem>=512)
    for p,label in [(root/'Caddyfile','caddy'),(root/'ops/nginx.conf','nginx'),(root/'compose.production.yml','compose')]:
        attempt(label,lambda:config(p,label))
    for s in ('cache','caddy','app','worker','scheduler'):attempt(s,lambda:inspect(s))
    storage=Path(docker('info','-f','{{.DockerRootDir}}'))
    need(storage.is_absolute())
    free=min(shutil.disk_usage(p).free//M for p in (storage,root,Path('/root')))
    print('free MiB',free,'headroom',free-2176,'same fs',len({p.stat().st_dev for p in (storage,root,Path('/root'))})==1)
    print('END audit only; no authorization to switch')
if __name__=='__main__':
    try:main()
    except Exception as e:raise SystemExit('INCOMPLETE '+type(e).__name__)
