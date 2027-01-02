import { PrismaClient } from '@prisma/client';
import { details } from './meter.mjs';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { PerformanceObserver } from 'node:perf_hooks';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const [profile, mode] = process.argv.slice(2);
assert.equal(
  process.env.DATABASE_URL,
  'postgresql://postgres:fixture@127.0.0.1:5432/proba_match_ci_matrix',
);
const db = new PrismaClient();
const key = 'lab:' + profile;
let gc = 0,
  ms = 0;
new PerformanceObserver((l) => {
  for (const e of l.getEntries()) {
    gc++;
    ms += e.duration;
  }
}).observe({ entryTypes: ['gc'] });
const snapshot = () => ({
  ...details(),
  gc,
  ms: Math.round(ms),
  peak: +fs.readFileSync('/sys/fs/cgroup/memory.peak', 'utf8'),
});
const digest = (x) => createHash('sha256').update(x).digest('hex');
try {
  if (mode === 'init') {
    const { payload } = await db.cacheEntry.findUniqueOrThrow({
      where: { key: 'football:dataset' },
    });
    if (profile === 'concentrated')
      for (const m of payload.matches)
        if (m.status === 'finished') {
          Object.assign(m, { homeId: '1', awayId: '2', competitionId: '61' });
          for (const r of m.resultRevisions) Object.assign(r, { homeId: '1', awayId: '2' });
        }
    await db.cacheEntry.create({
      data: { key, payload, expiresAt: new Date(), staleUntil: new Date() },
    });
  } else {
    const read = async () => (await db.cacheEntry.findUniqueOrThrow({ where: { key } })).payload;
    const data = await read(),
      json = JSON.stringify(data);
    assert.equal(data.matches.length, 7659);
    const initial = snapshot(),
      times = [];
    let last;
    for (let i = 0; i < 10; i++) {
      const t = performance.now();
      if (mode === 'js') last = JSON.parse(JSON.stringify(data));
      else if (mode === 'read') last = await read();
      else if (mode === 'write')
        await db.cacheEntry.update({
          where: { key },
          data: { payload: data },
          select: { key: true },
        });
      else if (mode === 'text')
        assert.equal(
          await db.$executeRaw`UPDATE "CacheEntry" SET payload=${JSON.stringify(data)}::jsonb WHERE key=${key}`,
          1,
        );
      else throw Error('unknown mode');
      times.push(Math.round(performance.now() - t));
    }
    const end = snapshot();
    assert.equal(digest(JSON.stringify(last ?? (await read()))), digest(json));
    await sleep(10000);
    console.log(
      'PROBE ' +
        JSON.stringify({
          mode,
          profile,
          bytes: Buffer.byteLength(json),
          hash: digest(json),
          initial,
          end,
          idle: snapshot(),
          times,
        }),
    );
  }
} finally {
  await db.$disconnect();
}
