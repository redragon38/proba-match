"""Explicit same-container maintenance. Default check only."""
import os,subprocess as sp,json,time,re,pathlib
IMAGE='sha256:4cf368cff5a91fdffd6c8ed375a7e5a8892a9f449822f7d390520c646dc4572c'
def need(ok,msg):
 if not ok: raise SystemExit('STOP '+msg)
def cmd(*args):
 r=sp.run(args,text=True,capture_output=True,timeout=7)
 need(not r.returncode and not r.stderr.strip(),'command unavailable '+args[0])
 return r.stdout.strip()
def identity(name,paused=False):
 out=cmd('docker','inspect','-f','{{.Id}} {{.Image}} {{.State.Pid}} {{.State.StartedAt}} {{.State.Running}} {{.State.Paused}}','app-'+name+'-1').split()
 need(len(out)==6 and out[4:]==['true',str(paused).lower()],'container state')
 return tuple(out)
def sockets(text):
 rows={}
 for row in text.splitlines():
  f=row.split()
  need(len(f)>=5 and f[0]=='ESTAB','TCP transition')
  need(f[1:3]==['0','0'],'queued data')
  need(f[3].rsplit(':',1)[-1]!='3000','incoming HTTP')
  fields=dict(re.findall(r'(?:^|\s)(ino|bytes_sent|bytes_received|bytes_acked):(\d+)',row))
  need(len(fields)==4 and fields['ino']!='0' and fields['ino'] not in rows,'missing TCP counters')
  rows[fields['ino']]=tuple(int(fields[x]) for x in ('bytes_sent','bytes_received','bytes_acked'))
 return rows
def sample(paused=False):
 w,s=identity('worker'),identity('scheduler',paused)
 need(w[1]==IMAGE,'worker image')
 children=cmd('ps','-eo','pid,ppid,comm').splitlines()[1:]
 children=[' '.join([f[0],f[2]]) for line in children if len(f:=line.split())>=3 and s[2] in f[:2]]
 need([x.split() for x in children]==[[s[2],'crond']],'scheduler busy or PID mismatch')
 root=pathlib.Path('/proc')/w[2]
 need(os.readlink(root/'ns/net')!=os.readlink('/proc/self/ns/net'),'shared host network')
 rows=sockets(cmd('nsenter','-t',w[2],'-n','--','ss','-HntieO'))
 lines=[l.split()[1:] for l in (root/'net/snmp').read_text().splitlines() if l.startswith('Tcp:')]
 need(len(lines)==2,'TCP summary unavailable')
 stats=dict(zip(*lines))
 opens=tuple(stats[k] for k in ('ActiveOpens','PassiveOpens','EstabResets'))
 need(int(stats['CurrEstab'])==len(rows),'socket count mismatch')
 stat=(root/'stat').read_text().rsplit(')',1)[1].split()
 ticks=sum(map(int,stat[11:13]))
 io=dict(l.split(': ') for l in (root/'io').read_text().splitlines())
 chars=int(io['rchar'])+int(io['wchar'])
 return (w,s[:5],rows,opens),ticks,chars
import sys,signal,fcntl,shutil
def web():
 a=identity('app')
 need(cmd('docker','inspect','-f','{{.State.Health.Status}}',a[0])=='healthy','web unhealthy')
 need(cmd('curl','-fsS','-o','/dev/null','-w','%{http_code}','--max-time','5','https://proba-match.com/healthz.txt')=='200','public health')
 return a
def guard(w,s):
 need(cmd('docker','exec',s[0],'date','+%z')=='+0000','timezone')
 need(cmd('docker','exec',s[0],'sha256sum','/etc/crontabs/root').split()[0]=='5f61eddcb2f120eb4872ca7de81996fbef22720ea610fc8e0617761e62e368e5','cron mismatch')
 # Only emit booleans. Never print environment or command arguments.
 fmt='{{json .Config.Cmd}} {{.Config.StopSignal}} {{range .Config.Env}}{{if eq (index (split . "=") 0) "NEXT_MANUAL_SIG_HANDLE"}}manual{{end}}{{end}}'
 need(cmd('docker','inspect','-f',fmt,w[0]) in ('["node","server.js"]','["node","server.js"] SIGTERM'),'worker command or signal')
 p=pathlib.Path('/proc')/w[2]
 need((p/'comm').read_text().startswith('next-server'),'PID1')
 need(int((p/'status').read_text().split('SigCgt:')[1].split()[0],16)&(1<<14),'no SIGTERM handler')
 need(cmd('docker','inspect','-f','{{.State.Health.Status}}',w[0])=='healthy','worker unhealthy')
