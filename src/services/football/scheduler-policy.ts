import type { Dataset } from '@/types/football';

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

/** Preserve API/demo semantics while matching historical publications to their scheduler. */
export function footballSnapshotLifetime(
  source: Dataset['source'],
  publication: 'dataset' | 'partial',
) {
  const policy = footballSchedulerPolicy();
  if (source === 'api-football' || source === 'demo')
    return publication === 'dataset' ? 120000 : 7 * 3600000;
  return policy.sourceMaxAgeMs;
}
