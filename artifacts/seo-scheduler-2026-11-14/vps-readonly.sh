# Depuis le dossier du dépôt sur le VPS. Lecture seule ; aucun secret n'est affiché.
docker compose -f compose.production.yml ps --services --status running
docker compose -f compose.production.yml exec -T app node - <<'JS'
(async () => {
  const r = await fetch('http://127.0.0.1:3000/api/health', {
    headers: { Authorization: 'Bearer ' + (process.env.CRON_SECRET || '') },
    signal: AbortSignal.timeout(20000),
  });
  const h = await r.json();
  const now = new Date();
  const season = now.getUTCFullYear() - (now.getUTCMonth() < 6 ? 1 : 0);
  const sources = (h.dataFreshness || []).filter(s => s.source.endsWith(':' + season));
  console.log(JSON.stringify({
    serverTime: now.toISOString(),
    config: {
      productionEnvironment: process.env.APP_ENV === 'production',
      canonicalConfigured: process.env.NEXT_PUBLIC_SITE_URL === 'https://proba-match.com',
      cronSecretLongEnough: (process.env.CRON_SECRET || '').length >= 32,
      databaseConfigured: Boolean(process.env.DATABASE_URL || (process.env.USE_AIVEN_DATABASE === 'true' && process.env.AIVEN_DATABASE_URL)),
    },
    http: r.status,
    issues: h.issues,
    warnings: h.warnings,
    scheduler: h.worker && { mode: h.worker.mode, state: h.worker.state, status: h.worker.status, checkedAt: h.worker.checkedAt },
    currentSeasonSources: sources.length,
    missingSourceDates: sources.filter(s => !s.updatedAt).length,
    maximumSourceAgeHours: sources.length ? Math.round(Math.max(...sources.map(s => s.ageMs || 0)) / 3600000) : null,
    datasetUpdatedAt: h.datasetUpdatedAt,
  }, null, 2));
})().catch(() => console.log(JSON.stringify({ error: 'LOCAL_HEALTH_UNREACHABLE' })));
JS
