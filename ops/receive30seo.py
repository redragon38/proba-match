"""Offline receipt only. Never runs Docker, network requests or service commands."""
import hashlib, json, os, sys, zipfile
from pathlib import Path

rev='559ff478b1a9c227a01120800f688f339a3ad36a'
archive='7e91a00dce819043d61265a19777856c1d1cb1a883465afd36ede470c4207abe'
manifest='0a4ed2dae8ebc677b5b501d4e652ced7962827a626e02bb468926e0f3700af7f'
cipher='5cce383ee09317d988dc5da82f66e1169e94cd7c781653aae9fb16006ffc0b60'
root=Path('/opt/proba-match/web-20261230-seo')
files={'release.json':(470,manifest),'delta.age':(2386866,cipher)}

def need(ok):
    if not ok: raise ValueError()

def digest(b):
    return hashlib.sha256(b).hexdigest()

def verify(p):
    need(p.is_file() and not p.is_symlink() and p.stat().st_size==2387584)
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
    need(meta['target']==rev and meta['cipher']==cipher and meta['build']=='hRmgZm_-NQKtdzWBCYC5O')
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
