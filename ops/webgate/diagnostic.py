"""Root read-only diagnostic, no Docker exec or application requests."""
import datetime,json,re,subprocess
from pathlib import Path

def call(*args):
    return subprocess.check_output(args,timeout=12,stderr=subprocess.DEVNULL,text=True).strip()

def correlate(lines,ids):
    found=[]
    for line in lines:
        row=json.loads(line)
        s=row.get('MESSAGE','')
        if not isinstance(s,str):continue
        m=re.search(r'task_memcg=([^, ]+),task=next-server[^,]*,pid=(1153217|1550564),',s)
        if not m:continue
        role=next((k for k,v in ids.items() if v in m[1]),'unknown')
        stamp=datetime.datetime.fromtimestamp(int(row['__REALTIME_TIMESTAMP'])/1e6,datetime.timezone.utc)
        found.append(dict(utc=stamp.isoformat(),victim=int(m[2]),role=role))
    return found

def report():
    ids={}
    out={}
    for role in ('app','worker','scheduler'):
        name='app-'+role+'-1'
        cid,pid,start,count,oom,limit=call('/usr/bin/docker','-H','unix:///var/run/docker.sock','inspect','-f',
            '{{.Id}} {{.State.Pid}} {{.State.StartedAt}} {{.RestartCount}} {{.State.OOMKilled}} {{.HostConfig.Memory}}',name).split()
        if not re.fullmatch('[0-9a-f]{64}',cid) or int(pid)<2:raise ValueError()
        ids[role]=cid
        cg=Path('/proc',pid,'cgroup').read_text().strip()
        root=Path('/sys/fs/cgroup',cg[4:]).resolve(strict=True)
        if not cg.startswith('0::/') or cid not in str(root) or not root.is_relative_to('/sys/fs/cgroup'):raise ValueError()
        info=dict(start=start,restarts=int(count),oom_exit=oom=='true',limit_bytes=int(limit))
        for file in ['memory.events','memory.stat']:
            for line in (root/file).read_text().splitlines():
                key,value=line.split()
                if key in ('max','high','oom','oom_kill','anon','file'):info[key]=int(value)
        for key in ('current','peak','swap.current'):
            f=root/('memory.'+key)
            if f.exists():info[key]=int(f.read_text())
        out[role]=info
    raw=call('/usr/bin/journalctl','-k','-b','--no-pager','--since=2026-12-31 00:00:00 UTC',
        '--until=2027-01-02 00:00:00 UTC','--grep=oom-kill:.*pid=(1153217|1550564),','-n','12','-o','json','--output-fields=MESSAGE')
    out['victims']=correlate(raw.splitlines(),ids)
    return out

if __name__=='__main__':
    try:print(json.dumps(report()))
    except Exception:raise SystemExit('INCOMPLETE: check journal access, boot and cgroup v2')
