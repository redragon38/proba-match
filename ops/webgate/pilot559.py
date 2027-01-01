"""One foreground observation. No files, probes, requests or daemon changes."""
import hashlib, select, json, math, os, re, subprocess, sys, time
from pathlib import Path, PurePosixPath

pins={
 'cache':'5616878291a2eed594aee8db4dade5878cf7edcb475e59193904b198d9b830de',
 'app':'4907a468da10d9a74aa67a32afc80059b7422af60b603467eb6d73f6a6a58d4a',
 'worker':'4cf368cff5a91fdffd6c8ed375a7e5a8892a9f449822f7d390520c646dc4572c'}

names = {'app-'+s+'-1':s for s in [*pins,'scheduler','caddy']}
names['pm-cache30']='cache'

# Only reviewed source changes can select a delta. No CLI/env pin overrides.
# Set to (full revision, manifest SHA256, build ID, absolute release directory)
# together with the deployment. None requires the original unmounted web.
WEB_DELTA=('559ff478b1a9c227a01120800f688f339a3ad36a','0a4ed2dae8ebc677b5b501d4e652ced7962827a626e02bb468926e0f3700af7f','hRmgZm_-NQKtdzWBCYC5O','/opt/proba-match/web-20261230-seo')
stage='START'
metrics={'samples':0}

def mark(code):
    global stage
    stage=code

def need(ok,code=None):
    if not ok:
        if code:mark(code)
        raise ValueError()

def refusal(exc):
    code=stage
    if isinstance(exc,KeyboardInterrupt):code='INTERRUPTED'
    elif isinstance(exc,subprocess.TimeoutExpired):code+='_TIMEOUT'
    elif isinstance(exc,subprocess.CalledProcessError):code+='_FAILED'
    elif isinstance(exc,PermissionError):code+='_DENIED'
    return dict(stable=False,code=code,**metrics)

def verify_web(labels,mounts):
    relevant=[]
    for m in mounts:
        dest=PurePosixPath(m['Destination'])
        need(dest.is_absolute() and '..' not in dest.parts,'WEB_DEST')
        if dest in (PurePosixPath('/'),PurePosixPath('/app')) or dest.is_relative_to('/app/.next'):
            relevant.append(m)
    if WEB_DELTA is None:
        need(all(v in (None,'') for v in labels) and not relevant,'WEB_UNEXPECTED_DELTA')
        return
    rev,pin,build,folder=WEB_DELTA
    need(re.fullmatch('[a-f0-9]{40}',rev) and re.fullmatch('[a-f0-9]{64}',pin)
         and re.fullmatch('[A-Za-z0-9_-]{1,100}',build),'WEB_PROFILE')
    need(labels==[rev,pin,build],'WEB_LABELS')
    root=Path(folder)
    payload=root/'payload/.next'
    need(root.is_absolute() and len(relevant)==1,'WEB_MOUNT_COUNT')
    m=relevant[0]
    need(m['Destination']=='/app/.next' and m['Type']=='bind' and m['RW'] is False
         and m['Source']==str(payload),'WEB_BIND')
    mark('WEB_FILES')
    meta=root/'release.json'
    bid=payload/'BUILD_ID'
    for p,limit in ((meta,4096),(bid,128)):
        need(p.resolve(strict=True)==p and p.is_file() and p.stat().st_size<limit)
    raw=meta.read_bytes()
    need(hashlib.sha256(raw).hexdigest()==pin,'WEB_MANIFEST')
    data=json.loads(raw)
    need(data['target']==rev and data['base']=='sha256:'+pins['app']
         and data['build']==build and bid.read_text().strip()==build,'WEB_BUILD')

def web(cid):
    mark('WEB_INSPECT')
    fmt=' '.join('{{json (index .Config.Labels "com.proba.web.'+k+'")}}' for k in ('revision','manifest','build'))
    # Use separate lines so whitespace inside labels cannot change field boundaries.
    fmt=fmt.replace('}} {{','}}\n{{')+'\n{{json .Mounts}}'
    values=[json.loads(v) for v in docker('container','inspect','-f',fmt,cid).splitlines()]
    need(len(values)==4 and isinstance(values[-1],list),'WEB_FORMAT')
    verify_web(values[:3],values[-1])

def docker(*args):
    return subprocess.check_output(['/usr/bin/docker','--host=unix:///var/run/docker.sock',*args],
        env={'PATH':'/usr/bin:/bin'}, text=True, timeout=4, stderr=subprocess.DEVNULL).strip()

def free(path):
    v=os.statvfs(path)
    return v.f_bavail*v.f_frsize//1048576

def fields(path):
    return {r[0].rstrip(':'):r[1] for r in map(str.split,Path(path).read_text().splitlines()) if len(r)>1}

