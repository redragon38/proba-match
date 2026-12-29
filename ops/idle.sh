#!/bin/sh
set -eu
w=app-worker-1
s=app-scheduler-1
test "$(docker inspect -f '{{.Image}}' "$w")" = sha256:4cf368cff5a91fdffd6c8ed375a7e5a8892a9f449822f7d390520c646dc4572c || { echo STOP-worker-image; exit 1; }
case "${1:-options}" in
 options|tls|db)
 docker exec -i "$w" node --max-old-space-size=48 - "${1:-options}" <<'JS'
const fs=require('node:fs'),tls=require('node:tls'),net=require('node:net')
const env=process.env
const known='sslmode sslaccept sslcert sslrootcert sslidentity sslpassword sslkey schema pgbouncer connection_limit pool_timeout connect_timeout socket_timeout statement_cache_size options application_name channel_binding'.split(' ')
function plan(raw){
 const u=new URL(raw), q=u.searchParams, keys=[...q.keys()]
 const value=(key,list)=>!q.has(key)?'absent':list.includes(q.get(key))?q.get(key):'other'
 console.log('options',known.filter(k=>q.has(k)).join(','),'unknown',keys.filter(k=>!known.includes(k)).length,'duplicates',keys.length-new Set(keys).size)
 const rawMode=raw.split('?').slice(1).join('?').split('#')[0].split('&').find(k=>k.startsWith('sslmode='))
 const v=rawMode===undefined?(q.get('sslmode')||''):new URLSearchParams(rawMode).get('sslmode')
 const lower=v.trim().toLowerCase()
 const mode=!q.has('sslmode')?'absent':['disable','allow','prefer','require','verify-ca','verify-full','no-verify'].includes(lower)?lower:'other'
 console.log('trim',v!==v.trim(),'case',v.trim()!==lower,'CR',v.includes('\r'),'LF',v.includes('\n'))
 const accept=value('sslaccept',['strict','accept_invalid_certs'])
 console.log('sslmode',mode,'sslaccept',accept,'custom CA env', ['PGSSLROOTCERT','NODE_EXTRA_CA_CERTS','SSL_CERT_FILE','AIVEN_CA_CERT','AIVEN_CA_CERT_PATH'].filter(k=>env[k]).join(',')||'none')
 if(!['postgres:','postgresql:'].includes(u.protocol)||!u.hostname.endsWith('.aivencloud.com')||keys.length!==new Set(keys).size||u.hash||mode==='disable'||accept==='other')throw Error()
 const roots=[q.get('sslcert'),q.get('sslrootcert'),env.PGSSLROOTCERT,env.AIVEN_CA_CERT_PATH].filter(Boolean)
 if(new Set(roots).size>1||['sslidentity','sslpassword','sslkey'].some(k=>q.has(k)))throw Error()
 if(keys.some(k=>!known.includes(k)&&/^(ssl|host|port|user|password|tls)/i.test(k)))throw Error()
 const root=roots[0]
 if(root&&(!root.startsWith('/')||!fs.statSync(root).isFile()||fs.statSync(root).size>1000000))throw Error()
 console.log('CA',root?'local-file':'default trust','policy',mode==='require'&&accept==='strict'?'explicit strict':'probe enforces strict')
 return {u,root}
}
function validate({u,root}){
 const ca=root?fs.readFileSync(root):undefined
 return new Promise((resolve,reject)=>{
   let s=net.connect(Number(u.port||5432),u.hostname)
   const timer=setTimeout(()=>done(Error()),6000)
   function done(e){clearTimeout(timer);s.destroy();e?reject(e):resolve()}
   s.once('close',()=>done(Error()))
   s.once('error',done)
   s.once('connect',()=>s.write(Buffer.from('0000000804d2162f','hex')))
   s.once('data',b=>{
     if(b.toString()!=='S')return done(Error())
     try{
      s=tls.connect({socket:s,servername:u.hostname,rejectUnauthorized:true,ca})
      s.once('error',done)
      s.once('secureConnect',()=>done(s.authorized?null:Error()))
     }catch(e){done(e)}
   })
 })
}
async function main(){
 let phase='options',db
 try{
  const raw=env.USE_AIVEN_DATABASE==='true'?env.AIVEN_DATABASE_URL:env.DATABASE_URL
  const cfg=plan(raw)
  if(process.argv[2]==='options')return
  phase='certificate'
  await validate(cfg)
  console.log('TLS chain and hostname verified')
  if(process.argv[2]==='tls')return
  phase='strict-parameters'
  const q=cfg.u.searchParams
  if([...q.keys()].some(k=>!['sslmode','sslaccept','sslcert','schema','connection_limit','pool_timeout','connect_timeout','socket_timeout'].includes(k)))throw Error()
  q.set('sslmode','require')
  q.set('sslaccept','strict')
  phase='client'
  const {PrismaClient}=require('@prisma/client')
  db=new PrismaClient({datasourceUrl:cfg.u.toString(),log:[]})
  phase='read-only'
  const rows=await db.$transaction(async tx=>{
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY')
    await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '4s'")
    return tx.$queryRawUnsafe(`SELECT current_setting('transaction_read_only')='on' AS ro,
       (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,
       current_setting('server_version_num')::int/10000 AS major,
       ceil(pg_database_size(current_database())/1048576.0)::int AS mib,
       (SELECT count(*)::int FROM "SyncLock" WHERE "expiresAt">=now() AT TIME ZONE 'UTC') AS leases,
       (SELECT count(*)::int FROM "SyncRun" WHERE status='running' OR "finishedAt" IS NULL) AS unfinished,
       (SELECT count(*)::int FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND backend_type='client backend' AND state IS DISTINCT FROM 'idle') AS busy`)
  },{timeout:7000})
  const r=rows[0]
  if(!r.ro||!r.tls)throw Error()
  console.log('readonly TLS',JSON.stringify(r))
 }catch(e){
  const codes=['UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY','SELF_SIGNED_CERT_IN_CHAIN','CERT_HAS_EXPIRED','ERR_TLS_CERT_ALTNAME_INVALID','P1011','P1001','P2010','MODULE_NOT_FOUND']
  console.log('STOP',phase,codes.includes(e.code)?e.code:'unconfirmed')
  process.exitCode=1
 }finally{if(db)await db.$disconnect()}
}
main().catch(()=>{console.log('STOP');process.exitCode=1})
JS
 ;;
 watch)
 python3 - <<'PY'
