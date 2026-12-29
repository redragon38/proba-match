#!/bin/sh
set -eu
w=app-worker-1
s=app-scheduler-1
test "$(docker inspect -f '{{.Image}}' "$w")" = sha256:4cf368cff5a91fdffd6c8ed375a7e5a8892a9f449822f7d390520c646dc4572c || { echo STOP-worker-image; exit 1; }
case "${1:-watch}" in
 audit)
 python3 - <<'PY'
import os,re,stat,hashlib,subprocess as sp,collections,shutil
def scan(root,label):
 count=backups=skips=0
 if os.path.realpath(root)!=root or not os.path.isdir(root):return
 for path,dirs,files in os.walk(root,followlinks=False):
  dirs[:]=[d for d in dirs if d not in {'.git','node_modules','.next','private','secrets','data','volumes','postgres','backups-db'} and not os.path.islink(os.path.join(path,d)) and not os.path.ismount(os.path.join(path,d)) and path.count('/')-root.count('/')<5]
  for f in files:
   n=f.lower()
   if re.fullmatch(r'(?:\.env\.vps|compose\.production\.yml|postgresql\.conf)[.-](?:bak|old|backup|\d).*',n):
    backups+=1
    continue
   if not re.fullmatch(r'(?:ca|root|rootca|aiven|postgres|pgsslrootcert|aiven[-_.][a-z0-9._-]*|[a-z0-9._-]*[-_.](?:ca|aiven|root|rootca))\.(pem|crt)(?:\.(?:bak|old|backup))?',n) or any(k in n for k in ['private','key','client','secret','token']):continue
   file=os.path.join(path,f)
   try:
    st=os.lstat(file)
    if not stat.S_ISREG(st.st_mode) or st.st_nlink!=1 or not 0<st.st_size<=65536:continue
    fd=os.open(file,os.O_NOFOLLOW|os.O_NONBLOCK|os.O_RDONLY)
    with os.fdopen(fd,'rb') as h:
     if not stat.S_ISREG(os.fstat(fd).st_mode) or h.readline(40).strip()!=b'-----BEGIN CERTIFICATE-----':continue
     h.seek(0)
     data=h.read(65537)
    if data.count(b'-----BEGIN')!=1 or not data.strip().endswith(b'-----END CERTIFICATE-----'):continue
    r=sp.run(['openssl','x509','-noout','-ext','basicConstraints','-fingerprint','-sha256'],input=data,stdout=sp.PIPE,stderr=sp.DEVNULL,timeout=3)
    if r.returncode or b'CA:TRUE' not in r.stdout:continue
    m=re.search(rb'Fingerprint=([0-9A-F:]{95})',r.stdout,re.I)
    if not m:continue
    count+=1
    print(label,'candidate',count,'sha256',m[1].decode().replace(':',''),'root_owned',st.st_uid==0,'writable_by_others',bool(st.st_mode&0o022))
   except (OSError,sp.TimeoutExpired):skips+=1
 print(label,'CA candidates',count,'config backups metadata only',backups,'errors',skips)
for r,l in [('/opt/proba-match','project'),('/etc/ssl/certs','system'),('/usr/local/share/ca-certificates','local'),('/etc/postgresql-common','postgres'),('/root/.postgresql','pg-client')]:scan(r,l)
for name in ['scheduler','worker']:
 counts=collections.Counter()
 with sp.Popen(['docker','logs','--since','2h','--tail','1000','app-'+name+'-1'],stdout=sp.PIPE,stderr=sp.STDOUT) as proc:
  for line in proc.stdout:
   counts['lines']+=1
   for term in [b'503',b'401',b'SYNC_ALREADY_RUNNING',b'SYNC_LEASE_LOST',b'FOTMOB_HTTP_403',b'out of memory',b'connection refused',b'timed out',b'crond:',b'/api/cron/']:
    if term.lower() in line.lower():counts[term.decode()]+=1
 print(name,'logs_ok',proc.returncode==0,dict(counts))
print('free MiB',shutil.disk_usage('/opt/proba-match').free>>20)
print('apt archive MiB',sum(e.stat().st_blocks*512 for e in os.scandir('/var/cache/apt/archives') if e.name.endswith('.deb') and e.is_file(follow_symlinks=False))>>20)
PY
 ;;
 watch)
 python3 - <<'PY'
import subprocess as sp,time,pathlib,json
def inspect(name):
 return json.loads(sp.check_output(['docker','inspect','--format','{"Id":{{json .Id}},"State":{"Running":{{json .State.Running}},"Pid":{{.State.Pid}},"StartedAt":{{json .State.StartedAt}}},"Config":{"Cmd":{{json .Config.Cmd}}}}','app-'+name+'-1'],timeout=8))
def sample():
 w,s=map(inspect,['worker','scheduler'])
 if not all(x['State']['Running'] for x in (w,s)):raise SystemExit('STOP service down')
 pid=w['State']['Pid']
 p=pathlib.Path('/proc')/str(pid)
 net=[]
 for f in ['tcp','tcp6']:
  for row in (p/'net'/f).read_text().splitlines()[1:]:
   x=row.split()
   if x[3] not in ('0A','06','07'): net.append(int(x[1].split(':')[1],16))
 tasks=sp.check_output(['docker','top','app-scheduler-1','-eo','pid,comm'],text=True,timeout=8).splitlines()[1:]
 if not any(t.split()==[str(s['State']['Pid']),'crond'] for t in tasks):raise SystemExit('STOP scheduler PID mismatch')
 stat=(p/'stat').read_text().rsplit(')',1)[1].split()
 io=dict(row.split(': ') for row in (p/'io').read_text().splitlines())
 print(time.strftime('%H:%M:%SZ',time.gmtime()),'direct-next',w['Config']['Cmd']==['node','server.js'],'scheduler_children',len(tasks)-1,'inbound',net.count(3000),'other_tcp',len(net)-net.count(3000),'cpu_ticks',sum(map(int,stat[11:13])),'io_chars',int(io['rchar'])+int(io['wchar']),'rss_pages',int(stat[21]),flush=True)
 return [(x['Id'],x['State']['StartedAt']) for x in (w,s)]
baseline=sample()
for i in range(5):
 time.sleep(30)
 if sample()!=baseline:raise SystemExit('STOP identity changed')
print('Samples only. No restart authorization.')
PY
 ;;
 *) exit 2;;
esac
