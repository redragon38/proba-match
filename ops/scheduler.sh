#!/bin/sh
set -eu
docker inspect -f '{{.Name}} started={{.State.StartedAt}} restarts={{.RestartCount}} oom={{.State.OOMKilled}}' app-scheduler-1 app-worker-1
docker exec -i app-scheduler-1 sh <<'SHELL'
date -u
printf 'pid1='
cat /proc/1/comm
test -n "${CRON_SECRET:-}" && echo scheduler_secret_present || echo scheduler_secret_missing
command -v wget || echo wget_missing
if test -r /etc/crontabs/root; then
  ls -ln /etc/crontabs/root
  sha256sum /etc/crontabs/root
  for job in realtime openfootball match-window live players predictions; do
    printf '%s entries=' "$job"
    grep -c "/api/cron/$job" /etc/crontabs/root || true
  done
fi
# No credentials on the command line. HTTP 401 is the expected network probe.
wget -S -T 8 -O /dev/null http://worker:3000/api/health 2>&1 |
  awk '/HTTP\/[0-9.]+ [0-9][0-9][0-9]/ {print "worker_probe", $2; ok=1} END {if(!ok) print "worker_probe failed"}'
SHELL
docker logs --since 24h --tail 5000 app-scheduler-1 2>&1 |
  awk '/USER root pid/ {n++} /401 Unauthorized/ {a++} /503 Service/ {b++} /bad address|Connection refused/ {c++} END {print "24h last 5000 lines: starts",n+0,"401",a+0,"503",b+0,"network",c+0}'
docker exec -i app-worker-1 node --input-type=module <<'NODE'
try {
  const key = process.env.CRON_SECRET;
  if (!key) throw Error();
  const response = await fetch('http://127.0.0.1:3000/api/health', {
    headers:{Authorization:'Bearer '+key}, redirect:'error',signal:AbortSignal.timeout(15000)
  });
  const health = await response.json();
  if (!Array.isArray(health.recentRuns)) throw Error();
  const groups = new Map();
  for (const row of health.recentRuns) {
    const provider = /^[a-z0-9-]{1,50}$/.test(row.provider) ? row.provider : 'other';
    const status = ['success','running','partial','failed','disabled'].includes(row.status) ? row.status : 'other';
    const code = /^[A-Z0-9_]{1,64}$/.test(row.errorCode || '') ? row.errorCode : '-';
    const group = [provider,status,code].join(' ');
    if (!groups.has(group)) groups.set(group,{count:0,latest:new Date(row.startedAt).toISOString()});
    groups.get(group).count++;
  }
  console.log(JSON.stringify({sample:health.recentRuns.length,runs:Object.fromEntries(groups)},null,2).replaceAll(key,'[redacted]'));
} catch { console.error('worker health unavailable'); process.exitCode=1; }
NODE
