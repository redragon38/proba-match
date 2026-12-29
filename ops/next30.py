"""Validate pinned tar before staging. The CI job pins manifest SHA separately.
Offline files only. No Compose execution, no fetching, no deletion."""
import os,sys,hashlib,json,re,tarfile,shutil,subprocess,tempfile
from pathlib import Path
M=1<<20
runtime='64c3f43f399e2ee4c8efec1c515db363f77f461d8e1ffda05091a0890613983f'
base='sha256:4907a468da10d9a74aa67a32afc80059b7422af60b603467eb6d73f6a6a58d4a'
recipient='age1tudzmlsdgakne2crmaf7zm525y85uvt87ue3ffwlqatrtf6m6c8sqc6p7e'
def need(v):
    if not v:raise ValueError('verification failed')
def digest(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for b in iter(lambda:f.read(M),b''):h.update(b)
    return h.hexdigest()
def inspect(p,out=None):
    need(0<p.stat().st_size<12*M)
    paths=set();total=0;links=[];build=None
    with tarfile.open(p,'r:gz') as tf:
        for m in tf:
            k=m.name
            need(k not in paths and len(paths)<5000 and len(k)<512)
            need(k=='.next' or k.startswith('.next/'))
            need(all(x not in ('','.','..','.npmrc','id_rsa') and not x.startswith('.env') for x in k.split('/')))
            paths.add(k)
            total+=4096+((m.size+4095)//4096)*4096
            need(0<=m.size and total<=48*M)
            if m.issym():
                need(re.fullmatch(r'\.next/node_modules/@prisma/client-[a-f0-9]{16}',k) and m.linkname=='../../../node_modules/@prisma/client')
                links.append((k,m.linkname));continue
            need(m.isdir() or m.isfile())
            if m.isdir():
                if out:(out/k).mkdir(mode=0o755,exist_ok=False)
                continue
            b=tf.extractfile(m).read()
            need(len(b)==m.size and not re.search(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{40,}|ghp_[A-Za-z0-9]{36}|postgres(?:ql)?://[^/\s]+:[^/\s]+@',b))
            if k=='.next/BUILD_ID':
                build=b.decode().strip()
                need(re.fullmatch('[a-zA-Z0-9_-]{1,100}',build))
            if out:
                with (out/k).open('xb') as f:f.write(b)
                (out/k).chmod(0o644)
    need(build and len(links)==1 and '.next/server' in paths and '.next/static' in paths)
    for k,v in links:
        need(not any(x.startswith(k+'/') for x in paths))
        if out:(out/k).symlink_to(v)
    if out:
        for d in out.rglob('*'):
            if not d.is_symlink() and d.is_dir():d.chmod(0o755)
    return {'bytesCeiling':total,'build':build,'entries':len(paths)}
def manifest(p,c,rev):
    need(re.fullmatch('[0-9a-f]{40}',rev))
    return dict(inspect(p),base=base,runtime=runtime,target=rev,tar=digest(p),cipher=digest(c),cipherBytes=c.stat().st_size)
def write(p,data):
    with p.open('x') as f:json.dump(data,f,sort_keys=True)
def stage(directory,rev,pin):
    need(os.geteuid()==0 and directory.is_absolute() and directory.resolve()==directory)
    def private(p):
        need(p.resolve()==p and p.stat().st_uid==0 and not p.stat().st_mode&0o077)
    private(directory)
    c=directory/'delta.age';meta=directory/'release.json'
    key=Path('/opt/proba-match/web-20261228/recipient.key')
    for f in (c,meta,key):private(f);need(f.is_file() and f.stat().st_nlink==1)
    need(meta.stat().st_size<4096 and digest(meta)==pin and c.stat().st_size<13*M)
    info=json.loads(meta.read_text())
    need(info['target']==rev and digest(c)==info['cipher'] and info['cipherBytes']==c.stat().st_size)
    need(shutil.disk_usage(directory).free>=M*(2176+80+64))
    need(next(int(l.split()[1]) for l in Path('/proc/meminfo').read_text().splitlines() if l.startswith('MemAvailable:'))>=1408*1024)
    probe=Path('/opt/proba-match/web-20261228/tools/usr/bin/age')
    need(probe.resolve()==probe and probe.stat().st_uid==0 and not probe.stat().st_mode&0o022)
    out=directory/'payload'
    with tempfile.NamedTemporaryFile(dir=directory,buffering=0) as f:
        subprocess.run([str(probe),'-d','-i',str(key),str(c)],stdout=f,check=True,stderr=subprocess.DEVNULL)
        p=Path(f.name)
        need(digest(p)==info['tar'] and manifest(p,c,rev)==info)
        out.mkdir(mode=0o700)
        inspect(p,out)
    need(shutil.disk_usage(directory).free>=M*(2176+80))
    write(directory/'web.json',{'services':{'app':{'labels':{'com.proba.web.revision':rev,'com.proba.web.manifest':pin,'com.proba.web.build':info['build']},'volumes':[{'type':'bind','source':str(out/'.next'),'target':'/app/.next','read_only':True,'bind':{'create_host_path':False}}]}}})
    print('STAGED ONLY',rev,info['build'])
if __name__=='__main__':
    os.umask(0o077)
    try:
        if sys.argv[1]=='pack-ci' and os.getenv('GITHUB_ACTIONS')=='true':
            p=Path(sys.argv[2]);rev=sys.argv[3]
            inspect(p)
            c=Path('delta.age');meta=Path('release.json')
            with c.open('xb') as f:subprocess.run(['age','-r',recipient,str(p)],stdout=f,check=True)
            write(meta,manifest(p,c,rev));print('manifest SHA256',digest(meta),'cipher SHA256',digest(c))
        elif sys.argv[1]=='stage' and len(sys.argv)==5:stage(Path(sys.argv[2]),sys.argv[3],sys.argv[4])
        else:sys.exit('STOP unknown mode')
    except Exception as e:sys.exit('STOP '+type(e).__name__)

