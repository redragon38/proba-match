import json,os,subprocess,tempfile,time
from pathlib import Path
import receiver as r
from diagnostic import correlate
def run(*args):
    subprocess.run(['openssl',*args],check=True,capture_output=True)
def refuse(f):
    try:f()
    except (ValueError,subprocess.CalledProcessError):return
    raise AssertionError()
with tempfile.TemporaryDirectory() as tmp:
    d=Path(tmp)
    os.chdir(d)
    run('genpkey','-algorithm','ED25519','-out','private')
    run('pkey','-in','private','-pubout','-out','public')
    (d/'installation').write_bytes(b'a'*64)
    prior='559ff478b1a9c227a01120800f688f339a3ad36a'
    target='c5baf77ba3bb8d60d0330b94b798158aeaf343c8'
    r.write(d,'state',dict(seq=0,current=prior))
    data=os.urandom(2451215)
    (d/'delta.age').write_bytes(data)
    m=dict(target=target,base=r.BASE,runtime=r.RUNTIME,cipher=r.digest(data))
    r.write(d,'release.json',dict(m,cipherBytes=len(data)))
    now=int(time.time())
    t=dict(m,scope='proba-match/web/v1',installation='a'*64,observed=now,ovh='clear',seq=1,prior=prior,issued=now,expires=now+600,
        manifest=r.digest((d/'release.json').read_bytes()))
    def sign(ticket):
        r.write(d,'ticket',ticket)
        run('pkeyutl','-sign','-rawin','-inkey','private','-in','ticket','-out','ticket.sig')
    p=dict(healthy=True,maintenance=False,stable=True,ovh_checked=True,utc=now,window_s=600,
      samples=11,oom_delta=0,restarts_delta=0,ram_mib=1600,free_mib=2400,cpu_pct=40,
      current=prior,base=r.BASE,runtime=r.RUNTIME,peers_same=True)
    actions=[]
    def local(k,t):
        actions.append(k)
        if k=='switch':return dict(p,current=target,healthy=success)
        return p
    def cycle():return r.cycle(d,d/'public',local)
    success=False
    for bad in [dict(ovh='maintenance'),dict(ovh='unknown'),dict(observed=now+1),dict(observed=now-46),dict(installation='b'*64),dict(seq=0),dict(current='bad'),dict(base='wrong'),dict(expires=now),dict(scope='worker')]:
        sign(t|bad)
        refuse(cycle)
    sign(t)
    (d/'ticket').write_bytes((d/'ticket').read_bytes()+b' ')
    refuse(cycle)
    sign(t)
    (d/'delta.age').write_bytes(data[:-1]+bytes([data[-1]^1]))
    refuse(cycle)
    (d/'delta.age').write_bytes(data)
    assert not actions
    for k,v in dict(maintenance=True,ram_mib=1535,free_mib=2323,cpu_pct=50,oom_delta=1,restarts_delta=1,utc=now-60,ovh_checked=False,current='bad').items():
        orig=p[k];p[k]=v;refuse(cycle);p[k]=orig
    assert 'stage' not in actions
    import adapter as a
    from unittest.mock import patch
    a.ROOT=a.CONF=d
    r.write(d,'revisions',{})
    r.write(d,'history',[])
    (d/'publisher.pem').write_bytes((d/'public').read_bytes())
    calls=[]
    def fake(name,limit):
        calls.append(name)
        assert name!='delta.age'
        return (d/name).read_bytes()
    with patch.object(a,'secure',lambda p,*args:p),patch.object(a,'fetch',fake),patch.object(a.shutil,'disk_usage',return_value=type('Disk',(),{'free':3000*1048576})),patch.object(a,'moment',return_value=[]),patch.object(a,'stability'):
        for bad in [dict(ovh='unknown'),dict(seq=0),dict(observed=now-46),dict(manifest='1'*64)]:
            calls.clear()
            sign(t|bad)
            refuse(a.receive)
            assert calls==['ticket','ticket.sig']+(['release.json'] if 'manifest' in bad else [])
    sign(t)
    with patch.object(time,'time',side_effect=lambda:now+46 if actions[-1:] == ['stage'] else now):
        refuse(cycle)
        assert actions[-1]=='stage' and 'switch' not in actions
    print('PASS pre-download rejection and expiry after staging')
    assert cycle()=='rolled-back'
    refuse(cycle)
    success=True
    t['seq']=2;sign(t)
    assert cycle()=='accepted'
    refuse(cycle)
    r.write(d,'state',dict(seq=3,current=prior,pending=target))
    assert cycle()=='recovered'
    print('PASS Ed25519, corruption, scope, time, resource gates, replay, rollback, crash recovery')
    def event(cid):return json.dumps(dict(MESSAGE='oom-kill:task_memcg=/docker/'+cid+',task=next-server (v1,pid=1550564,uid=1001',__REALTIME_TIMESTAMP='1000000'))
    assert [v['role'] for v in correlate([event('a'*64),event('b'*64)],{'worker':'a'*64})]==['worker','unknown']
    print('PASS synthetic OOM correlation')
