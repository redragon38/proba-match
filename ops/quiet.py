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
def main():
 first,t,c=sample()
 print('t=0 sockets',len(first[2]),'queues empty',flush=True)
 start=time.monotonic()
 for i in range(1,32):
  time.sleep(max(0,start+5*i-time.monotonic()))
  state,t2,c2=sample()
  need(first==state,'identity, socket set, payload, acknowledgements or connection counters changed')
  if i%5==0 or i==31:print('seconds',int(time.monotonic()-start),'payload delta 0 queues 0 ticks',t2-t,'io delta',c2-c,flush=True)
 need(time.monotonic()-start>=150,'short sample')
 print('QUIET TCP ONLY. SQL activity unknown. No restart.')
if __name__=='__main__':
 try:main()
 except Exception as e:raise SystemExit('STOP '+type(e).__name__)
