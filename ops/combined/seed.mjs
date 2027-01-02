import assert from 'node:assert/strict';
import { db } from '../../src/database/client.ts';
import { persistDataset } from '../../src/services/football/persistence.ts';
import { bindIdentity } from '../../src/services/football/identities.ts';
import { mapFixture } from '../../src/services/football/providers/apiFootball.ts';
import { fixture } from './source.mjs';
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/proba_match_ci_matrix');
assert.equal(process.env.USE_AIVEN_DATABASE, undefined);
try {
  assert.equal(await db.match.count(), 0);
  const now = new Date(),
    start = +now;
  const d = {
    ...mapFixture(fixture, now),
    players: [],
    injuries: [],
    standings: {},
    updatedAt: now.toISOString(),
    source: 'api-football',
  };
  const live = d.matches[0];
  for (let j = 0; j < 25; j++) {
    const competitionId = String(61 + j);
    if (j)
      d.competitions.push({
        ...d.competitions[0],
        id: competitionId,
        slug: 'test-league-' + competitionId,
        name: 'Test League ' + competitionId,
      });
    for (let k = 0; k < 18; k++) {
      const id = String(1 + 18 * j + k);
      if (+id > 2)
        d.teams.push({ ...d.teams[0], id, competitionId, slug: 'club-' + id, name: 'Club ' + id });
    }
  }
  for (let i = 0; i < 7650; i++) {
    const j = Math.floor(i / 306),
      h = Math.floor((i % 306) / 17),
      a = (h + 1 + (i % 17)) % 18;
    const competitionId = String(61 + j),
      homeId = String(1 + j * 18 + h),
      awayId = String(1 + j * 18 + a);

    const id = String(10000 + (33 - Math.floor((i % 306) / 9)) * 225 + j * 9 + (i % 9));
    const kickoff = new Date(start - (10 + Math.floor((i % 306) / 9) * 4) * 86400000).toISOString();
    d.matches.push({
      ...live,
      id,
      slug: 'past-' + id,
      homeId,
      awayId,
      competitionId,
      kickoff,
      status: 'finished',
      resultPeriod: 'regulation',
      homeScore: i % 4,
      awayScore: i % 3,
      liveObservedAt: undefined,
      minute: null,
    });
  }
  for (let i = 0; i < 8; i++) {
    const id = 'next-' + i;
    d.matches.push({
      ...live,
      id,
      slug: id,
      homeId: String(3 + 2 * i),
      awayId: String(4 + 2 * i),
      kickoff: new Date(start + 3 * 86400000).toISOString(),
      status: 'scheduled',
      minute: null,
      homeScore: null,
      awayScore: null,
      liveObservedAt: undefined,
    });
  }
  await persistDataset(d, new Set(d.matches.map((m) => m.id)), { profiles: false });
  for (const [kind, id] of [
    ['competition', '61'],
    ['team', '1'],
    ['team', '2'],
    ['match', '123'],
  ])
    await bindIdentity('api-football', kind, id, id);
  assert.equal(await db.match.count(), 7659);
  console.log('SEED', d.matches.length, Buffer.byteLength(JSON.stringify(d)));
} finally {
  await db.$disconnect();
}
