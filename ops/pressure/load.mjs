import { PrismaClient } from '@prisma/client';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
assert.equal(
  process.env.DATABASE_URL,
  'postgresql://postgres:fixture@127.0.0.1:5432/proba_match_ci_matrix',
);
const db = new PrismaClient(),
  where = { key: 'football:dataset' };
const { payload: d } = await db.cacheEntry.findUniqueOrThrow({ where });
const live = d.matches[0];
assert.equal(live.id, '123');
const start = Date.now();
for (let i = 0; i < 7650; i++) {
  const id = String(10000 + i);
  const kickoff = new Date(start - (i + 1) * 3600000).toISOString();
  d.matches.push({
    ...live,
    id,
    kickoff,
    status: 'finished',
    homeScore: i % 4,
    awayScore: i % 3,
    resultPeriod: 'regulation',
    liveObservedAt: null,
    venue: 'Synthetic ground ' + id,
  });
}
const paths = [
  '/api/live?ids=123',
  '/match/123',
  '/competition/test-league-61',
  '/matchs',
  '/',
  '/sitemap.xml',
];
async function hit(path) {
  const t = performance.now();
  const res = await fetch('http://127.0.0.1:3000' + path, { signal: AbortSignal.timeout(20000) });
  assert.equal(res.status, 200, path);
  const body = await res.text();
  const ms = Math.round(performance.now() - t);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.ok(res.headers.has('content-security-policy'));
  assert.ok(!res.headers.has('x-powered-by'));
  if (path.startsWith('/api/')) {
    const a = JSON.parse(body);
    assert.equal(a.updatedAt, d.updatedAt);
    assert.equal(a.matches[0].homeScore, 1);
  } else if (path === '/sitemap.xml')
    assert.equal((body.match(/<loc>[^<]*\/guides-football\//g) || []).length, 181);
  else {
    assert.match(body, /<h1[ >]/);
    assert.match(body, /rel="canonical"/);
  }
  return [ms, Buffer.byteLength(body)];
}
try {
  console.log('bytes', Buffer.byteLength(JSON.stringify(d)));
  for (let i = 0; i < 16; i++) {
    const t = Date.now();
    const mode = i === 0 ? 'cold' : i <= 5 ? 'warm' : i <= 13 ? 'revision' : 'recovery';
    if (i === 0 || mode === 'revision') {
      d.updatedAt = live.liveObservedAt = new Date().toISOString();
      await db.cacheEntry.update({ where, data: { payload: d } });
    }
    const times = [];
    for (let j = 0; j < (i === 0 ? 1 : 2); j++)
      for (let k = 0; k < paths.length; k += 2)
        times.push(...(await Promise.all(paths.slice(k, k + 2).map(hit))));
    console.log('ROUND ' + JSON.stringify({ i, t, mode, times }));
    await delay(11000);
  }
  assert.equal((await fetch('http://127.0.0.1:3000/match/missing-fixture-xyz')).status, 404);
} finally {
  await db.$disconnect();
}
