"""Read-only worker socket accounting. No packet capture, DB or process signals."""
import os,subprocess as sp,json,time,re,pathlib
IMAGE='sha256:4cf368cff5a91fdffd6c8ed375a7e5a8892a9f449822f7d390520c646dc4572c'
def need(ok,msg):
 if not ok: raise SystemExit('STOP '+msg)
def cmd(*args):
 r=sp.run(args,text=True,capture_output=True,timeout=7)
 need(not r.returncode and not r.stderr.strip(),'command unavailable '+args[0])
 return r.stdout.strip()
def identity(name):
 out=cmd('docker','inspect','-f','{{.Id}} {{.Image}} {{.State.Pid}} {{.State.StartedAt}} {{.State.Running}} {{.State.Paused}}','app-'+name+'-1').split()
 need(len(out)==6 and out[4:]==['true','false'],'container state')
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
def sample():
 w,s=identity('worker'),identity('scheduler')
 need(w[1]==IMAGE,'worker image')
 children=cmd('docker','top','app-scheduler-1','-eo','pid,comm').splitlines()[1:]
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
 return (w,s,rows,opens),ticks,chars

import datetime as dt,signal
DURATION=2160
def window(t):
 # UTC. Avoid daily jobs and reserve 90 minutes after previous daily start.
 d=(t%86400)
 return d>=12*3600 or d<4*3600 or 31500<=d<34200
def failures(text,start,end):
 found=[]
 for line in text.splitlines():
  if not re.search(r'\bHTTP/1\.[01]\s+503\b',line):continue
  stamp=dt.datetime.fromisoformat(line.split()[0].replace('Z','+00:00')).timestamp()
  if start<stamp<=end:found.append(stamp)
 return found
def validate(first,state,slots,events):
 w,s,x,o=first
 w2,s2,y,p=state
 need((w,s)==(w2,s2),'container drift')
 need(x.keys()==y.keys(),'socket replacement')
 need(o[0]==p[0] and o[2]==p[2],'outbound opens/reset changed')
 need(int(p[1])-int(o[1])==len(slots),'unexpected inbound count')
 need(len(events)==len(slots) and all(0<=e-z<=25 for z,e in zip(slots,events)),'503 timing/count cannot be correlated')
def main():
 need(window(time.time()),'outside conservative UTC observation window')
 s=identity('scheduler')
 need(cmd('docker','exec',s[0],'date','+%z')=='+0000','scheduler not UTC')
 need(cmd('docker','exec',s[0],'sha256sum','/etc/crontabs/root').split()[0]=='5f61eddcb2f120eb4872ca7de81996fbef22720ea610fc8e0617761e62e368e5','crontab mismatch')
 # Sample near second 40 to avoid the minute boundary.
 wait=(40-time.time()%60)%60
 print('Waiting for aligned sample',round(wait),flush=True)
 time.sleep(wait)
 first,t,c=sample()
 start=time.time()
 need(window(start) and first[1]==s and 35<=start%60<=50,'start drift')
 mono=time.monotonic()
 previous=first
 print('UTC',time.strftime('%H:%M:%S',time.gmtime()),'sockets',len(first[2]),flush=True)
 for i in range(1,73):
  time.sleep(max(0,mono+i*30-time.monotonic()))
  state,t2,c2=sample()
  end=time.time()
  need(abs(end-start-i*30)<6,'clock or sample drift')
  slots=list(range((int(start)//300+1)*300,int(end)+1,300))
  if int(end)%300<28:
   need(i<72,'last sample too close to cron');continue
  if slots and slots[-1]>start:
   logs=sp.run(['docker','logs','--timestamps','--since',str(int(start)),'--until',str(int(end)),'--tail','500',s[0]],stdout=sp.PIPE,stderr=sp.STDOUT,text=True,timeout=8)
   need(logs.returncode==0 and len(logs.stdout.splitlines())<500,'incomplete logs')
   events=failures(logs.stdout,start,end)
  else:events=[]
  validate(first,state,slots,events)
  changed=previous[2]!=state[2]
  if previous[3][1]==state[3][1]:need(not changed,'TCP payload outside cron interval')
  previous=state
  if i%2==0:print('minute',i//2,'HTTP503',len(events),'ticks',t2-t,'io_chars',c2-c,'queues zero',flush=True)
 need(time.monotonic()-mono>=2100,'short observation')
 print('PASSIVE SAMPLE COMPLETE. 503 correlation only. No assertion of idle SQL.')
if __name__=='__main__':
 try:main()
 except KeyboardInterrupt:raise SystemExit('Interrupted. No service state changed.')
 except Exception as exc:raise SystemExit('STOP '+type(exc).__name__)
