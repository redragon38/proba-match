import { db } from '@/database/client';
import { workerHealth } from './worker-health';

/** Select the deployed scheduler explicitly; never infer liveness from configuration alone. */
export function footballSchedulerPolicy() {
  const mode = process.env.FOOTBALL_SCHEDULER_MODE || 'worker-loop';
  if (mode !== 'worker-loop' && mode !== 'http-cron')
    throw new Error('INVALID_FOOTBALL_SCHEDULER_MODE');
  return {
    mode,
    sourceMaxAgeMs: (mode === 'http-cron' ? 26 : 7) * 3600000,
    adminSourceMaxAgeMs: mode === 'http-cron' ? 26 * 3600000 : 6 * 3600000 + 5 * 60000,
    secondaryMaxAgeMs: mode === 'http-cron' ? 26 * 3600000 : 5 * 60000,
    signalMaxAgeMs: mode === 'http-cron' ? 15 * 60000 : 2 * 60000,
  } as const;
}

/** Source age is evaluated at the request, independently of the last successful job. */
export function schedulerSourcesLate(
  sources: { lastSyncedAt: Date | null }[],
  expected: number,
  now = Date.now(),
) {
  const maxAge = footballSchedulerPolicy().adminSourceMaxAgeMs;
  return (
    sources.length !== expected ||
    sources.some(
      (source) =>
        !source.lastSyncedAt ||
        !Number.isFinite(source.lastSyncedAt.getTime()) ||
        source.lastSyncedAt.getTime() > now ||
        now - source.lastSyncedAt.getTime() > maxAge,
    )
  );
}

function nextDailyOpenSlot(now: number) {
  const next = new Date(now);
  next.setUTCHours(5, 15, 0, 0);
  if (next.getTime() <= now) next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString();
}

export type SchedulerHealth = ReturnType<typeof workerHealth> & {
  mode: 'worker-loop' | 'http-cron';
};

/** Read observed executions only. No import, heartbeat or synthetic successful job is written. */
export async function readSchedulerHealth(now = Date.now()): Promise<SchedulerHealth> {
  const policy = footballSchedulerPolicy();
  if (policy.mode === 'worker-loop') {
    const heartbeat = await db.cacheEntry.findUnique({
      where: { key: 'football:worker' },
      select: { payload: true },
    });
    return { ...workerHealth(heartbeat?.payload, now), mode: policy.mode };
  }
  // The five-minute realtime cron creates a SyncRun even if there are no matches.
  // Query it separately so other imports cannot push its evidence out of a bounded history.
  const run = await db.syncRun.findFirst({
    where: { provider: 'fotmob-live' },
    orderBy: { startedAt: 'desc' },
    select: { status: true, startedAt: true, finishedAt: true },
  });
  const nextOpen = nextDailyOpenSlot(now);
  const checkedAt = run?.finishedAt ?? run?.startedAt;
  if (!checkedAt || !Number.isFinite(checkedAt.getTime()))
    return { mode: policy.mode, nextOpen, state: 'unknown', status: 'STOPPED' };
  const age = now - checkedAt.getTime();
  const active = age >= 0 && age <= policy.signalMaxAgeMs;
  return {
    mode: policy.mode,
    checkedAt: checkedAt.toISOString(),
    nextOpen,
    state: active ? 'active' : 'late',
    status: !active
      ? 'STOPPED'
      : ['success', 'running'].includes(run!.status)
        ? 'RUNNING'
        : 'DEGRADED',
  };
}
