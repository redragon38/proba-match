// Node 24, Linux. Synthetic JS serialization only, no Prisma, providers or database.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const mode = process.argv[2];
if (!mode) {
  const runs = { before: [], after: [] };
  for (let i = 0; i < 7; i++) {
    for (const key of i % 2 ? ['after', 'before'] : ['before', 'after']) {
      const raw = execFileSync(process.execPath, [
        '--expose-gc', '--max-old-space-size=384', fileURLToPath(import.meta.url), key,
      ]);
      runs[key].push(JSON.parse(raw.toString()));
    }
  }
  for (const [key, rows] of Object.entries(runs)) {
    const median = (field) => rows.map((r) => r[field]).sort((a, b) => a - b)[3];
    console.log(key, JSON.stringify({ n: rows.length, peakRSSKiB: median('peakRSSKiB'),
      retainedHeapKiB: median('retainedHeapKiB'), ms: median('ms') }));
  }
} else {
  assert(['before', 'after'].includes(mode));
  const original = { matches: Array.from({ length: 9000 }, (_, id) => ({
    id, status: 'finished', homeScore: 1, awayScore: 2, statistics: [],
    events: Array.from({ length: 16 }, (_, minute) => ({ minute, type: 'test', player: id + minute })),
  })) };
  const working = structuredClone(original);
  const json = (v) => JSON.parse(JSON.stringify(v));
  global.gc();
  const start = performance.now();
  const payload = json(working);
  const input = { create: { payload }, update: { payload: mode === 'before' ? json(working) : payload } };
  const ms = performance.now() - start;
  global.gc();
  const retainedHeapKiB = Math.round(process.memoryUsage().heapUsed / 1024);
  const peakRSSKiB = process.resourceUsage().maxRSS;
  assert.equal(input.create.payload === input.update.payload, mode === 'after');
  for (const branch of [input.create, input.update]) {
    assert.equal(JSON.stringify(branch.payload), JSON.stringify(original));
  }
  assert.equal(working.matches.length, original.matches.length);
  console.log(JSON.stringify({ peakRSSKiB, retainedHeapKiB, ms }));
}