def snapshot():
    mark('MEMINFO')
    ram=int(fields('/proc/meminfo')['MemAvailable'])//1024
    metrics['ram_mib']=min(metrics.get('ram_mib',ram),ram)
    mark('DOCKER_INSPECT')
    fmt=ROW_FORMAT
    rows=docker('container','inspect','-f',fmt,*names).splitlines()
    need(len(rows)==len(names),'CONTAINER_COUNT')
    events=[]
    for key,row in zip(names,rows):
        mark('ROW_FORMAT')
        name,cid,image,state,oom,start,pid,count,health,label=row.split()
        s=names[key]
        need(name=='/'+key and re.fullmatch('[a-f0-9]{64}',cid) and int(pid)>1 and int(count)>=0,'IDENTITY')
        need(state=='running' and oom=='false' and re.fullmatch('sha256:[a-f0-9]{64}',image),'STATE')
        if key!='pm-cache30':need(label=='app|'+s,'COMPOSE_LABEL')
        if s in pins:
            need(image=='sha256:'+pins[s], 'IMAGE_'+s.upper())
            need(health=='healthy','HEALTH')
        else:need(health in ('healthy','none'),'HEALTH')
        if s=='app':web(cid)
        mark('CGROUP_LAYOUT')
        cg,=Path('/proc/'+pid+'/cgroup').read_text().splitlines()
        need(cg.startswith('0::/') and cid in cg)
        mark('CGROUP_PATH')
        path=(Path('/sys/fs/cgroup')/cg[4:]).resolve(strict=True)
        need(path.is_relative_to('/sys/fs/cgroup'))
        mark('CGROUP_EVENTS')
        e=fields(path/'memory.events')
        events.extend(int(e[k]) for k in ('max','high','oom','oom_kill'))
        events.append(int(e.get('oom_group_kill',0)))
    mark('DOCKER_INFO')
    root=docker('info','-f','{{.DockerRootDir}}')
    need(root.startswith('/'))
    mark('VMSTAT')
    events.append(int(fields('/proc/vmstat')['oom_kill']))
    mark('CPU_READ')
    cpu=tuple(map(int,Path('/proc/stat').read_text().splitlines()[0].split()[1:9]))
    need(len(cpu)==8)
    mark('BOOT')
    boot=Path('/proc/sys/kernel/random/boot_id').read_text()
    mark('STATVFS')
    disk=min(free(root),free('/opt/proba-match/app'))
    metrics['free_mib']=min(metrics.get('free_mib',disk),disk)
    return (rows,events,root,boot),cpu,ram,disk

ROW_FORMAT=('{{.Name}} {{.Id}} {{.Image}} {{.State.Status}} {{.State.OOMKilled}} '
         '{{.State.StartedAt}} {{.State.Pid}} {{.RestartCount}} '
         '{{with index .State "Health"}}{{.Status}}{{else}}none{{end}} '
         '{{with .Config.Labels}}{{with index . "com.docker.compose.project"}}{{.}}{{end}}|{{with index . "com.docker.compose.service"}}{{.}}{{end}}{{else}}|{{end}}')
def observe(sample=snapshot, clock=time.monotonic, wall=time.time, sleep=time.sleep):
    peak=0
    for i in range(11):
        if i:sleep(max(0,begin+60*i-clock()))
        mark('SAMPLE')
        identity,cpu,ram,disk=sample()
        metrics.update(samples=i+1,ram_mib=min(metrics.get('ram_mib',ram),ram),
                       free_mib=min(metrics.get('free_mib',disk),disk))
        now,utc=clock(),wall()
        if not i:
            begin,epoch,base,mem,space=now,utc,identity,ram,disk
        else:
            need(identity==base,'IDENTITY_CHANGE' if identity[0]!=base[0] else 'COUNTERS_OR_HOST_CHANGE')
            need(55<=now-prev<=65 and abs(now-begin-60*i)<=5,'INTERVAL')
            need(abs(utc-epoch-(now-begin))<=2,'CLOCK')
            delta=[b-a for a,b in zip(last,cpu)]
            need(min(delta)>=0 and sum(delta)>0,'CPU_COUNTERS')
            peak=max(peak,math.ceil(100*(sum(delta)-delta[3])/sum(delta)))
            mem,space=min(mem,ram),min(space,disk)
        if i:metrics['cpu_pct']=peak
        need(peak<50,'CPU')
        need(mem>=1536,'RAM')
        need(space>=2320,'DISK')
        last,prev=cpu,now
    need(600<=now-begin<=605,'WINDOW')
    return dict(utc=int(utc),samples=i+1,window_s=int(now-begin),ram_mib=mem,
                free_mib=space,cpu_pct=peak,oom_delta=0,restarts_delta=0)

def attest(data,answer):
    need(answer=='OVH-CLEAR' and 0<=time.time()-data['utc']<=45,'OVH_CONFIRM')
    return dict(data,stable=True,maintenance=False,ovh_checked=True)

if __name__=='__main__':
    try:
        need(os.geteuid()==0,'ROOT')
        if sys.argv[1:]==['--diagnose']:
            snapshot()
            metrics['samples']=1
            need(metrics['ram_mib']>=1536,'RAM')
            need(metrics['free_mib']>=2320,'DISK')
            need(False,'SINGLE_SAMPLE_ONLY')
        need(sys.argv[1:]==['--ovh-clear-at-start'],'ARGUMENTS')
        result=observe()
        mark('OVH_TTY')
        with open('/dev/tty','r') as tty:
            print('OVH?',file=sys.stderr,flush=True)
            need(select.select([tty],[],[],45)[0],'OVH_TIMEOUT')
            permit=attest(result,tty.readline(32).strip())
        print(json.dumps(permit,separators=(',',':')))
    except (Exception,KeyboardInterrupt) as exc:
        print(json.dumps(refusal(exc),separators=(',',':')))
        sys.exit(2)
