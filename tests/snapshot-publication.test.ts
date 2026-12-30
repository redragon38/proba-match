import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Dataset } from '@/types/football';
import { footballLease } from '@/services/football/lease-context';
import {
  persistDataset,
  persistMatchDetails,
  persistPlayerProfiles,
} from '@/services/football/persistence';

const f = vi.hoisted(() => ({
  transaction: vi.fn(),
  fence: vi.fn(),
  upsert: vi.fn(),
}));
vi.mock('@/database/client', () => ({ db: { $transaction: f.transaction } }));

const tx = { $queryRaw: f.fence, cacheEntry: { upsert: f.upsert } };
const now = Date.parse('2026-12-30T06:00:00Z');
function sample(): Dataset {
  return {
    source: 'openfootball',
    updatedAt: new Date(now).toISOString(),
    warning: 'Équipe ⚽',
    revision: undefined,
    matches: [],
    players: [],
    teams: [],
    injuries: [],
    competitions: [],
    standings: {},
  };
}
const cases = [
  ['calendar', (d: Dataset) => persistDataset(d, new Set())],
  ['players', (d: Dataset) => persistPlayerProfiles(d, new Set())],
  ['details', (d: Dataset) => persistMatchDetails(d, new Set(), new Set())],
] as const;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.resetAllMocks();
  f.transaction.mockImplementation((run) => run(tx));
  f.fence.mockResolvedValue([{ token: 'a', active: true }]);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

for (const [name, save] of cases) {
  const publish = (d: Dataset) => footballLease.run({ token: 'a', lost: false }, () => save(d));
  it(name + ' shares one detached JSON payload after fencing and preserves expiry', async () => {
    const d = sample();
    const stringify = vi.spyOn(JSON, 'stringify');
    await publish(d);
    const conversions = stringify.mock.calls.filter(([value]) => value?.warning === d.warning);
    stringify.mockRestore();
    expect(conversions).toHaveLength(1);
    expect(f.transaction).toHaveBeenCalledTimes(1);
    expect(f.transaction.mock.calls[0][1]).toEqual({
      maxWait: 10000,
      timeout: (name === 'calendar' ? 30 : 5) * 60000,
    });
    expect(f.fence).toHaveBeenCalledTimes(1);
    expect(f.upsert).toHaveBeenCalledTimes(1);
    expect(f.fence.mock.invocationCallOrder[0]).toBeLessThan(f.upsert.mock.invocationCallOrder[0]);
    const { where, create, update } = f.upsert.mock.calls[0][0];
    expect(where).toEqual({ key: 'football:dataset' });
    expect(create.payload).toBe(update.payload);
    expect(create.payload).toStrictEqual(JSON.parse(JSON.stringify(d)));
    expect(create.payload.matches).not.toBe(d.matches);
    expect(create.expiresAt.getTime()).toBe(now + 7 * 3600000);
    if (name === 'calendar') expect(update.expiresAt).toEqual(create.expiresAt);
    else expect(update).not.toHaveProperty('expiresAt');
    expect(update.staleUntil.getTime()).toBe(now + 7 * 86400000);
    expect(create.staleUntil).toEqual(update.staleUntil);
  });
  it(name + ' rejects a stale lease before publication', async () => {
    f.fence.mockResolvedValue([{ token: 'b', active: true }]);
    const d = sample();
    await expect(publish(d)).rejects.toThrow('SYNC_LEASE_LOST');
    expect(f.upsert).not.toHaveBeenCalled();
    expect(d).toStrictEqual(sample());
  });
  it(name + ' never publishes to the caller before commit', async () => {
    const d = sample();
    f.transaction.mockImplementationOnce(async (run) => {
      await run(tx);
      expect(d).toStrictEqual(sample());
      throw new Error('rollback');
    });
    await expect(publish(d)).rejects.toThrow('rollback');
    expect(d).toStrictEqual(sample());
  });
  it(name + ' isolates simultaneous calls', async () => {
    const a = sample();
    const b = { ...sample(), warning: 'B' };
    await Promise.all([publish(a), publish(b)]);
    const values = f.upsert.mock.calls.map(([row]) => row.create.payload);
    expect(values.map((v) => v.warning).sort()).toEqual(['B', a.warning]);
    expect(values[0].matches).not.toBe(values[1].matches);
  });
}
