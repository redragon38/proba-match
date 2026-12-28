#!/usr/bin/env python3
import os,sys,re,shutil,subprocess as sp
from pathlib import Path
JS=r"""let stage='CONFIG'
const fs=require('node:fs')
const {X509Certificate}=require('node:crypto')
function ca(v){
 if(!v)return 'NONE'
 try{
 const inline=v.includes('-----BEGIN CERTIFICATE-----')
 if(!inline&&(!v.startsWith('/')||!fs.statSync(v).isFile()||fs.statSync(v).size>1000000))return 'UNRESOLVED'
 const cert=new X509Certificate(inline?v:fs.readFileSync(v))
 if(!cert.ca||Date.parse(cert.validTo)<Date.now()||Date.parse(cert.validFrom)>Date.now())return 'INVALID'
 return inline?'INLINE':'FILE'
 }catch{return 'UNRESOLVED'}
}
function category(e){
 const code=e?.errorCode||e?.code
 const msg=String(e?.message||'')
 if(code==='MODULE_NOT_FOUND')return 'CLIENT_MISSING'
 if(/did not initialize|query engine|libssl/i.test(msg))return 'CLIENT_ENGINE'
 if(/unknown issuer|unknownissuer|self.signed|unable to get local issuer/i.test(msg))return 'CA_TRUST'
 if(/hostname mismatch|not valid for|does not match/i.test(msg))return 'HOST_MISMATCH'
 if(/certificate.*expired/i.test(msg))return 'CERT_EXPIRED'
 if(code==='P1011'||/tls|certificate/i.test(msg))return 'TLS'
 if(code==='P1000'||code==='P1010'||e?.meta?.code==='42501')return 'ACCESS'
 if(code==='P1001'||code==='P1002'||code==='P2024')return 'NETWORK_TIMEOUT'
 if(code==='P1013')return 'URL_OPTIONS'
 if(e?.meta?.code==='42P01')return 'TABLE_MISSING'
 if(code==='P2010'||code==='P2028')return 'QUERY_TX'
 return 'OTHER'
}
const main=async()=>{
 const a=process.env.USE_AIVEN_DATABASE==='true'
 const u=new URL(a?process.env.AIVEN_DATABASE_URL:process.env.DATABASE_URL)
 if(!['postgres:','postgresql:'].includes(u.protocol)) throw Error()
 const pooled=/pooler|pgbouncer/.test(u.hostname)||['6432','6543'].includes(u.port)||u.searchParams.get('pgbouncer')==='true'
 const provider=a||u.hostname.endsWith('.aivencloud.com')?'Aiven':u.hostname.endsWith('.neon.tech')?'Neon':/\.supabase\.(com|co)$/.test(u.hostname)?'Supabase':'PostgreSQL'
 console.log('SOURCE',provider,pooled?'POOL_HINT':'NO_POOL_HINT')

 const q=u.searchParams
 const mode=q.get('sslmode')
 console.log('CA URL',ca(q.get('sslcert')||q.get('sslrootcert')))
 for(const k of ['AIVEN_CA_CERT','AIVEN_CA_CERT_PATH','AIVEN_CA','AIVEN_CA_PEM','AIVEN_CA_CERTIFICATE','PGSSLROOTCERT','NODE_EXTRA_CA_CERTS','SSL_CERT_FILE','DATABASE_CA_CERT']){
 if(process.env[k])console.log('CA ENV',ca(process.env[k]))
 }
 for(const p of ['/app/ca.pem','/app/prisma/ca.pem','/run/secrets/aiven-ca.pem','/etc/ssl/certs/aiven-ca.pem']){
 if(fs.existsSync(p))console.log('CA MOUNT',ca(p))
 }
 console.log('POLICY',mode==='require'&&q.get('sslaccept')==='strict'?'STRICT':'NEEDS_REVIEW')
 stage='CLIENT'
 const {PrismaClient}=require('@prisma/client')
 stage='OPTIONS'
 if(![null,'prefer','require'].includes(mode)||q.has('sslrootcert')||['sslmode','sslaccept','sslcert'].some(k=>q.getAll(k).length>1))throw Error()
 // Tighten only in this process. Never retry with weaker settings.
 q.set('sslmode','require');q.set('sslaccept','strict');q.set('connection_limit','1');q.set('connect_timeout','7')
 stage='INIT'
 const db=new PrismaClient({datasourceUrl:u.toString(),log:[]})
 try{
 stage='CONNECT'
 await db.$connect()
 stage='TRANSACTION'
 await db.$transaction(async tx=>{
 stage='READ_ONLY'
 await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY')
 stage='SESSION'
 const [x]=await tx.$queryRawUnsafe("SELECT current_setting('transaction_read_only')='on' AS ro, current_setting('server_version_num')::int AS version,pg_is_in_recovery() AS standby")
 if(!x.ro)throw Error()
 console.log('VERSION',x.version)
 stage='TLS_STATUS'
 const [t]=await tx.$queryRawUnsafe('SELECT ssl AS tls FROM pg_stat_ssl WHERE pid=pg_backend_pid()')
 if(!t?.tls)throw Error()
 stage='SIZE'
 const [d]=await tx.$queryRawUnsafe('SELECT pg_database_size(current_database())::text AS bytes')
 console.log('SIZE',d.bytes)
 stage='LEASE'
 const [l]=await tx.$queryRawUnsafe("SELECT EXISTS(SELECT 1 FROM public.\"SyncLock\" WHERE key='football' AND \"expiresAt\">clock_timestamp() AT TIME ZONE 'UTC') AS busy")
 return [x.version,d.bytes,Number(l.busy),Number(x.standby)]
 },{timeout:12000}).then(r=>console.log('RESULT',...r))
 }finally{await db.$disconnect()}
}
main().catch(e=>{console.log('FAIL',stage,category(e));process.exitCode=1})"""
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
    for line in s.splitlines():
        if re.fullmatch(r'CA (URL|ENV|MOUNT) (NONE|UNRESOLVED|INVALID|FILE|INLINE)|POLICY (STRICT|NEEDS_REVIEW)|VERSION [0-9]{5,6}|SIZE [0-9]{1,19}|FAIL (CONFIG|CLIENT|OPTIONS|INIT|CONNECT|TRANSACTION|READ_ONLY|SESSION|TLS_STATUS|SIZE|LEASE) (CLIENT_MISSING|CLIENT_ENGINE|CA_TRUST|HOST_MISMATCH|CERT_EXPIRED|TLS|ACCESS|NETWORK_TIMEOUT|URL_OPTIONS|TABLE_MISSING|QUERY_TX|OTHER)',line):print(line)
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

