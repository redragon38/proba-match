import sys, subprocess, json
from pathlib import Path
from pilot559 import WEB_DELTA as PROFILE
from public404 import Monitor
import pilot559 as p
rev,pin,build,name=PROFILE
if not Path('/.dockerenv').exists() or not any(line.startswith('tmpfs /opt tmpfs ') for line in Path('/proc/mounts').read_text().splitlines()):
    raise SystemExit('Docker tmpfs required')
root=Path(name)
payload=root/'payload/.next'
payload.mkdir(parents=True)
meta=root/'release.json'
meta.write_text('{"base": "sha256:4907a468da10d9a74aa67a32afc80059b7422af60b603467eb6d73f6a6a58d4a", "build": "hRmgZm_-NQKtdzWBCYC5O", "bytesCeiling": 15437824, "cipher": "5cce383ee09317d988dc5da82f66e1169e94cd7c781653aae9fb16006ffc0b60", "cipherBytes": 2386866, "entries": 1023, "runtime": "64c3f43f399e2ee4c8efec1c515db363f77f461d8e1ffda05091a0890613983f", "tar": "f99e4f9a199c4f034e5de555bece6c60442de8afa70b32488a8564ee2be0cb6c", "target": "559ff478b1a9c227a01120800f688f339a3ad36a"}')
bid=payload/'BUILD_ID'
bid.write_text(build)
labels=list(PROFILE[:3])
mount=dict(Type='bind',Source=str(payload),Destination='/app/.next',RW=False)

p.verify_web(labels,[mount])
def reject(l=labels,m=[mount]):
    try:p.verify_web(l,m)
    except ValueError:return
    raise AssertionError()
reject(m=[])
reject(m=[mount,mount])
reject(m=[dict(mount,RW=True)])
reject(m=[dict(mount,Source=name)])
for i in range(3):
    bad=labels.copy()
    bad[i]='wrong'
    reject(l=bad)
bid.write_text('wrong')
reject()
bid.write_text(build)
meta.write_text('{}')
reject()
r=subprocess.run([sys.executable,'-I','-B','ops/pilot559.py','--diagnose'],capture_output=True)
assert r.returncode==2 and not json.loads(r.stdout)['stable']
assets=['/_next/static/'+x for x in ['a.css','b.js','c.js']]
old='/_next/static/old.js'
page='/guides-football/test'
a=Monitor([page],assets,[old,*assets])
for x in assets:a.record(200,x)
for x in ['/_next/unknown']*11+['/api/unknown']*23+['/unknown']*31:a.record(404,x)
assert a.report()=={'other':65}
for x in [page,old,*assets,page+'?private',page.upper()]:a.record(404,x)
assert a.report()==dict(page=1,previous=1,current=3,other=67)
print('PASS 559')