import subprocess as sp,time,pathlib,json
def inspect(name):
 return json.loads(sp.check_output(['docker','inspect','app-'+name+'-1']))[0]
def sample():
 w,s=map(inspect,['worker','scheduler'])
 assert all(x['State']['Running'] for x in (w,s))
 pid=w['State']['Pid']
 p=pathlib.Path('/proc')/str(pid)
 net=[]
 for f in ['tcp','tcp6']:
  for row in (p/'net'/f).read_text().splitlines()[1:]:
   x=row.split()
   if x[3] not in ('0A','06','07'): net.append(int(x[1].split(':')[1],16))
 tasks=sp.check_output(['docker','top',s['Id'],'-eo','comm'],text=True).splitlines()[1:]
 stat=(p/'stat').read_text().rsplit(')',1)[1].split()
 io=dict(row.split(': ') for row in (p/'io').read_text().splitlines())
 print(time.strftime('%H:%M:%SZ',time.gmtime()),'direct-next',w['Config']['Cmd']==['node','server.js'] and not any(y.startswith('NEXT_MANUAL_SIG_HANDLE=') for y in w['Config']['Env']),'scheduler_children',len(tasks)-1,'inbound',net.count(3000),'other_tcp',len(net)-net.count(3000),'cpu_ticks',sum(map(int,stat[11:13])),'io_chars',int(io['rchar'])+int(io['wchar']),'rss_pages',int(stat[21]),flush=True)
 return [(x['Id'],x['State']['StartedAt']) for x in (w,s)]
baseline=sample()
for i in range(5):
 time.sleep(30)
 if sample()!=baseline:raise SystemExit('STOP identity changed')
print('Samples only. No restart authorization.')
PY
 ;;
 *) exit 2;;
esac
