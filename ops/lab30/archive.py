"""Archive only a stopped cache's single, unrotated json-file log. Never delete."""
import gzip,hashlib,os,stat,subprocess,sys,shutil,re,fcntl
from pathlib import Path
M=1048576
def need(v):
    if not v: raise ValueError()
def docker(*a):
    return subprocess.check_output(['docker','--host','unix:///var/run/docker.sock',*a],
        timeout=10,stderr=subprocess.DEVNULL,text=True).strip()
def stopped(cid):
    need(re.fullmatch('[a-f0-9]{64}',cid))
    fmt='{{.Id}} {{.State.Status}} {{.HostConfig.LogConfig.Type}} {{.LogPath}} {{index .Config.Labels "com.docker.compose.service"}}'
    actual,state,driver,path,service=docker('inspect','-f',fmt,cid).split()
    need((actual,state,driver,service)==(cid,'exited','json-file','cache'))
    root=Path(docker('info','--format','{{.DockerRootDir}}'))
    p=Path(path)
    need(p.is_absolute() and p.resolve()==p==root/'containers'/cid/(cid+'-json.log'))
    need(list(p.parent.glob(p.name+'*'))==[p])
    return p
def stamp(p):
    s=p.lstat()
    need(stat.S_ISREG(s.st_mode) and s.st_uid==os.geteuid() and s.st_nlink==1 and s.st_size>0)
    return s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns
def chunks(f):
    while True:
        b=f.read(M)
        if not b:return
        yield b
def archive(p,d,cid,check,limit=128*M):
    need(d.resolve()==d and d.is_dir() and d.stat().st_uid==os.geteuid() and stat.S_IMODE(d.stat().st_mode)==0o700)
    fd=os.open(d,os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        compress(p,d,cid,check,limit,fd)
    finally:os.close(fd)
def compress(p,d,cid,check,limit,fd):
    before=stamp(p)
    def space():need(shutil.disk_usage(d).free>=2176*M+2*M)
    space()
    tmp=d/(cid+'.gz.partial')
    final=d/(cid+'.json.gz')
    need(not os.path.lexists(final))
    h=hashlib.sha256()
    with tmp.open('xb') as out:
        os.fchmod(out.fileno(),0o600)
        with gzip.GzipFile(filename='',mode='wb',fileobj=out,compresslevel=3,mtime=0) as gz, p.open('rb') as src:
            for b in chunks(src):
                space();need(out.tell()+2*M<=limit)
                gz.write(b);h.update(b)
        out.flush();os.fsync(out.fileno());need(out.tell()<=limit)
    space()
    verify=hashlib.sha256()
    with gzip.open(tmp,'rb') as copy,p.open('rb') as src:
        for b in chunks(src):
            need(copy.read(len(b))==b)
            verify.update(b)
        need(copy.read(1)==b'')
    need(check()==p and stamp(p)==before and h.digest()==verify.digest())
    with tmp.open('rb') as f:
        compressed=hashlib.sha256()
        for b in chunks(f):compressed.update(b)
    need(not os.path.lexists(final))
    tmp.rename(final);os.fsync(fd)
    print('VERIFIED original bytes/sha256',before[2],h.hexdigest(),'gzip bytes/sha256',final.stat().st_size,compressed.hexdigest())
if __name__=='__main__':
    try:
        need(os.geteuid()==0 and len(sys.argv)==2)
        os.nice(15);os.umask(0o077)
        cid=sys.argv[1]
        archive(stopped(cid),Path('/root/proba-private-logs'),cid,lambda:stopped(cid))
    except Exception as e:sys.exit('STOP '+type(e).__name__)
