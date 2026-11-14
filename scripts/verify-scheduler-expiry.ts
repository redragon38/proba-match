/** Snapshot expiry integration: disposable LOCAL PostgreSQL only, no provider requests. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
const originalUrl = process.env.DATABASE_URL;
const base = new URL(originalUrl ?? 'https://invalid');
if (
  !['postgres:', 'postgresql:'].includes(base.protocol) ||
  !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) ||
  !/^\/proba_match_ci_[a-z0-9_]+$/.test(base.pathname)
)
  throw new Error('LOCAL_TEST_DATABASE_REQUIRED');
const name = `proba_match_ci_scheduler_${Date.now()}_${process.pid}`;
const target = new URL(base);
target.pathname = '/' + name;
const admin = new PrismaClient({ datasourceUrl: originalUrl });
let client: PrismaClient | undefined;
let created = false;
try {
  await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
  created = true;
  process.env.DATABASE_URL = target.href;
  process.env.USE_AIVEN_DATABASE = 'false';
  const migration = spawnSync(
    process.execPath,
    ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
    { env: process.env, encoding: 'utf8' },
  );
  assert.equal(migration.status, 0, 'Disposable local migrations');
  const { db } = await import('../src/database/client');
  client = db;
  const { createDemoDataset } = await import('../src/services/football/providers/mock');
  const { persistDataset, persistPlayerProfiles, persistMatchDetails } =
    await import('../src/services/football/persistence');
  const { withSnapshotExpiry } = await import('../src/services/football/freshness');
  const data = createDemoDataset();
  data.source = 'openfootball';
  const assertExpiry = async (writer: string, expected: number) => {
    const snapshot = await db.cacheEntry.findUniqueOrThrow({ where: { key: 'football:dataset' } });
    const remaining = snapshot.expiresAt.getTime() - Date.now();
    console.log(
      JSON.stringify({
        writer,
        mode: process.env.FOOTBALL_SCHEDULER_MODE,
        remainingMs: remaining,
        expectedMs: expected,
      }),
    );
    assert.ok(
      remaining > expected - 60000 && remaining <= expected + 5000,
      `${writer}: expiry must match the actual scheduler cadence`,
    );
    assert.equal(
      withSnapshotExpiry(data, snapshot.expiresAt.getTime(), snapshot.expiresAt.getTime()),
      data,
    );
    assert.equal(
      withSnapshotExpiry(data, snapshot.expiresAt.getTime(), snapshot.expiresAt.getTime() + 1)
        .degraded,
      true,
      'A truly expired snapshot remains degraded',
    );
  };
  for (const mode of ['http-cron', 'worker-loop']) {
    process.env.FOOTBALL_SCHEDULER_MODE = mode;
    const expected = (mode === 'http-cron' ? 26 : 7) * 3600000;
    await persistDataset(data, new Set(data.matches.map((match) => match.id)));
    await assertExpiry('dataset', expected);
    await persistPlayerProfiles(data, new Set([data.players[0].id]));
    await assertExpiry('profiles', expected);
    await persistMatchDetails(data, new Set([data.matches[0].id]), new Set());
    await assertExpiry('details', expected);
  }
  process.env.FOOTBALL_SCHEDULER_MODE = 'http-cron';
  for (const source of ['api-football', 'demo'] as const) {
    data.source = source;
    await persistDataset(data, new Set());
    await assertExpiry(source, 120000);
    await persistPlayerProfiles(data, new Set([data.players[0].id]));
    await assertExpiry(source + ' profiles', 7 * 3600000);
    await persistMatchDetails(data, new Set([data.matches[0].id]), new Set());
    await assertExpiry(source + ' details', 7 * 3600000);
  }
  const beforeInvalid = await db.cacheEntry.findUniqueOrThrow({
    where: { key: 'football:dataset' },
  });
  process.env.FOOTBALL_SCHEDULER_MODE = 'invalid';
  const attempted = structuredClone(data);
  attempted.warning = 'MUST_NOT_BE_PUBLISHED';
  await assert.rejects(persistDataset(attempted, new Set()), /INVALID_FOOTBALL_SCHEDULER_MODE/);
  assert.deepEqual(
    await db.cacheEntry.findUniqueOrThrow({ where: { key: 'football:dataset' } }),
    beforeInvalid,
    'Invalid configuration must not publish a generation',
  );
  console.log(
    'PASS: all publication paths match scheduler cadence; API/demo expiry and stale-data warnings preserved.',
  );
} finally {
  await client?.$disconnect();
  if (created) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.$disconnect();
  process.env.DATABASE_URL = originalUrl;
}
