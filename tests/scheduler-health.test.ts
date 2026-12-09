import { footballSnapshotLifetime } from '@/services/football/scheduler-policy';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
const mocks = vi.hoisted(() => ({ heartbeat: vi.fn(), run: vi.fn() }));
vi.mock('@/database/client', () => ({
  db: {
    cacheEntry: { findUnique: mocks.heartbeat },
    syncRun: { findFirst: mocks.run },
  },
}));
import {
  footballSchedulerPolicy,
  readSchedulerHealth,
  schedulerSourcesLate,
} from '@/services/football/scheduler-health';
const now = Date.parse('2026-12-31T05:15:00.000Z');
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('FOOTBALL_SCHEDULER_MODE', 'http-cron');
});
afterEach(() => vi.unstubAllEnvs());
const run = (age: number, status = 'success') => ({
  status,
  startedAt: new Date(now - age),
  finishedAt: status === 'running' ? null : new Date(now - age),
});
it('keeps the default persistent worker policy and its observed heartbeat', async () => {
  vi.stubEnv('FOOTBALL_SCHEDULER_MODE', '');
  mocks.heartbeat.mockResolvedValue({
    payload: {
      checkedAt: new Date(now).toISOString(),
      nextOpen: new Date(now + 3600000).toISOString(),
      secondaryStatus: 'disabled',
    },
  });
  expect(footballSchedulerPolicy()).toMatchObject({
    mode: 'worker-loop',
    sourceMaxAgeMs: 7 * 3600000,
    signalMaxAgeMs: 120000,
    adminSourceMaxAgeMs: 6 * 3600000 + 300000,
    secondaryMaxAgeMs: 300000,
  });
  expect(await readSchedulerHealth(now)).toMatchObject({
    mode: 'worker-loop',
    state: 'active',
    status: 'RUNNING',
  });
  expect(mocks.run).not.toHaveBeenCalled();
});
it('enforces the exact liveness boundary and running job fallback', async () => {
  for (const status of ['success', 'running']) {
    mocks.run.mockResolvedValue(run(900000, status));
    expect(await readSchedulerHealth(now)).toMatchObject({ state: 'active', status: 'RUNNING' });
    mocks.run.mockResolvedValue(run(900001, status));
    expect(await readSchedulerHealth(now)).toMatchObject({ state: 'late', status: 'STOPPED' });
  }
  expect(mocks.heartbeat).not.toHaveBeenCalled();
});
it('never treats a missing, invalid or future observation as active', async () => {
  for (const observation of [
    null,
    run(-1),
    { status: 'success', startedAt: new Date(NaN), finishedAt: null },
  ]) {
    mocks.run.mockResolvedValue(observation);
    expect((await readSchedulerHealth(now)).status).toBe('STOPPED');
  }
});
it('reports partial, failed and unknown job outcomes as degraded', async () => {
  for (const status of ['partial', 'failed', 'unrecognised']) {
    mocks.run.mockResolvedValue(run(0, status));
    expect((await readSchedulerHealth(now)).status).toBe('DEGRADED');
  }
});
it('computes the next UTC slot at day and year boundaries', async () => {
  mocks.run.mockResolvedValue(null);
  expect((await readSchedulerHealth(now - 1)).nextOpen).toBe('2026-12-31T06:15:00.000Z');
  expect((await readSchedulerHealth(now)).nextOpen).toBe('2026-12-31T06:15:00.000Z');
  expect((await readSchedulerHealth(Date.parse('2026-12-31T18:15:00Z'))).nextOpen).toBe(
    '2027-01-01T00:15:00.000Z',
  );
  expect((await readSchedulerHealth(Date.parse('2028-02-28T12:00:00Z'))).nextOpen).toBe(
    '2028-02-28T12:15:00.000Z',
  );
});
it('keeps monitoring budgets aligned with the unchanged deployed cron schedules', () => {
  const cron = readFileSync('ops/vps-crontab', 'utf8').split('\n');
  const cronLine = (path: string) => cron.find((line) => line.trimEnd().endsWith(path));
  expect(cronLine('/api/cron/realtime')).toMatch(/^\*\/5 \* \* \* \* /);
  expect(cronLine('/api/cron/openfootball')).toMatch(
    /^15 \*\/6 \* \* \* /,
  );
  expect(cronLine('/api/cron/live')).toMatch(/^15 7 \* \* \* /);
  expect(footballSchedulerPolicy()).toMatchObject({
    sourceMaxAgeMs: 7 * 3600000,
    adminSourceMaxAgeMs: 7 * 3600000,
    secondaryMaxAgeMs: 26 * 3600000,
    signalMaxAgeMs: 900000,
  });
});

it('applies the actual mode to admin source age without accepting missing or future checks', () => {
  for (const mode of ['worker-loop', 'http-cron']) {
    vi.stubEnv('FOOTBALL_SCHEDULER_MODE', mode);
    const limit = footballSchedulerPolicy().adminSourceMaxAgeMs;
    expect(schedulerSourcesLate([{ lastSyncedAt: new Date(now - limit) }], 1, now)).toBe(false);
    expect(schedulerSourcesLate([{ lastSyncedAt: new Date(now - limit - 1) }], 1, now)).toBe(true);
    for (const check of [null, new Date(NaN), new Date(now + 1)])
      expect(schedulerSourcesLate([{ lastSyncedAt: check }], 1, now)).toBe(true);
    expect(schedulerSourcesLate([], 1, now)).toBe(true);
  }
});

it('aligns historical publications while retaining API/demo publication lifetimes', () => {
  for (const mode of ['http-cron', 'worker-loop']) {
    vi.stubEnv('FOOTBALL_SCHEDULER_MODE', mode);
    for (const kind of ['dataset', 'partial'] as const) {
      expect(footballSnapshotLifetime('openfootball', kind)).toBe(7 * 3600000);
      for (const source of ['api-football', 'demo'] as const)
        expect(footballSnapshotLifetime(source, kind)).toBe(
          kind === 'dataset' ? 120000 : 7 * 3600000,
        );
    }
  }
  vi.stubEnv('FOOTBALL_SCHEDULER_MODE', 'invalid');
  expect(() => footballSnapshotLifetime('openfootball', 'dataset')).toThrow(
    'INVALID_FOOTBALL_SCHEDULER_MODE',
  );
});
