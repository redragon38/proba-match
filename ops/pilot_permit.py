"""One foreground observation. No files, probes, requests or daemon changes."""
import select, json, math, os, re, subprocess, sys, time
from pathlib import Path

pins={
 'cache':'5616878291a2eed594aee8db4dade5878cf7edcb475e59193904b198d9b830de',
 'app':'4907a468da10d9a74aa67a32afc80059b7422af60b603467eb6d73f6a6a58d4a',
 'worker':'4cf368cff5a91fdffd6c8ed375a7e5a8892a9f449822f7d390520c646dc4572c'}

names = {'app-'+s+'-1':s for s in [*pins,'scheduler','caddy']}
names['pm-cache30']='cache'

def need(ok):
    if not ok:
        raise ValueError()

def docker(*args):
    return subprocess.check_output(['/usr/bin/docker','--host=unix:///var/run/docker.sock',*args],
        env={'PATH':'/usr/bin:/bin'}, text=True, timeout=4, stderr=subprocess.DEVNULL).strip()

def free(path):
    v=os.statvfs(path)
    return v.f_bavail*v.f_frsize//1048576

def fields(path):
    return {r[0].rstrip(':'):r[1] for r in map(str.split,Path(path).read_text().splitlines()) if len(r)>1}

def snapshot():
    fmt=('{{.Name}} {{.Id}} {{.Image}} {{.State.Status}} {{.State.OOMKilled}} '
         '{{.State.StartedAt}} {{.State.Pid}} {{.RestartCount}} '
         '{{with index .State "Health"}}{{.Status}}{{else}}none{{end}} '
         '{{with .Config.Labels}}{{index . "com.docker.compose.project"}}|{{index . "com.docker.compose.service"}}{{else}}|{{end}}')
    rows=docker('container','inspect','-f',fmt,*names).splitlines()
    need(len(rows)==len(names))
    events=[]
    for key,row in zip(names,rows):
        name,cid,image,state,oom,start,pid,count,health,label=row.split()
        s=names[key]
        need(name=='/'+key and re.fullmatch('[a-f0-9]{64}',cid) and int(pid)>1 and int(count)>=0)
        need(state=='running' and oom=='false' and re.fullmatch('sha256:[a-f0-9]{64}',image))
        if key!='pm-cache30':need(label=='app|'+s)
        if s in pins:need(image=='sha256:'+pins[s] and health=='healthy')
        else:need(health in ('healthy','none'))
        cg,=Path('/proc/'+pid+'/cgroup').read_text().splitlines()
        need(cg.startswith('0::/') and cid in cg)
        path=(Path('/sys/fs/cgroup')/cg[4:]).resolve(strict=True)
        need(path.is_relative_to('/sys/fs/cgroup'))
        e=fields(path/'memory.events')
        events.extend(int(e[k]) for k in ('max','high','oom','oom_kill'))
        events.append(int(e.get('oom_group_kill',0)))
    root=docker('info','-f','{{.DockerRootDir}}')
    need(root.startswith('/'))
    events.append(int(fields('/proc/vmstat')['oom_kill']))
    cpu=tuple(map(int,Path('/proc/stat').read_text().splitlines()[0].split()[1:9]))
    need(len(cpu)==8)
    return (rows,events,root,Path('/proc/sys/kernel/random/boot_id').read_text()),cpu,int(fields('/proc/meminfo')['MemAvailable'])//1024,min(free(root),free('/opt/proba-match/app'))

def observe(sample=snapshot, clock=time.monotonic, wall=time.time, sleep=time.sleep):
    peak=0
    for i in range(11):
        if i:sleep(max(0,begin+60*i-clock()))
        identity,cpu,ram,disk=sample()
        now,utc=clock(),wall()
        if not i:
            begin,epoch,base,mem,space=now,utc,identity,ram,disk
        else:
            need(identity==base and 55<=now-prev<=65 and abs(now-begin-60*i)<=5)
            need(abs(utc-epoch-(now-begin))<=2)
            delta=[b-a for a,b in zip(last,cpu)]
            need(min(delta)>=0 and sum(delta)>0)
            peak=max(peak,math.ceil(100*(sum(delta)-delta[3])/sum(delta)))
            mem,space=min(mem,ram),min(space,disk)
        need(peak<50 and mem>=1536 and space>=2320)
        last,prev=cpu,now
    need(600<=now-begin<=605)
    return dict(utc=int(utc),samples=i+1,window_s=int(now-begin),ram_mib=mem,
                free_mib=space,cpu_pct=peak,oom_delta=0,restarts_delta=0)

def attest(data,answer):
    need(answer=='OVH-CLEAR' and 0<=time.time()-data['utc']<=45)
    return dict(data,stable=True,maintenance=False,ovh_checked=True)

if __name__=='__main__':
    try:
        need(os.geteuid()==0 and sys.argv[1:]==['--ovh-clear-at-start'])
        result=observe()
        with open('/dev/tty','r') as tty:
            print('OVH?',file=sys.stderr,flush=True)
            need(select.select([tty],[],[],45)[0])
            permit=attest(result,tty.readline(32).strip())
        print(json.dumps(permit,separators=(',',':')))
    except (Exception,KeyboardInterrupt):
        print('{"stable":false}')
        sys.exit(2)
