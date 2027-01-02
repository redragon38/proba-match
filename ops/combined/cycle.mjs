import { PrismaClient } from '@prisma/client';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { fixture } from './source.mjs';
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/proba_match_ci_matrix');
const baseline = process.argv[2] === 'old';
const db = new PrismaClient();
const worker = 'http://127.0.0.1:4176/api/cron/';
const web = 'http://127.0.0.1:3000';
async function job(path) {
  const start = Date.now();
  const res = await fetch(worker + path, {
    headers: { Authorization: 'Bearer ' + process.env.CRON_SECRET },
    signal: AbortSignal.timeout(120000),
  });
  const v = await res.json();
  console.log(
    'JOB',
    start,
    path.split('?')[0],
    res.status,
    v.status,
    v.matches,
    v.rows,
    v.requests,
    Date.now() - start,
  );
  assert.equal(res.status, 200);
  assert.equal(v.status, 'success');
  if (path === 'predictions') {
    assert.equal(v.rows, 7650);
    assert.equal(v.predictions, 'published');
  } else {
    const rows = await db.resultObservation.count();
    console.log('OBS', rows);
    assert.equal(rows, baseline ? 15300 : 7650);
    assert.equal(v.matches, baseline ? 7651 : 1);
  }
}
async function page(path) {
  const start = Date.now();
  const r = await fetch(web + path, { signal: AbortSignal.timeout(15000) });
  assert.equal(r.status, 200);
  const html = await r.text();
  if (path === '/sitemap.xml')
    assert.equal((html.match(/<loc>[^<]*\/guides-football\//g) || []).length, 181);
  else {
    assert.match(html, /<h1[ >]/);
    assert.match(html, /rel="canonical"/);
  }
  console.log('PAGE', path, Date.now() - start, Buffer.byteLength(html));
}
try {
  assert.equal((await fetch(worker + 'predictions')).status, 401);
  const ingest = 'api-football?date=' + fixture.fixture.date.slice(0, 10);
  let history,
    previous = '';
  for (let i = 0; i < (baseline ? 1 : 34); i++) {
    const combined = i >= 3;
    console.log('CYCLE', i, Date.now());
    const work = async () => {
      if (i !== 1) await job(ingest);
      if (i === 1 || i === 2 || (i % 3 === 0 && combined)) await job('predictions');
    };
    if (combined)
      await Promise.all([
        work(),
        page('/match/123'),
        page(i % 2 ? '/matchs' : '/competition/test-league-61'),
      ]);
    else await work();
    const [state] =
      await db.$queryRaw`SELECT payload->>'updatedAt' AS stamp, octet_length(payload::text) AS bytes FROM "CacheEntry" WHERE key='football:dataset'`;
    if (i !== 1) assert.notEqual(state.stamp, previous);
    previous = state.stamp;
    const records = await db.prediction.findMany({
      orderBy: { id: 'asc' },
      select: { id: true, inputHash: true, createdAt: true, match: { select: { kickoff: true } } },
    });
    if (i >= 1) {
      assert.equal(records.length, 8);
      assert.ok(records.every((p) => p.createdAt < p.match.kickoff));
      if (history) assert.deepEqual(records, history);
      history = records;
    }
    console.log('STATE', i, state.bytes, records.length);
    if (combined) {
      await delay(11000);
      const a = await (await fetch(web + '/api/live?ids=123')).json();
      assert.equal(a.updatedAt, state.stamp);
      assert.equal(a.matches[0].homeScore, 1);
      assert.ok(a.matches[0].liveObservedAt);
      await Promise.all([page('/'), page(i % 2 ? '/bilan-predictions' : '/sitemap.xml')]);
    }
  }
  if (!baseline) assert.equal((await fetch(web + '/match/missing-fixture-xyz')).status, 404);
  console.log('DONE', Date.now());
} finally {
  await db.$disconnect();
}
