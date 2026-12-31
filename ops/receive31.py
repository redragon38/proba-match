"""Offline receipt only. Never runs Docker, network requests or service commands."""
import hashlib, json, os, sys, zipfile
from pathlib import Path

rev='2fdc68f0824e2f2018089fd495d2657ec104a5af'
archive='34b5c12e5c1443cb61e82facacaf935d0c3605e25d68c56b26db6cfd1515df44'
manifest='7f8f6786308413c095e7b231b7cb1a7503b4a71a00fded51ad820d06696a1a02'
cipher='d24363634d100909495a5910ddd53c91b32ad879ded41847a49687fd4641fa98'
root=Path('/opt/proba-match/web-20261231-rsc')
files={'release.json':(470,manifest),'delta.age':(2416565,cipher)}

def need(ok):
    if not ok: raise ValueError()

def digest(b):
    return hashlib.sha256(b).hexdigest()

def verify(p):
    need(p.is_file() and not p.is_symlink() and p.stat().st_size==2417283)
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
    need(meta['target']==rev and meta['cipher']==cipher and meta['build']=='q7Uvyz2PrDmsy7afUQx9e')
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
