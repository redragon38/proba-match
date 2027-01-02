import { PrismaClient } from '@prisma/client';
import { footballLease, fencePublication } from '../../src/services/football/lease-context.ts';
import { details } from './meter.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PerformanceObserver } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
assert.equal(
  process.env.DATABASE_URL,
  'postgresql://postgres:fixture@127.0.0.1:5432/proba_match_ci_matrix',
);
const db = new PrismaClient(),
  reader = new PrismaClient();
const mode = process.argv[2],
  key = 'test:' + mode,
  where = { key };
let gc = 0,
  ms = 0;
new PerformanceObserver((list) => {
  for (const e of list.getEntries()) {
    gc++;
    ms += e.duration;
  }
}).observe({ entryTypes: ['gc'] });
const lock = { key: 'football', token: 'fixture', expiresAt: new Date(Date.now() + 300000) };
const get = () => reader.cacheEntry.findUniqueOrThrow({ where });
const tx = (work, token = 'fixture') =>
  footballLease.run({ token, lost: false }, () =>
    db.$transaction(
      async (t) => {
        await fencePublication(t);
        return work(t);
      },
      { timeout: 30000 },
    ),
  );
async function write(t, payload) {
  const expiresAt = new Date(Date.now() + 120000),
    staleUntil = new Date(Date.now() + 25200000);
  const fields = { payload, expiresAt, staleUntil };
  if (mode === 'prisma')
    await t.cacheEntry.upsert({ where, create: { key, ...fields }, update: fields });
  else {
    assert.equal(mode, 'sql');
    const stamp = new Date();
    assert.equal(
      await t.$executeRaw`INSERT INTO "CacheEntry" ("key","payload","expiresAt","staleUntil","updatedAt") VALUES (${key},${JSON.stringify(payload)}::jsonb,${expiresAt},${staleUntil},${stamp}) ON CONFLICT ("key") DO UPDATE SET "payload"=EXCLUDED."payload","expiresAt"=EXCLUDED."expiresAt","staleUntil"=EXCLUDED."staleUntil","updatedAt"=EXCLUDED."updatedAt"`,
      1,
    );
  }
  return fields;
}
try {
  const original = await reader.prediction.findMany({ orderBy: { id: 'asc' } });
  assert.equal(original.length, 8);
  await db.syncLock.upsert({ where: { key: 'football' }, create: lock, update: lock });
  const probe = { nested: [null, false, 0, "' ; -- é", {}] };
  const fields = await tx((t) => write(t, probe));
  const created = await get();
  assert.deepEqual(created, { ...fields, key, updatedAt: created.updatedAt });
  await assert.rejects(
    tx((t) => write(t, {}), 'lost'),
    /SYNC_LEASE_LOST/,
  );
  await assert.rejects(
    tx(async (t) => {
      await write(t, { rollback: true });
      assert.deepEqual(await get(), created);
      await assert.rejects(
        reader.$transaction(async (u) => {
          await u.$executeRaw`SET LOCAL lock_timeout='150ms'`;
          await u.$queryRaw`SELECT "key" FROM "SyncLock" WHERE "key"='football' FOR UPDATE`;
        }),
        (e) => e.meta?.code === '55P03',
      );
      throw Error('rollback-marker');
    }),
    /rollback-marker/,
  );
  assert.deepEqual(await get(), created);
  let errorCode;
  try {
    await tx((t) => write(t, { bad: '\u0000' }));
  } catch (e) {
    assert.match(e.name, /^PrismaClient(Unknown|Known)RequestError$/);
    errorCode = e.code ?? e.name;
    console.log('REJECTED', mode, errorCode, e.meta?.code ?? 'unclassified');
  }
  assert.ok(errorCode);
  assert.deepEqual(await get(), created);
  const { payload } = await reader.cacheEntry.findUniqueOrThrow({
    where: { key: 'football:dataset' },
  });
  const times = [],
    reads = [];
  let stamp = created.updatedAt;
  for (let i = 0; i < 20; i++) {
    const start = Date.now();
    const expected = await tx((t) => write(t, { ...payload, revision: i }));
    times.push(Date.now() - start);
    const time = Date.now(),
      row = await get();
    reads.push(Date.now() - time);
    assert.ok(row.updatedAt > stamp);
    stamp = row.updatedAt;
    assert.deepEqual(row, { ...expected, key, updatedAt: stamp });
  }
  assert.deepEqual(await reader.prediction.findMany({ orderBy: { id: 'asc' } }), original);
  await delay(10000);
  console.log(
    'SUMMARY ' +
      JSON.stringify({
        mode,
        errorCode,
        times,
        reads,
        gc,
        ms,
        peak: +readFileSync('/sys/fs/cgroup/memory.peak', 'utf8'),
        idle: details(),
      }),
  );
} finally {
  await Promise.all([db.$disconnect(), reader.$disconnect()]);
}
