"""One-shot web authorization boundary. No inbound listener or remote commands."""
import os,time,fcntl,json,subprocess,hashlib,re,base64,tempfile
from pathlib import Path

BASE='sha256:4907a468da10d9a74aa67a32afc80059b7422af60b603467eb6d73f6a6a58d4a'
RUNTIME='64c3f43f399e2ee4c8efec1c515db363f77f461d8e1ffda05091a0890613983f'
ROOT=Path('/var/lib/pm-web')
KEY=Path('/etc/pm-web/publisher.pem')
def check(ok):
    if not ok:raise ValueError()
def digest(b):return hashlib.sha256(b).hexdigest()
def write(root,file,obj):
    with tempfile.NamedTemporaryFile(dir=root,delete=False) as t:
        t.write(json.dumps(obj).encode())
        t.flush()
        os.fsync(t.fileno())
    os.replace(t.name,root/file)
    fd=os.open(root,os.O_DIRECTORY)
    try:os.fsync(fd)
    finally:os.close(fd)
def read(p,limit):
    check(not p.is_symlink() and p.is_file() and p.stat().st_size<=limit)
    data=p.read_bytes()
    check(len(data)<=limit)
    return data

def fresh(t):
    now=time.time()
    check(t['ovh']=='clear' and type(t['observed']) is int)
    check(t['observed']<=t['issued']<=now<t['expires'] and now-t['observed']<=45)

def ticket(root,key,state):
    # Only locally provisioned Ed25519 public key. Signature covers exact bytes.
    raw=read(root/'ticket',2048)
    sig=read(root/'ticket.sig',64)
    check(len(sig)==64)
    with tempfile.TemporaryDirectory(dir=root) as d:
        p=Path(d)
        (p/'msg').write_bytes(raw)
        (p/'sig').write_bytes(sig)
        subprocess.run(['/usr/bin/openssl','pkeyutl','-verify','-rawin','-pubin','-inkey',str(key),
            '-sigfile',str(p/'sig'),'-in',str(p/'msg')],timeout=5,check=True,capture_output=True)
    t=json.loads(raw)
    check(set(t)==set('scope base runtime seq prior target issued expires cipher manifest ovh observed installation'.split()))
    check(t['scope']=='proba-match/web/v1' and t['base']==BASE and t['runtime']==RUNTIME)
    for k in ('seq','issued','expires'):check(type(t[k]) is int)
    check(t['issued']<=time.time()<t['expires']<=t['issued']+900)
    check(t['seq']==state['seq']+1 and t['prior']==state['current'] and t['target']!=t['prior'])
    check(re.fullmatch('[a-f0-9]{40}',t['target']))
    check(re.fullmatch('[a-f0-9]{64}',t['installation']))
    check(read(key.parent/'installation',64)==t['installation'].encode())
    for k in ('manifest','cipher'):check(re.fullmatch('[a-f0-9]{64}',t[k]))
    fresh(t)
    return t

def metadata(root,key,state):
    t=ticket(root,key,state)
    manifest=read(root/'release.json',4096)
    check(digest(manifest)==t['manifest'])
    m=json.loads(manifest)
    for k in ('base','runtime','target','cipher'):check(m[k]==t[k])
    check(type(m['cipherBytes']) is int and 0<m['cipherBytes']<=13*1048576)
    return t,m

def authorize(root,key,state):
    t,m=metadata(root,key,state)
    cipher=read(root/'delta.age',13*1048576)
    check(cipher and len(cipher)==m['cipherBytes'] and digest(cipher)==t['cipher'])
    return t

def gate(p,t,current):
    check(p['current']==current and p['runtime']==RUNTIME and p['base']==BASE)
    check(p['healthy'] is True and p['maintenance'] is False and p['stable'] is True)
    check(p['oom_delta']==p['restarts_delta']==0 and p['samples']==11)
    check(600<=p['window_s']<=605 and 0<=time.time()-p['utc']<=45 and p['ovh_checked'] is True)
    check(p['ram_mib']>=1536 and p['free_mib']>=2324 and 0<=p['cpu_pct']<50)
    fresh(t)

def cycle(root,key,local):
    with (root/'lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        state=json.loads(read(root/'state',2048))
        if state.get('pending'):
            old=local('rollback',state)
            check(old['current']==state['current'] and old['healthy'] is True and old['peers_same'] is True)
            state.pop('pending')
            write(root,'state',state)
            return 'recovered'
        t=authorize(root,key,state)
        gate(local('probe',t),t,state['current'])
        local('stage',t)
        check(authorize(root,key,state)==t)
        gate(local('probe',t),t,state['current'])
        state.update(seq=t['seq'],pending=t['target'])
        write(root,'state',state)
        try:
            done=local('switch',t)
            check(done['current']==t['target'] and done['healthy'] is True and done['peers_same'] is True)
        except Exception:
            old=local('rollback',state)
            check(old['current']==state['current'] and old['healthy'] is True and old['peers_same'] is True)
            state.pop('pending')
            write(root,'state',state)
            return 'rolled-back'
        write(root,'state',dict(seq=t['seq'],current=t['target'],previous=t['prior']))
        return 'accepted'
