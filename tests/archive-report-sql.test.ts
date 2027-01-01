import { PGlite } from '@electric-sql/pglite';
import { vi, it } from 'vitest';
vi.mock('server-only', () => ({}));
const query = vi.hoisted(() => vi.fn());
vi.mock('@/database/client', () => ({ db: { $queryRaw: query } }));
import { archiveReport } from '@/services/archive-report';
import type { Dataset } from '@/types/football';
import assert from 'node:assert/strict';
it('checks real SQL, UTC instants, projected evidence and score changes', async () => {
  vi.stubEnv('DATABASE_URL', 'fixture-only');
  const pg = new PGlite();
  try {
    await pg.exec(`create table "Season"(id text,year int,"competitionId" text);
create table "Match"(id text,"homeId" text,"awayId" text,kickoff timestamp,status text,"homeScore" int,"awayScore" int,"seasonId" text,payload jsonb);
create table "PredictionResult"(id text,"predictionId" text);
create table "Prediction"(id text,"matchId" text,"versionId" text,"createdAt" timestamp, cutoff timestamp,kind text,payload jsonb);
insert into "Season" values ('s',2026,'c');
insert into "Match" values ('m','a','b','2026-12-01 17:00','finished',2,0,'s','{"resultPeriod":"regulation"}');
insert into "PredictionResult" values ('r','p')`);
    let bytes = 0;
    query.mockImplementation(async (parts: TemplateStringsArray) => {
      const { rows } = await pg.query(parts[0]);
      bytes = JSON.stringify(rows).length;
      return rows;
    });
    const cutoff = '2026-12-01T16:00:00Z',
      target = {
        id: 'm',
        competitionId: 'c',
        season: 2026,
        homeId: 'a',
        awayId: 'b',
        kickoff: '2026-12-01T17:00Z',
        status: 'scheduled',
        kickoffKnown: true,
      };
    const d = {
      updatedAt: '2026-12-01T20:00:00Z',
      matches: [
        {
          ...target,
          source: 'openfootball',
          status: 'finished',
          homeScore: 2,
          awayScore: 0,
          resultPeriod: 'regulation',
        },
      ],
    };
    for (const [id, mode] of [
      ['p', 'observed'],
      ['q', 'reconstructed'],
      ['u', 'observed'],
    ]) {
      const p = {
        id,
        matchId: 'm',
        version: 'v',
        cutoff,
        createdAt: cutoff,
        home: 0.5,
        draw: 0.3,
        away: 0.2,
        inputArchive: {
          target,
          availabilityMode: mode,
          modelVersion: 'v',
          cutoff,
          matches: ['x'.repeat(1000000)],
        },
      };
      await pg.query('insert into "Prediction" values ($1,$2,$3,$4,$5,$6,$7)', [
        id,
        'm',
        'v',
        cutoff,
        cutoff,
        'initial',
        JSON.stringify(p),
      ]);
    }
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-01'));
    const r = await archiveReport(d as unknown as Dataset);
    assert.equal(r.state, 'available');
    assert.equal(r.rows.length, 1);
    assert.equal(r.counts.unlinked, 1);
    assert.equal(r.counts.reconstructed, 1);
    assert.ok(bytes < 4096);
    await pg.exec('update "Match" set "homeScore"=1');
    const changed = await archiveReport(d as unknown as Dataset);
    assert.equal(changed.state, 'available');
    assert.equal(changed.rows.length, 0);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await pg.close();
  }
}, 30000);
