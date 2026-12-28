#!/usr/bin/env python3
import os,sys,re,shutil,subprocess as sp
from pathlib import Path
JS=r"""const main=async()=>{
 const a=process.env.USE_AIVEN_DATABASE==='true'
 const u=new URL(a?process.env.AIVEN_DATABASE_URL:process.env.DATABASE_URL)
 if(!['postgres:','postgresql:'].includes(u.protocol)) throw Error()
 const pooled=/pooler|pgbouncer/.test(u.hostname)||['6432','6543'].includes(u.port)||u.searchParams.get('pgbouncer')==='true'
 const provider=a||u.hostname.endsWith('.aivencloud.com')?'Aiven':u.hostname.endsWith('.neon.tech')?'Neon':/\.supabase\.(com|co)$/.test(u.hostname)?'Supabase':'PostgreSQL'
 console.log('SOURCE',provider,pooled?'POOL_HINT':'NO_POOL_HINT')
 const {PrismaClient}=require('@prisma/client')
 if(!['require','prefer',null].includes(u.searchParams.get('sslmode')))throw Error()
 u.searchParams.set('sslmode','require')
 u.searchParams.set('sslaccept','strict')
 u.searchParams.set('connection_limit','1')
 u.searchParams.set('connect_timeout','8')
 const db=new PrismaClient({datasourceUrl:u.toString(),log:[]})
 try{
 const [r]=await db.$transaction(async tx=>{
 await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY')
 return tx.$queryRawUnsafe(`SELECT current_setting('server_version_num')::int AS version,
 pg_database_size(current_database())::text AS bytes,
 current_setting('transaction_read_only')='on' AS ro,
 pg_is_in_recovery() AS standby,
 EXISTS(SELECT 1 FROM pg_stat_ssl WHERE pid=pg_backend_pid() AND ssl) AS tls,
 EXISTS(SELECT 1 FROM public."SyncLock" WHERE key='football' AND "expiresAt">clock_timestamp() AT TIME ZONE 'UTC') AS busy`)
 },{timeout:10000})
 if(!r.ro||!r.tls)throw Error()
 console.log('RESULT',r.version,r.bytes,Number(r.busy),Number(r.standby))
 }finally{await db.$disconnect()}
}
main().catch(()=>{process.exitCode=1})"""
M=1024**2
def run(*args,data=None):
    p=sp.run(args,input=data,text=True,stdout=sp.PIPE,stderr=sp.DEVNULL,timeout=30,env={'PATH':'/usr/sbin:/usr/bin:/sbin:/bin'})
    return p.stdout
def tools(major):
    found=set()
    for pid in run('docker','ps','-q').split():
        if not re.fullmatch('[a-f0-9]{12}',pid):continue
        n=run('docker','inspect','-f','{{.State.Pid}}',pid).strip()
        if not n.isdigit() or int(n)<2:continue
        root=Path('/proc',n,'root')
        for d in [root/'usr/bin',root/'usr/local/bin',*root.glob('usr/lib/postgresql/*/bin')]:
            if all((d/x).is_file() and not (d/x).is_symlink() and os.access(d/x,os.X_OK) for x in ('psql','pg_dump','pg_restore')):
                v=d.parent.name
                found.add((pid,v if v.isdigit() else 'unknown'))
    print('Running client paths (not executed)',sorted(found))
    images=run('docker','image','ls','--no-trunc','--format','{{.ID}} {{.Repository}}:{{.Tag}}')
    candidates=set()
    for line in images.splitlines():
        m=re.fullmatch(r'sha256:([a-f0-9]{64}) (?:docker.io/library/|library/)?postgres:(\d+)[.\w-]*',line)
        if m and int(m[2])>=major:candidates.add((m[1][:12],m[2]))
    print('Local postgres tags (candidates only)',sorted(candidates))
    if major:
        pkg='postgresql-client-'+str(major)
        out=run('apt-cache','policy',pkg)
        print(pkg,'cached candidate',bool(re.search(r'Candidate:\s+[0-9]',out)))
def main():
    if os.geteuid()!=0:sys.exit('root required')
    free=shutil.disk_usage('/opt/proba-match').free
    ram=next(int(l.split()[1])*1024 for l in Path('/proc/meminfo').read_text().splitlines() if l.startswith('MemAvailable:'))
    print('free MiB',free//M,'available RAM MiB',ram//M,flush=True)
    if ram<512*M:sys.exit('STOP low RAM')
    s=run('docker','exec','-i','app-worker-1','node','--max-old-space-size=96','-',data=JS)
    source=re.search(r'^SOURCE (Aiven|Neon|Supabase|PostgreSQL) (POOL_HINT|NO_POOL_HINT)$',s,re.M)
    if source:print(source[0])
    r=re.search(r'^RESULT ([0-9]{5,6}) ([0-9]{1,19}) ([01]) ([01])$',s,re.M)
    tools(int(r[1])//10000 if r else 0)
    if not r:sys.exit('STOP Prisma/TLS/read-only query unavailable; no backup')
    ver,size,busy,standby=map(int,r.groups())
    print('PG version_num',ver,'DB bytes',size,'active lease',busy,'standby',standby,'TLS read-only confirmed')
    print('remaining after conservative reserve MiB',(free-2112*M-2*size)//M)
    if busy or standby or ram<1024*M or free<=2112*M+2*size or not source or source[2]=='POOL_HINT':sys.exit('STOP backup prerequisites not met')
    print('Diagnostic only; verify direct endpoint and client versions separately')
if __name__=='__main__':
    try:main()
    except Exception:sys.exit('STOP diagnostic unavailable; details suppressed')
