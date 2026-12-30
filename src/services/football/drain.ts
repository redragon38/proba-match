// One process, one ingress. An admitted operation owns its entire async chain.
// A client disconnect never releases a slot. No timer can declare an operation done.
export class Drain {
  private mode: 'open' | 'held' | 'closing' | 'unknown' = 'open';
  private active = 0;
  private ending?: Promise<void>;
  private wake?: () => void;

  get state() {
    return { mode: this.mode, active: this.active };
  }

  async admit<T>(work: () => Promise<T>): Promise<T> {
    if (this.mode !== 'open') throw new Error('WORKER_DRAINING');
    this.active++;
    try {
      return await work();
    } finally {
      this.active--;
      if (!this.active) this.wake?.();
    }
  }

  hold() {
    if (this.mode === 'open') this.mode = 'held';
  }

  resume() {
    if (this.mode === 'held') this.mode = 'open';
  }

  unknown() {
    this.mode = 'unknown';
  }

  private check() {
    if (this.mode !== 'closing' || this.active) throw new Error('WORKER_UNKNOWN');
  }

  finish(disconnect: () => Promise<void>) {
    if (!this.ending) {
      if (this.mode !== 'unknown') this.mode = 'closing';
      this.ending = Promise.resolve().then(async () => {
        if (this.active) await new Promise<void>((resolve) => { this.wake = resolve; });
        this.check();
        await disconnect();
        this.check();
      }).catch((error) => {
        this.unknown();
        throw error;
      });
    }
    return this.ending;
  }
}

// Promise.all rejects before siblings have finished. Wrap lazy Prisma promises
// once, then await those very same promises even on partial failure.
export async function joined<T extends readonly unknown[] | []>(values: T) {
  const tasks = values.map((value) => Promise.resolve(value));
  try {
    return await Promise.all(tasks) as { -readonly [P in keyof T]: Awaited<T[P]> };
  } catch (error) {
    await Promise.allSettled(tasks);
    throw error;
  }
}
