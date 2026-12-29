"""Candidate. dry is read-only. stage starts only a second cache. No retirement."""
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
def check(green=None):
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
    need(set(peers)==set(members)|({green} if green else set()),'unexpected network peer')
    step='names'
    need(('pm-cache30' in docker('ps','-a','--format','{{.Names}}').splitlines())==bool(green),'name taken')
    step="storage"
    storage=Path(docker('info','--format','{{.DockerRootDir}}'))
    need(storage.is_absolute() and len({p.stat().st_dev for p in (root,storage,Path('/root'))})==1,'filesystem')
    mem=next(int(l.split()[1])//1024 for l in Path('/proc/meminfo').read_text().splitlines() if l.startswith('MemAvailable:'))
    budget(shutil.disk_usage(storage).free//M,mem)
    return sha(json.dumps(identities).encode()),identities[1][1],identities[0][1]

import fcntl,time
state=Path('/root/pm-cache30')
path=root/'Caddyfile'
alias='pm-cache30'
ng="worker_processes auto;\npid /tmp/nginx.pid;\nerror_log /dev/stderr warn;\n\nevents {\n  worker_connections 1024;\n}\n\nhttp {\n  include /etc/nginx/mime.types;\n  default_type application/octet-stream;\n  map $uri $family {\n    default other;\n    ~^/(match|matchs|joueur|equipe|competition|guides-football|api|_next)(/|$) $1;\n    / home;\n    /healthz.txt health;\n  }\n  map \"$family:$status\" $record {\n    default 1;\n    \"health:200\" 0;\n  }\n  log_format compact '$time_iso8601 $family $status $body_bytes_sent $request_time $upstream_cache_status';\n  access_log /dev/stdout compact if=$record;\n  sendfile on;\n  keepalive_timeout 65;\n  # These Vercel-specific headers are inert on the VPS and confused cache diagnostics.\n  proxy_hide_header Vercel-CDN-Cache-Control;\n  proxy_hide_header Date;\n\n  # Docker Compose recreates containers with new addresses. Resolve service names\n  # continuously so Nginx never keeps forwarding to a removed container IP.\n  resolver 127.0.0.11 valid=10s ipv6=off;\n\n  proxy_cache_path /var/cache/nginx/pages levels=1:2 keys_zone=pages:20m max_size=56m min_free=24m inactive=1h use_temp_path=off;\n  proxy_cache_path /var/cache/nginx/static levels=1:2 keys_zone=static:10m max_size=24m min_free=24m inactive=7d use_temp_path=off;\n\n  upstream frontend {\n    zone frontend 64k;\n    server app:3000 resolve max_fails=1 fail_timeout=15s;\n    keepalive 16;\n  }\n\n  map $request_uri $skip_page_cache {\n    default 0;\n    ~^/api/ 1;\n    ~^/admin(?:/|$) 1;\n    ~^/recherche(?:\\?|$) 1;\n    ~^/favoris(?:\\?|$) 1;\n    ~^/parametres(?:\\?|$) 1;\n  }\n\n  server {\n    listen 8080;\n    server_name _;\n\n    # A health probe must reach Next.js. A cached 200 would hide a dead upstream.\n    location = /healthz.txt {\n      add_header X-Proba-Route pm-cache30 always;\n      proxy_pass http://frontend;\n      proxy_set_header Host $host;\n      proxy_connect_timeout 2s;\n      proxy_read_timeout 5s;\n      proxy_next_upstream error timeout http_502 http_503 http_504;\n      proxy_next_upstream_tries 2;\n      proxy_cache off;\n      add_header Cache-Control \"no-store\" always;\n      add_header X-Proba-Cache \"BYPASS\" always;\n    }\n\n    location /_next/static/ {\n      proxy_pass http://frontend;\n      proxy_set_header Host $host;\n      proxy_next_upstream error timeout http_502 http_503 http_504;\n      proxy_next_upstream_tries 2;\n      proxy_cache static;\n      proxy_cache_valid 200 7d;\n      proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;\n      add_header X-Proba-Cache $upstream_cache_status always;\n    }\n\n    location /_next/image {\n      proxy_pass http://frontend;\n      proxy_set_header Host $host;\n      proxy_next_upstream error timeout http_502 http_503 http_504;\n      proxy_next_upstream_tries 2;\n      proxy_cache static;\n      proxy_cache_valid 200 7d;\n      proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;\n      add_header X-Proba-Cache $upstream_cache_status always;\n    }\n\n    location ~ ^/(competition-logos|team-logos|brand)/ {\n      proxy_pass http://frontend;\n      proxy_set_header Host $host;\n      proxy_next_upstream error timeout http_502 http_503 http_504;\n      proxy_next_upstream_tries 2;\n      proxy_cache static;\n      proxy_cache_valid 200 7d;\n      proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;\n      add_header X-Proba-Cache $upstream_cache_status always;\n    }\n\n    location / {\n      proxy_pass http://frontend;\n      proxy_http_version 1.1;\n      proxy_set_header Host $host;\n      proxy_set_header X-Forwarded-Host $host;\n      proxy_set_header X-Forwarded-Proto https;\n      proxy_set_header X-Real-IP $remote_addr;\n      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n      proxy_connect_timeout 3s;\n      proxy_read_timeout 12s;\n      proxy_next_upstream error timeout http_502 http_503 http_504;\n      proxy_next_upstream_tries 2;\n\n      proxy_cache pages;\n      proxy_cache_methods GET HEAD;\n      proxy_cache_key \"$scheme$request_method$host$request_uri\";\n      proxy_cache_bypass $skip_page_cache;\n      proxy_no_cache $skip_page_cache $upstream_http_set_cookie;\n      proxy_ignore_headers Cache-Control Expires;\n      proxy_cache_valid 200 5m;\n      proxy_cache_background_update on;\n      proxy_cache_lock on;\n      proxy_cache_lock_timeout 10s;\n      proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;\n      add_header X-Proba-Cache $upstream_cache_status always;\n    }\n  }\n}\n".encode()
target='2bb85a05e438e97d63722014cd9c0a4e1189c6b017a6f9ce5672367ad0e71028'
def save(k,b):
    with (state/k).open('xb') as f:
        f.write(b);f.flush();os.fsync(f.fileno())
    need((state/k).read_bytes()==b,'backup')
def verify_files():
    need(state.resolve()==state and state.is_dir() and state.stat().st_uid==0 and stat.S_IMODE(state.stat().st_mode)==0o700,'permissions')
    for k,h in [('before',configs['Caddyfile']),('after',target),('nginx.conf',sha(ng))]:
        f=state/k
        need(f.resolve()==f and f.is_file() and f.stat().st_uid==0 and f.stat().st_mode&0o077==0 and sha(f.read_bytes())==h,'snapshot')
    return json.loads((state/'ids').read_bytes())
def health(cid):
    return docker('inspect','-f','{{.State.Health.Status}}',cid)=='healthy'
def green_ok(cid):
    raw=docker('inspect','-f','{{.Id}}\n{{.Image}}\n{{json .HostConfig.LogConfig}}\n{{json .HostConfig.Tmpfs}}\n{{.HostConfig.Memory}}\n{{.HostConfig.MemorySwap}}\n{{.RestartCount}}\n{{json .NetworkSettings.Networks}}\n{{json .Mounts}}',alias).splitlines()
    need(raw[:2]==[cid,'sha256:'+pins['cache']] and raw[4:7]==[str(256*M),str(256*M),'0'],'green identity')
    need(json.loads(raw[2])=={'Type':'json-file','Config':{'max-size':'10m','max-file':'5','compress':'true'}},'rotation')
    need(json.loads(raw[3])=={'/var/cache/nginx':'size=128m,mode=0755'},'tmpfs')
    net=json.loads(raw[7]);mounts=json.loads(raw[8])
    need(set(net)=={'app_default'} and alias in net['app_default']['Aliases'] and 'cache' not in net['app_default']['Aliases'],'alias')
    need(any(m['Destination']=='/etc/nginx/nginx.conf' and not m['RW'] and m['Source']==str(state/'nginx.conf') for m in mounts),'green bind')
    need(health(cid),'green unhealthy')
    need(docker('inspect','-f','{{.HostConfig.RestartPolicy.Name}}',cid)=='unless-stopped','green restart policy')
    docker('exec',cid,'nginx','-t')
def stage(expected):
    need(sha(ng)=='0f68deeb15dbecbb0c0532b315512488c05bfa18bb9b5531b8b304ca637b1023','nginx candidate')
    identity=check()
    need(identity[0]==expected,'preflight drift')
    state.mkdir(mode=0o700)
    old=path.read_bytes()
    need(sha(old)==configs['Caddyfile'],'backup drift')
    save('before',old);save('after',old.replace(b'reverse_proxy cache:8080',b'reverse_proxy pm-cache30:8080'))
    save('nginx.conf',ng);save('ids',json.dumps(identity).encode())
    verify_files()
    handle=os.open(state,os.O_DIRECTORY);os.fsync(handle);os.close(handle)
    need(check()==identity,'drift')
    cid=docker('run','-d','--pull=never','--restart=unless-stopped','--name',alias,'--network','app_default','--network-alias',alias,
       '--memory','256m','--memory-swap','256m','--tmpfs','/var/cache/nginx:size=128m,mode=0755',
       '--mount','type=bind,source='+str(state/'nginx.conf')+',target=/etc/nginx/nginx.conf,readonly',
       '--log-driver=json-file','--log-opt','max-size=10m','--log-opt','max-file=5','--log-opt','compress=true',
       '--health-cmd','wget -q -O /dev/null http://127.0.0.1:8080/healthz.txt','--health-interval=15s','--health-timeout=5s',
       'sha256:'+pins['cache'])
    need(re.fullmatch('[a-f0-9]{64}',cid),'green id')
    save('green',cid.encode())
    for _ in range(25):
        if health(cid):break
        time.sleep(2)
    green_ok(cid);need(check(cid)==identity,'drift after stage')
    probe(identity[1],alias)
    print('STAGED ONLY',cid)
def probe(caddy,name):
    docker('exec',caddy,'wget','-q','-T','3','-O','/dev/null','http://'+name+':8080/healthz.txt')
def write_bound(data,expected):
    need(path.resolve()==path and path.stat().st_nlink==1,'unsafe file')
    with os.fdopen(os.open(path,os.O_RDWR|os.O_NOFOLLOW),'r+b',buffering=0) as f:
        previous=f.read()
        need(sha(previous) in expected,'unexpected Caddy contents')
        def persist(b):
            f.seek(0);need(f.write(b)==len(b),'short write');f.truncate();os.fsync(f.fileno())
        try:persist(data)
        except BaseException:
            persist(previous);raise
        need(os.path.samestat(os.fstat(f.fileno()),path.stat()) and path.read_bytes()==data,'persistence')
def reload_edge(caddy):
    for action in ('validate','reload'):
        docker('exec',caddy,'caddy',action,'--config','/etc/caddy/Caddyfile','--adapter','caddyfile')
    need(docker('exec',caddy,'sha256sum','/etc/caddy/Caddyfile').split()[0]==sha(path.read_bytes()),'bind changed')
    result=subprocess.run(['curl','-q','--noproxy','*','--resolve','proba-match.com:443:127.0.0.1','--max-time','8','-fsS','-o','/dev/null','-D','-','-w','%{http_code}','https://proba-match.com/healthz.txt'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,check=True)
    need(result.stdout.endswith(b'200'),'HTTP status')
    marker=b'x-proba-route: pm-cache30' in result.stdout.lower().splitlines()
    need(marker==(sha(path.read_bytes())==target),'route mismatch')
def ready():
    identity=tuple(verify_files())
    green=(state/'green').read_text()
    green_ok(green);probe(identity[1],alias);probe(identity[1],'cache')
    need(check(green)==identity,'stage drift')
    print('READY before switch; Caddy unchanged',green)
def cutover(undo):
    identity=tuple(verify_files());_,edge,old=identity
    for s,cid in [('cache',old),('caddy',edge)]:
        need(docker('inspect','-f','{{.Id}}','app-'+s+'-1')==cid,'container drift')
    need(health(old),'old unavailable')
    probe(edge,'cache')
    pid=int(docker('inspect','-f','{{.State.Pid}}',edge))
    need((Path('/proc')/str(pid)/'root/etc/caddy/Caddyfile').samefile(path),'bind drift')
    before=(state/'before').read_bytes()
    if undo:
        write_bound(before,{target,configs['Caddyfile']});reload_edge(edge);print('RESTORED');return
    green=(state/'green').read_text()
    green_ok(green);probe(edge,alias)
    need(check(green)==identity,'stage drift')
    try:
        write_bound((state/'after').read_bytes(),{configs['Caddyfile']})
        reload_edge(edge);green_ok(green);need(health(old),'old drift')
    except BaseException:
        write_bound(before,{target,configs['Caddyfile']});reload_edge(edge)
        print('RESTORED after failed switch');raise
    print('SWITCHED check public routes independently; keep old')
if __name__=='__main__':
    try:
        need(os.geteuid()==0,'root')
        os.umask(0o077)
        lock=os.open(root,os.O_DIRECTORY);fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        args=sys.argv[1:]
        if args==['dry']: print('dry fingerprint',check()[0])
        elif len(args)==2 and args[0]=='stage':stage(args[1])
        elif args==['ready']:ready()
        elif args in (['switch'],['rollback']):
            signal.signal(signal.SIGHUP,signal.SIG_IGN)
            signal.signal(signal.SIGTERM,signal.SIG_IGN)
            cutover(args==['rollback'])
        else:sys.exit('dry | stage fingerprint | ready | switch | rollback')
    except Exception as e:sys.exit('STOP '+step+' '+type(e).__name__)

