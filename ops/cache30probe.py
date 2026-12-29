"""Only dry-run, no writes, no HTTP, no env/command/log dump."""
import hashlib,json,os,sys,shutil,stat,subprocess,signal,re
from pathlib import Path
root=Path('/opt/proba-match/app')
M=1048576
pins={
 'cache':'5616878291a2eed594aee8db4dade5878cf7edcb475e59193904b198d9b830de',
 'app':'4907a468da10d9a74aa67a32afc80059b7422af60b603467eb6d73f6a6a58d4a',
 'worker':'4cf368cff5a91fdffd6c8ed375a7e5a8892a9f449822f7d390520c646dc4572c'}
configs={'Caddyfile':'12e8e3185a592e119a1efb6ca6beced721a5398575a20465ee5e80705488d7be',
'ops/nginx.conf':'99ec570a3c2d6d79a8e1d4986c2299b3e07711d4108f1287b83206ecd6c371e7',
'compose.production.yml':'2107c55d9e8786c0bcf1969206c52a00d3e884283944328376f481ebfab3ee95'}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def docker(*a):
    try:return subprocess.check_output(['docker','--host=unix:///var/run/docker.sock',*a],
        timeout=5,text=True,stderr=subprocess.PIPE).strip()
    except subprocess.CalledProcessError as exc:
        category=next((tag for word,tag in [('template','template'),('no such','missing'),('permission denied','permissions'),('connect','daemon')] if word in (exc.stderr or '').lower()),'other')
        sys.exit('STOP '+step+' '+category+' rc='+str(exc.returncode))
    except subprocess.TimeoutExpired:sys.exit('STOP '+step+' timeout')
step='network'
def budget(free,mem):
    print('free/available RAM MiB',free,mem,'release ceiling after 80 MiB cache allowance',free-2176-80)
    need(free>=2176+80+64 and mem>=1024+256+128,'capacity')
def check():
    global step
    for rel,h in configs.items():
        p=root/rel
        need(p.resolve()==p and p.is_file() and p.stat().st_size<262144 and sha(p.read_bytes())==h,rel+' drift')
    cad=(root/'Caddyfile').read_bytes()
    need(cad.count(b'reverse_proxy cache:8080')==1,'directive')
    print('candidate Caddy SHA256',sha(cad.replace(b'reverse_proxy cache:8080',b'reverse_proxy pm-cache30:8080')))
    net=docker('network','inspect','-f','{{.Id}}','app_default')
    need(re.fullmatch('[a-f0-9]{64}',net),'network')
    peers=json.loads(docker('network','inspect','-f','{{json .Containers}}',net))
    members={};identities=[]
    fields=['Id','Image','State.Status','State.Pid','State.OOMKilled','RestartCount','Mounts','NetworkSettings.Networks','HostConfig.LogConfig','HostConfig.RestartPolicy.Name']
    for s in ('cache','caddy','app','worker','scheduler'):
        target='app-'+s+'-1'
        step=s+' identity'
        rows=docker('inspect','-f','\n'.join('{{json .'+f+'}}' for f in fields),target).splitlines()
        cid,img,state,pid,oom,rc,mounts,nets,log,restart=map(json.loads,rows)
        step=s+' health'
        # Never print State or retain probe results. Absent health is allowed only for non-pinned services.
        health=json.loads(docker('inspect','-f','{{json .State}}',cid)).get('Health')
        rows.append('none' if health is None else health['Status'])
        step=s+' checks'
        need(cid in peers and peers[cid]['Name']==target and re.fullmatch('sha256:[a-f0-9]{64}',img),s+' identity')
        members[cid]=s
        print(s,cid,img,'restarts',rc,flush=True)
        if s in pins:need(img=='sha256:'+pins[s],s+' image')
        need(state=='running' and not oom and rows[-1] in (['healthy'] if s in pins else ['healthy','none']),s+' state')
        n=nets['app_default']
        need(n['NetworkID']==net and s in (n['Aliases'] or []) and 'pm-cache30' not in n['Aliases'],s+' aliases')
        identities.append([s,cid,img,rc,pid,net])
        if s in ('cache','caddy'):
            need(restart in ('always','unless-stopped'),s+' restart policy')
            loc,rel=('/etc/caddy/Caddyfile','Caddyfile') if s=='caddy' else ('/etc/nginx/nginx.conf','ops/nginx.conf')
            bind=[m for m in mounts if m['Destination']==loc]
            need(len(bind)==1 and not bind[0]['RW'] and bind[0]['Type']=='bind' and bind[0]['Source']==str(root/rel) and (Path('/proc')/str(pid)/'root'/loc[1:]).samefile(root/rel),s+' bind')
        if s=='cache':
            need(log['Type']=='json-file' and 'max-size' not in (log.get('Config') or {}),'log changed')
            need(any(m.get('Name')=='app_nginx-cache' and m['RW'] and m['Destination']=='/var/cache/nginx' for m in mounts),'cache volume')
    need(set(peers)==set(members),'unexpected network peer')
    step='names'
    need('pm-cache30' not in docker('ps','-a','--format','{{.Names}}').splitlines(),'name taken')
    step="storage"
    storage=Path(docker('info','--format','{{.DockerRootDir}}'))
    need(storage.is_absolute() and len({p.stat().st_dev for p in (root,storage,Path('/root'))})==1,'filesystem')
    mem=next(int(l.split()[1])//1024 for l in Path('/proc/meminfo').read_text().splitlines() if l.startswith('MemAvailable:'))
    budget(shutil.disk_usage(storage).free//M,mem)
    print('dry fingerprint',sha(json.dumps(identities).encode()),'recheck immediately before staging; NO CUTOVER')
if __name__=='__main__':
    try:
        signal.alarm(45)
        need(os.geteuid()==0 and sys.argv[1:]==['dry'],'root dry only')
        check()
    except Exception as e:sys.exit('STOP '+step+' '+(str(e) if type(e)==ValueError and len(e.args)==1 and re.fullmatch('[a-zA-Z0-9 ./_-]{1,48}',str(e)) else type(e).__name__))
