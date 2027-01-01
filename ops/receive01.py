"""Offline receipt only. Never runs Docker, network requests or service commands."""
import hashlib, json, os, sys, zipfile
from pathlib import Path

rev='50652883f563183ae0746dfe339e23ea54db869f'
archive='be8f9d5898b3d009fd25792aa983926eb0f350c4884d2d176d661e18bbb136d1'
manifest='56dd22ce1713a9896d910a915bf6e1fcf891ed7942f96c4be2c97fdcbd703f68'
cipher='636d64d855f342a5000696a4896670c72f6a9663cf4aaf7c4171ffed5db350a3'
root=Path('/opt/proba-match/web-20270101')
files={'release.json':(470,manifest),'delta.age':(2450211,cipher)}

def need(ok):
    if not ok: raise ValueError()

def digest(b):
    return hashlib.sha256(b).hexdigest()

def verify(p):
    need(p.is_file() and not p.is_symlink() and p.stat().st_size==2450929)
    raw=p.read_bytes()
    need(digest(raw)==archive)
    from io import BytesIO
    with zipfile.ZipFile(BytesIO(raw)) as z:
        need(sorted(z.namelist())==sorted(files))
        out={}
        for key,(size,pin) in files.items():
            need(z.getinfo(key).file_size==size)
            out[key]=z.read(key)
            need(digest(out[key])==pin)
    meta=json.loads(out['release.json'])
    need(meta['target']==rev and meta['cipher']==cipher and meta['build']=='_RQO1EcCQZCo-MBp5hnsZ')
    return out

def receive():
    os.umask(0o077)
    need(os.geteuid()==0 and root.resolve(strict=True)==root)
    for path in (root,root/'web.zip'):
        st=path.lstat()
        need(st.st_uid==0 and not st.st_mode&0o077)
    need(root.is_dir() and (root/'web.zip').stat().st_nlink==1)
    need(all(not os.path.lexists(root/k) for k in [*files,'web.json','payload']))
    v=os.statvfs(root)
    need(v.f_bavail*v.f_frsize>=2324*1048576)
    need(int(next(l.split()[1] for l in Path('/proc/meminfo').read_text().splitlines() if l.startswith('MemAvailable:')))>=1536*1024)
    for key,data in verify(root/'web.zip').items():
        with (root/key).open('xb') as f:
            os.fchmod(f.fileno(),0o600)
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        need(digest((root/key).read_bytes())==files[key][1])

if __name__=='__main__':
    try:
        if len(sys.argv)==3 and sys.argv[1]=='verify':
            verify(Path(sys.argv[2]))
        elif sys.argv[1:]==['receive']:
            receive()
        else:raise ValueError()
        print('VERIFIED',rev)
    except Exception:
        sys.exit('STOP receipt')
