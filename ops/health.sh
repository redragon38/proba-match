#!/bin/sh
set -eu
docker stats --no-stream --format '{{.Name}} {{.MemUsage}}' app-app-1 app-worker-1
docker exec -i app-worker-1 node --input-type=module <<'NODE'
const key = process.env.CRON_SECRET;
if (!key) { console.error('CRON_SECRET missing'); process.exit(1); }
try {
  const r = await fetch('http://127.0.0.1:3000/api/health', {
    redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: {Authorization: 'Bearer ' + key}
  });
  if (![200,503].includes(r.status)) { console.error('health HTTP',r.status); process.exit(1); }
  const h = await r.json();
  const num = x => Number.isFinite(x) ? x : null;
  const date = x => typeof x === 'string' && Number.isFinite(Date.parse(x)) ? new Date(x).toISOString() : null;
  const code = x => typeof x === 'string' && /^[a-zA-Z0-9_:/.-]{1,100}$/.test(x) && !x.includes(key) ? x : null;
  const codes = a => (a || []).map(code).filter(Boolean);
  const providerStatus = {};
  for (const [name,v] of Object.entries(h.providerStatus || {})) {
    if (!code(name)) continue;
    providerStatus[name] = {last:date(v.lastSync), ok:date(v.lastSuccessfulSync),
      error:code(v.lastError?.code), failures:num(v.consecutiveFailures), requests:num(v.requests)};
  }
  const rows = h.dataFreshness || [];
  const ages = rows.map(v=>num(v.ageMs)).filter(n=>n!==null);
  const cache = c => ({entries:num(c?.entries),hits:num(c?.hits),loads:num(c?.loads),failures:num(c?.failures)});
  const result = {http:r.status,issues:codes(h.issues),warnings:codes(h.warnings),providerStatus,
    dataFreshness:{updated:date(h.datasetUpdatedAt),sources:rows.length,missing:rows.length-ages.length,
      oldestHours:ages.length ? Math.round(Math.max(...ages)/3600000) : null},
    secondary:{configured:h.secondary?.configured===true,remaining:num(h.secondary?.remaining)},
    cache:cache(h.cache),datasetCache:cache(h.datasetCache)};
  console.log(JSON.stringify(result,null,2).replaceAll(key,'[redacted]'));
} catch { console.error('health unavailable or invalid response'); process.exitCode=1; }
NODE
