"""Bounded metadata-only inventory. No contents, paths, command lines or Docker config output."""
import collections, hashlib, itertools, json, os, re, shutil, stat, subprocess, time
from pathlib import Path
M=1<<20
def docker(*args):
    return subprocess.check_output(['docker','--host','unix:///var/run/docker.sock',*args],
        stderr=subprocess.DEVNULL,timeout=6,text=True).strip()
def attempt(label,fn):
    try: fn()
    except Exception as e: print(label,'INCOMPLETE',type(e).__name__,flush=True)
def plain(p):
    return p.is_absolute() and p.resolve()==p
def scan(label,p,depth=3,limit=12000,archives=False):
    if not plain(p) or not p.is_dir(): print(label,'unavailable');return
    seen=set();todo=[(p,0)];end=time.monotonic()+3;dev=p.stat().st_dev
    count=size=recent=errors=0;complete=True
    while todo and complete:
        d,n=todo.pop()
        try:
            with os.scandir(d) as files:
                for f in files:
                    if count>=limit or time.monotonic()>end:complete=False;break
                    count+=1
                    st=f.stat(follow_symlinks=False)
                    if st.st_dev!=dev:continue
                    if stat.S_ISDIR(st.st_mode):
                        if archives and not re.fullmatch(r'web-20261228|worker-4d48637|verified-490989d|release-[a-f0-9]{12}',f.name):continue
                        if n<depth:todo.append((Path(f.path),n+1))
                        else:complete=False
                    elif stat.S_ISREG(st.st_mode):
                        if archives and not re.fullmatch(r'(incoming-[0-9a-f]{12}|web|worker|app|proba-(web|worker)-[a-f0-9]{7})\.zip',f.name):continue
                        if archives:print('ZIP',f.name,'bytes',st.st_size,'links',st.st_nlink,'inode',st.st_ino,'root0600',st.st_uid==0 and stat.S_IMODE(st.st_mode)==0o600)
                        if st.st_ino in seen:continue
                        seen.add(st.st_ino);size+=st.st_blocks
                        if st.st_mtime>=time.time()-7200:recent+=st.st_blocks
        except OSError:errors+=1
    print(label,'allocated KiB',size//2,'touched 2h KiB',recent//2,'entries',count,
          'partial' if errors or not complete else 'scanned',flush=True)
def fingerprint(label,args):
    rows=sorted(docker(*args).splitlines())
    print(label,len(rows),hashlib.sha256('\n'.join(rows).encode()).hexdigest(),flush=True)
def report():
    os.nice(15)
    base=Path('/opt/proba-match')
    print('UTC',int(time.time()),'free MiB',shutil.disk_usage(base).free//M,flush=True)
    attempt('archives',lambda:scan('archives',base,2,500,True))
    for label,p,depth in [('journal','/var/log/journal',2),('logs incl journal','/var/log',4),('git packs','/opt/proba-match/app/.git/objects/pack',0)]:
        attempt(label,lambda:scan(label,Path(p),depth))
    def cache():
        root=Path(docker('inspect','-f','{{range .Mounts}}{{if eq .Destination "/var/cache/nginx"}}{{.Source}}{{end}}{{end}}','app-cache-1'))
        if root.parts[-3:]!=('volumes','app_nginx-cache','_data') or not plain(root):raise ValueError()
        for name in ('pages','static'):scan('nginx '+name,root/name,2,25000)
    attempt('cache',cache)
    def log(name):
        p=Path(docker('inspect','-f','{{.LogPath}}','app-'+name+'-1'))
        if not plain(p) or not re.fullmatch('[0-9a-f]{64}',p.parent.name) or p.name!=p.parent.name+'-json.log':raise ValueError()
        print(name,'active json log KiB',p.stat().st_blocks//2,flush=True)
    for name in ('app','worker','scheduler','caddy','cache'):attempt(name,lambda:log(name))
    def image():
        ref=docker('inspect','-f','{{.Image}}','app-app-1')
        if not re.fullmatch('sha256:[0-9a-f]{64}',ref):raise ValueError()
        layers=json.loads(docker('image','inspect','-f','{{json .RootFS.Layers}}',ref))
        if not all(re.fullmatch('sha256:[0-9a-f]{64}',v) for v in layers):raise ValueError()
        print('web',ref,'ordered diffIDs',*layers,flush=True)
        sizes=docker('history','--no-trunc','--format','{{.Size}}',ref).splitlines()
        print('history newest first',*[v for v in sizes if re.fullmatch(r'[0-9.]+[kKMGT]?B',v)])
    attempt('image',image)
    for label,args in [('images',['image','ls','-a','--no-trunc','--format','{{.ID}} {{.Repository}}:{{.Tag}}']),('containers',['ps','-a','--no-trunc','--format','{{.ID}} {{.Image}} {{.Names}}']),('volumes',['volume','ls','-q'])]:
        attempt(label,lambda:fingerprint(label,args))
if __name__=='__main__':report()
