"""Compare local runner dependencies with the isolated build. Prints only an aggregate."""
import subprocess,os,sys
IMAGE='sha256:4907a468da10d9a74aa67a32afc80059b7422af60b603467eb6d73f6a6a58d4a'
REV='736f897961b6f2451932c9e5dd0575e3a7446d67'
EXPECTED='64c3f43f399e2ee4c8efec1c515db363f77f461d8e1ffda05091a0890613983f'
def run(*args):
    return subprocess.check_output(['docker','--host=unix:///var/run/docker.sock',*args],text=True,stderr=subprocess.DEVNULL,timeout=40).strip()
def state():
    fmt='{{.Id}} {{.Image}} {{.State.Health.Status}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{range .Mounts}}{{println .Destination}}{{end}}'
    row=run('inspect','-f',fmt,'app-app-1').split()
    if row[1:]!=[IMAGE,'healthy',REV]:raise ValueError()
    return row[0]
# Keep both pipelines identical to the isolated build; do not hash mutable .next files.
command=r"""
set -euo pipefail
cd /app
test -z "$(find . -mindepth 1 -maxdepth 1 ! -name .next ! -name node_modules ! -name public ! -name server.js ! -name server-supervisor.mjs ! -name package.json -print -quit)"
test -z "$(find . -path ./.next -prune -o \( -name '.env*' -o -name .npmrc -o -name '*.key' -o -name '*.pem' -o -name 'id_rsa*' \) -print -quit)"
{
 find . -path ./.next -prune -o -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum
 find . -path ./.next -prune -o -type l -printf '%p %l\n' | LC_ALL=C sort
} | sha256sum
"""
if __name__=='__main__':
    try:
        if os.geteuid()!=0 or sys.argv[1:]!=['compare']:raise ValueError()
        available=next(int(s.split()[1]) for s in open('/proc/meminfo') if s.startswith('MemAvailable:'))
        if available<1408*1024:raise ValueError()
        cid=state()
        result=run('exec','--user','1001:1001',cid,'nice','-n','19','timeout','30','bash','-c',command)
        if cid!=state() or result.split()!=[EXPECTED,'-']:raise ValueError()
        print('MATCH outside .next',EXPECTED,'not a rollout approval')
    except Exception as e:sys.exit('STOP runtime unconfirmed '+type(e).__name__)
