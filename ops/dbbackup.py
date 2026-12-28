#!/usr/bin/env python3
"""Host root only. check never dumps. No URL or database diagnostics printed."""
import os,sys,subprocess as sp,shutil,hashlib,tempfile,fcntl,re,resource,time,urllib.parse as url
from pathlib import Path
OUT=Path('/opt/proba-match/db-backups')
G=1024**3
PATH='/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'
def need(ok,msg):
    if not ok:raise SystemExit(msg)
def command(args,env=None,seconds=25):
    p=sp.run(args,env=env or {'PATH':PATH},stdin=sp.DEVNULL,stdout=sp.PIPE,stderr=sp.DEVNULL,timeout=seconds)
    need(p.returncode==0,'STOP '+args[0]+' failed; diagnostics suppressed')
    return p.stdout.decode().strip()
def connection(d):
    name='AIVEN_DATABASE_URL' if d.get('USE_AIVEN_DATABASE')=='true' else 'DATABASE_URL'
    u=url.urlsplit(d.get(name,''))
    q=url.parse_qs(u.query,keep_blank_values=True)
    need(u.scheme in ('postgres','postgresql') and u.hostname and u.username and u.password and not u.fragment,'STOP unsupported connection')
    need(u.hostname not in ('localhost','127.0.0.1') and not any(x in u.hostname for x in ['pooler','pgbouncer']) and u.port not in (6432,6543) and q.get('pgbouncer',['false'])==['false'],'STOP use direct DB snapshot')
    need(set(q)<=set('sslmode schema connection_limit pool_timeout connect_timeout pgbouncer'.split()) and q.get('schema',['public'])==['public'],'STOP unsupported DB parameters')
    need(q.get('sslmode',['require']) in (['require'],['verify-full'],['verify-ca']),'STOP unsupported TLS')
    db=url.unquote(u.path[1:])
    need(re.fullmatch('[A-Za-z0-9_.-]+',db) and re.fullmatch('[A-Za-z0-9.-]+',u.hostname),'STOP unsupported database or host')
    return dict(PATH=PATH,HOME='/nonexistent',PGHOST=u.hostname,PGPORT=str(u.port or 5432),PGDATABASE=db,PGUSER=url.unquote(u.username),PGPASSWORD=url.unquote(u.password),PGCONNECT_TIMEOUT='10',PGSSLMODE='verify-full',PGSSLROOTCERT='/etc/ssl/certs/ca-certificates.crt',PGOPTIONS='-c default_transaction_read_only=on -c lock_timeout=5000',PGAPPNAME='proba-readonly-backup')
def worker():
    pid=int(command(['docker','inspect','-f','{{.State.Pid}}','app-worker-1']))
    need(pid>1,'STOP worker offline')
    values={}
    for item in Path('/proc',str(pid),'environ').read_bytes().split(b'\0'):
        k,_,v=item.partition(b'=')
        if k in (b'USE_AIVEN_DATABASE',b'AIVEN_DATABASE_URL',b'DATABASE_URL'):values[k.decode()]=v.decode()
    need(int(command(['docker','inspect','-f','{{.State.Pid}}','app-worker-1']))==pid,'STOP worker changed')
    return connection(values)
def check(env):
    sql="""SELECT current_setting('server_version_num')::int/10000,
    pg_database_size(current_database()),current_setting('transaction_read_only'),
    pg_is_in_recovery(),EXISTS(SELECT 1 FROM public."SyncLock" WHERE key='football'
    AND "expiresAt" > (clock_timestamp() AT TIME ZONE 'UTC')),
    EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl)"""
    row=command(['psql','-X','-w','-At','-v','ON_ERROR_STOP=1','-c',sql],env).split('|')
    need(len(row)==6 and row[2:]==['on','f','f','t'],'STOP active football lease, standby, or unsafe connection')
    return int(row[0]),int(row[1])
def budget(size,free):
    need(size>0 and free>2*G+2*size+64*1024**2,'STOP insufficient disk reserve')
    return 2*size+64*1024**2
def backup(env,cap):
    with tempfile.TemporaryDirectory(dir=OUT) as tmp:
        p=Path(tmp)/'snapshot.dump'
        with p.open('xb') as out:
            os.fchmod(out.fileno(),0o600)
            def limit():
                resource.setrlimit(resource.RLIMIT_FSIZE,(cap,cap))
            r=sp.run(['pg_dump','-w','-Fc','-Z','3','--lock-wait-timeout=5s'],stdin=sp.DEVNULL,stdout=out,stderr=sp.DEVNULL,env=env,timeout=1200,preexec_fn=limit)
            need(r.returncode==0,'STOP pg_dump failed')
            out.flush();os.fsync(out.fileno())
        toc=command(['pg_restore','--list',str(p)],seconds=90)
        need(all('TABLE DATA public '+table+' ' in toc for table in ('SyncLock','DataSource','Match','CacheEntry')),'STOP incomplete archive')
        command(['pg_restore','--file=/dev/null',str(p)],seconds=1200)
        h=hashlib.sha256()
        with p.open('rb') as f:
            for chunk in iter(lambda:f.read(1048576),b''):h.update(chunk)
        target=OUT/time.strftime('worker-%Y%m%dT%H%M%SZ.dump',time.gmtime())
        os.link(p,target)
        with Path(str(target)+'.sha256').open('x') as f:
            f.write(h.hexdigest()+'  '+target.name+'\n');f.flush();os.fsync(f.fileno())
        print('ARCHIVE VALIDATED',target.name,target.stat().st_size,h.hexdigest(),flush=True)
        check(env)
        print('No active lease at final check')
def main():
    need(os.geteuid()==0 and sys.argv[1:] in (['check'],['backup']),'root: check | backup')
    os.umask(0o077);os.chdir('/')
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    missing=[x for x in ['docker','psql','pg_dump','pg_restore'] if not shutil.which(x,path=PATH)]
    need(not missing,'STOP missing '+' '.join(missing))
    OUT.mkdir(mode=0o700,exist_ok=True)
    need(not OUT.is_symlink() and OUT.is_dir() and OUT.stat().st_uid==0 and OUT.stat().st_mode&0o077==0,'STOP unsafe directory')
    with (OUT/'backup.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        env=worker()
        major,size=check(env)
        clients=[int(re.search(r'PostgreSQL\) (\d+)',command([x,'--version'])).group(1)) for x in ('pg_dump','pg_restore')]
        need(clients[0]==clients[1] and clients[0]>=major,'STOP incompatible clients')
        free=shutil.disk_usage(OUT).free
        print('server major',major,'client major',clients[0],'database bytes',size,'free bytes',free,flush=True)
        cap=budget(size,free)
        mem=next(int(l.split()[1]) for l in Path('/proc/meminfo').read_text().splitlines() if l.startswith('MemAvailable:'))
        need(mem>=1024**2,'STOP less than 1 GiB available')
        if sys.argv[1]=='backup':
            cap=budget(check(env)[1],shutil.disk_usage(OUT).free)
            backup(env,cap)
        else:print('CHECK OK only; no dump')
if __name__=='__main__':
    try:main()
    except Exception:sys.exit('STOP local or database failure; details suppressed')
