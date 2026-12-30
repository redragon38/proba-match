import { describe, it, expect, vi } from 'vitest';
import { readdirSync } from 'node:fs';
import { Drain, joined } from '@/services/football/drain';
import { runWorkerLoop } from '@/services/football/worker-loop';

vi.mock('server-only', () => ({}));

function pending() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve };
}

describe('worker lifecycle', () => {
  it('covers every deployed cron path and rejects extra admission while held', async () => {
    const { routes } = await import('../scripts/worker-routes');
    const expected = readdirSync('src/app/api/cron').map((p) =>
      (p === 'recover' ? 'POST' : 'GET') + ' /api/cron/' + p);
    expect([...routes.keys()].sort()).toEqual([...expected, 'GET /api/health'].sort());
    const gate = new Drain();
    gate.hold();
    await expect(gate.admit(async () => 1)).rejects.toThrow('WORKER_DRAINING');
    gate.resume();
    expect(await gate.admit(async () => 2)).toBe(2);
  });

  it('waits for a failed operation, its sibling, and the final commit', async () => {
    const gate = new Drain(), write = pending(), tx = pending();
    const close = vi.fn(async () => {});
    const a = gate.admit(() => joined([write.promise, Promise.reject(new Error('failed'))]));
    const b = gate.admit(() => tx.promise);
    const rejected = expect(a).rejects.toThrow('failed');
    const stop = gate.finish(close);
    expect(gate.finish(close)).toBe(stop);
    gate.resume();
    await expect(gate.admit(async () => 0)).rejects.toThrow('WORKER_DRAINING');
    expect(gate.state.active).toBe(2);
    tx.resolve(); await b;
    expect(close).not.toHaveBeenCalled();
    write.resolve(); await rejected; await stop;
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('keeps the gate closed when the state or disconnect is unknown', async () => {
    for (const unknown of [true, false]) {
      const gate = new Drain();
      if (unknown) gate.unknown();
      await expect(gate.finish(async () => { throw new Error('disconnect'); })).rejects.toThrow();
      gate.resume();
      expect(gate.state.mode).toBe('unknown');
      await expect(gate.admit(async () => 1)).rejects.toThrow();
    }
  });

  it('awaits CLI heartbeat after stop without starting secondary work', async () => {
    vi.useFakeTimers();
    try {
      const signal = pending(), beat = pending();
      let stop = false, done = false;
      const secondary = vi.fn(async () => ({ status: 'ok' }));
      const task = runWorkerLoop({
        now: Date.now, stopped: () => stop, wait: async () => {}, nextOpen: async () => 0,
        open: async () => { await signal.promise; return { status: 'success' }; },
        secondaryEnabled: () => true, secondary, heartbeat: () => beat.promise, log: vi.fn(),
      }).then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(61000);
      stop = true; signal.resolve();
      await vi.advanceTimersByTimeAsync(60000);
      expect(done).toBe(false);
      expect(secondary).not.toHaveBeenCalled();
      beat.resolve(); await task;
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
});