def slot(now):
 return (now%86400>=43200 or now%86400<14400) and 20<=now%1200<=45
def unchanged(base,cur):
 a,t,c=base;b,u,d=cur
 need(a==b,'TCP or container change')
 need(0<=u-t<=os.sysconf('SC_CLK_TCK')//2 and 0<=d-c<=8192,'CPU or I/O activity')
def cycle(base,oldweb,end):
 (w,s,_,_),_,_=base
 sid=s[0]
 unit='pm-resume-'+os.urandom(6).hex()
 docker=shutil.which('docker')
 need('--signal' in cmd('docker','restart','--help'),'unsupported Docker')
 need(docker and docker.startswith('/usr/bin/'),'docker path')
 cmd('systemd-run','--quiet','--unit='+unit,'--on-active=55s','--timer-property=AccuracySec=1s','--property=Restart=on-failure','--property=RestartSec=3s','--property=SendSIGKILL=no','/bin/sh','-ec',
     'paused=$("$1" inspect -f "{{.State.Paused}}" "$2"); if [ "$paused" = true ]; then "$1" unpause "$2"; fi','resume',docker,sid)
 need(cmd('systemctl','is-active',unit+'.timer')=='active','watchdog')
 need(time.time()+65<end,'slot elapsed')
 started=time.monotonic()
 try:
  cmd('docker','pause',sid)
  unchanged(base,sample(True))
  need(identity('app')==oldweb and time.monotonic()-started<10,'drift')
  # Detached Docker daemon operation, no finite shutdown timeout, never force.
  p=sp.Popen([docker,'restart','--signal','SIGTERM','--timeout','-1',w[0]],stdout=sp.DEVNULL,stderr=sp.DEVNULL,start_new_session=True)
  try: rc=p.wait(timeout=24)
  except sp.TimeoutExpired:raise SystemExit('PENDING graceful exit. Do not repeat.')
  need(rc==0,'restart outcome uncertain; inspect before retry')
 finally:
  if cmd('docker','inspect','-f','{{.State.Paused}}',sid)=='true':cmd('docker','unpause',sid)
  need(identity('scheduler')[:5]==s,'scheduler drift')
 for _ in range(24):
  if cmd('docker','inspect','-f','{{.State.Health.Status}}',w[0])=='healthy':break
  time.sleep(2)
 new=identity('worker')
 need(new[:2]==w[:2] and new[3]!=w[3] and web()==oldweb,'postcheck drift')
 guard(new,s)
 print('Same worker healthy; scheduler resumed; public health 200')
def main():
 need(os.getuid()==0 and sys.argv[1:] in (['check'],['maintain']),'root check or maintain')
 lock=os.open('/run',os.O_RDONLY)
 fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
 oldweb=web()
 w,s=identity('worker'),identity('scheduler')
 guard(w,s)
 base=sample()
 need(base[0][:2]==(w,s[:5]),'drift')
 print('CHECK OK. UTC slot',slot(time.time()),flush=True)
 if sys.argv[1]=='check':return
 now=time.time()
 need(slot(now),'start UTC minute 00/20/40 second 20-45, hours 12-23 or 00-03')
 end=now-now%1200+240
 start=time.monotonic()
 for i in range(1,27):
  time.sleep(max(0,start+i*5-time.monotonic()))
  unchanged(base,sample())
 need(time.monotonic()-start>=129 and web()==oldweb,'preflight drift')
 cycle(base,oldweb,end)
if __name__=='__main__':
 try:main()
 except Exception as e:raise SystemExit('STOP '+type(e).__name__)
