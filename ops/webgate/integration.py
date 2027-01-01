import os,sys,json,time,tarfile,shutil,subprocess
from pathlib import Path
from unittest.mock import patch
import adapter as a, receiver as r, next30 as n
assert os.environ.get('GITHUB_ACTIONS')=='true' and os.environ.get('RUNNER_ENVIRONMENT')=='github-hosted'
os.umask(0o077)
R=a.ROOT
for d in [R,a.CONF,a.BASE]:d.mkdir(mode=0o700)
def run(*args):
    return subprocess.check_output(args,stderr=subprocess.DEVNULL,text=True).strip()
def reject(fn):
    try:fn()
    except (ValueError,BlockingIOError,FileNotFoundError):return
    raise AssertionError()
key=a.BASE/'web-20261228/recipient.key'
a.AGE.parent.mkdir(parents=True)
for x in [a.AGE.parent,*a.AGE.parent.parents]:
    if x.is_relative_to(a.BASE):x.chmod(0o700)
shutil.copy('/usr/bin/age',a.AGE)
run('age-keygen','-o',key)
pub=run('age-keygen','-y',key)
run('openssl','genpkey','-algorithm','ED25519','-out',R/'private')
run('openssl','pkey','-in',R/'private','-pubout','-out',a.CONF/'publisher.pem')
(a.CONF/'installation').write_bytes(b'a'*64)
for p in a.FILES:
    p.parent.mkdir(parents=True,exist_ok=True)
    p.write_text('services: {}\n')
    p.chmod(0o600)
a.FILES[0].write_text('services:\n'+''.join('  '+s+''':
    image: node:24-alpine
    command: ["node","-e","require('http').createServer((q,s)=>s.end('<h1>'+require('fs').readFileSync('/app/.next/BUILD_ID')+'</h1>')).listen(3000)"]
    healthcheck:
      test: ["CMD","true"]
      interval: 1s
''' for s in ['app','scheduler','cache','worker','caddy']))
run('docker','compose','-p','app','-f',a.FILES[0],'up','-d','--pull','never','--wait')
run('docker','run','-d','--name','pm-cache30','node:24-alpine','sleep','900')
image=run('docker','image','inspect','-f','{{.Id}}','node:24-alpine')
r.BASE=n.base=image
a.pilot.pins['app']=image[7:]
def bundle(rev,prior,seq):
    tmp=R/('fixture'+str(seq));tmp.mkdir()
    src=tmp/'.next'
    for part in ['static','server','node_modules/@prisma']:(src/part).mkdir(parents=True)
    (src/'BUILD_ID').write_text('build'+str(seq))
    (src/'node_modules/@prisma/client-0000000000000000').symlink_to('../../../node_modules/@prisma/client')
    with tarfile.open(tmp/'pack','w:gz') as f:f.add(src,arcname='.next')
    run('age','-r',pub,'-o',tmp/'delta.age',tmp/'pack')
    m=n.manifest(tmp/'pack',tmp/'delta.age',rev)
    r.write(tmp,'release.json',m)
    now=int(time.time())
    t=dict(seq=seq,scope='proba-match/web/v1',installation='a'*64,observed=now,ovh='clear',issued=now,expires=now+800,base=image,runtime=r.RUNTIME,
        target=rev,prior=prior,cipher=m['cipher'],manifest=a.sha(tmp/'release.json'))
    r.write(tmp,'ticket',t)
    run('openssl','pkeyutl','-sign','-rawin','-inkey',R/'private','-in',tmp/'ticket','-out',tmp/'ticket.sig')
    a.fetch=lambda name,limit:(tmp/name).read_bytes()
    return tmp,t
first=a.INITIAL
second='c5baf77ba3bb8d60d0330b94b798158aeaf343c8'
third='d'*40
tmp,t=bundle(first,'0'*40,0)
a.FIRST.mkdir(mode=0o700)
for name in ['release.json','delta.age']:shutil.copy(tmp/name,a.FIRST/name)
for f in [a.FIRST/'release.json',a.FIRST/'delta.age',key]:f.chmod(0o600)
n.stage(a.FIRST,first,t['manifest'])
a.ORIGINAL=(first,t['manifest'],'build0',str(a.FIRST))
r.write(R,'revisions',{first:[t['manifest'],a.fingerprint(a.FIRST/'payload/.next')]})
r.write(R,'state',{'seq':0,'current':first})
a.compose(first)
before=a.peers()
def history():
    now=time.time()-1
    h=[[now-600+60*i,i*60,'fixture',[i,0,0,9*i,0,0,0,0],2000,2600] for i in range(11)]
    r.write(R,'history',h)
    def moment(rev):
        a.identity(rev)
        a.pilot.web('app-app-1')
        return h[-1]
    a.moment=moment
    return h
h=history()
(a.CONF/'hold').touch()
reject(a.receive)
(a.CONF/'hold').unlink()
for i,v in [(2,'oom'),(4,1535),(5,2323)]:
    old=h[3][i];h[3][i]=v;reject(lambda:a.stability(h,h[-1]));h[3][i]=old
with a.lock('gate.lock'):reject(a.receive)
bundle(second,first,1)
assert a.receive()=='accepted'
a.moment(second)
reject(a.receive)
history()
bundle(third,second,2)
original=a.compose
def interrupted(rev):
    original(rev)
    raise KeyboardInterrupt()
with patch.object(a,'compose',interrupted):
    try:a.receive()
    except KeyboardInterrupt:pass
assert a.obj(R/'state')['pending']==third
assert a.receive()=='recovered'
a.moment(second)
history()
bundle('e'*40,second,3)
assert a.receive()=='accepted'
a.moment('e'*40)
assert a.peers()==before
print('PASS actual age stage, Docker Compose two revisions, interrupted switch, exact recovery, replay, peers and resources')
