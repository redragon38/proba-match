import { expect, it, vi } from 'vitest';

it('coalesces only the public snapshot across server modules and reloads a new revision', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  try {
    vi.resetModules();
    const first = await import('@/services/cache');
    vi.resetModules();
    const second = await import('@/services/cache');
    expect(first.cache).not.toBe(second.cache);
    expect(first.datasetCache).toBe(second.datasetCache);
    const load = vi.fn(async () => 'original');
    const read = (c: typeof first) => c.datasetCache.get('dataset:1', load, 600000, 0);
    expect(await Promise.all([read(first), read(second)])).toEqual(['original', 'original']);
    expect(load).toHaveBeenCalledTimes(1);
    expect(await second.datasetCache.get('dataset:2', async () => 'updated', 600000, 0)).toBe('updated');
  } finally {
    vi.unstubAllEnvs();
    Reflect.deleteProperty(globalThis, 'probaPublicSnapshotV1');
    vi.resetModules();
  }
});
