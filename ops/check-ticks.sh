#!/bin/sh
set -eu
docker exec app-scheduler-1 date -u
docker logs --since 30m app-scheduler-1 2>&1 | awk '/503/{a++}/401/{b++}/timed out/{c++}END{print "30min 503",a+0,"401",b+0,"timeouts",c+0}'
docker exec -i app-worker-1 node <<'NODE'
(async()=>{
const {PrismaClient}=require('@prisma/client')
const db=new PrismaClient({log:[]})
try {
const lock=await db.syncLock.findUnique({where:{key:'football'},select:{expiresAt:true}})
console.log('lease expiry UTC',lock?.expiresAt??null)
for(const provider of ['openfootball','espn','fotmob-live','fotmob-details']){
const r=await db.syncRun.findFirst({where:{provider},orderBy:{startedAt:'desc'},select:{startedAt:true,finishedAt:true,status:true,errorCode:true}})
console.log(provider,r?.startedAt,r?.finishedAt,/^[a-z]+$/.test(r?.status||'')?r.status:'-',/^[A-Z_0-9]{1,60}$/.test(r?.errorCode||'')?r.errorCode:'-')
}
}finally{await db.$disconnect()}
})().catch(()=>{console.error('Read-only diagnostic unavailable');process.exitCode=1})
NODE
