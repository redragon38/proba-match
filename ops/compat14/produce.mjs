import assert from 'node:assert/strict';
import { db } from './src/database/client.ts';
import { mapFixture } from './src/services/football/providers/apiFootball.ts';
import { persistDataset } from './src/services/football/persistence.ts';
import { bindIdentity } from './src/services/football/identities.ts';
import { syncSecondary } from './src/services/football/secondary.ts';
import { readLocalDataset } from './src/services/football/local-store.ts';
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.pathname, '/proba_match_ci_matrix');
const modern = process.argv[2] === 'new';
const now = new Date();
const f = {
  fixture: {
    id: 123,
    date: new Date(+now - 1800000).toISOString(),
    status: { short: 'NS' },
    venue: { name: 'Test Arena' },
    referee: 'Test Referee',
  },
  league: { id: 61, name: 'Test League', country: 'Test', season: 2026, round: '1' },
  teams: { home: { id: 1, name: 'Test Home' }, away: { id: 2, name: 'Test Away' } },
  goals: { home: null, away: null },
};
try {
  const d = mapFixture(f, now);
  const data = {
    ...d,
    players: [],
    injuries: [],
    standings: {},
    updatedAt: now.toISOString(),
    source: 'api-football',
  };
  data.matches[0].kickoffKnown = true;
  await persistDataset(data, new Set(['123']));
  for (const [kind, id] of [
    ['competition', '61'],
    ['team', '1'],
    ['team', '2'],
    ['match', '123'],
  ])
    await bindIdentity('api-football', kind, id, id);
  process.env.FOOTBALL_API_KEY = 'fixture-only';
  process.env.FOOTBALL_DAILY_BUDGET = '50';
  f.fixture.status = { short: '1H', elapsed: 30 };
  f.fixture.venue = null;
  f.fixture.referee = null;
  f.goals = { home: 1, away: 0 };
  globalThis.fetch = async (input) =>
    Response.json({
      errors: [],
      response: new URL(String(input)).pathname === '/fixtures' ? [f] : [],
    });
  const result = await syncSecondary();
  assert.equal(result.status, 'success');
  const match = (await readLocalDataset()).matches[0];
  assert.equal(match.status, 'live');
  assert.equal(match.homeScore, 1);
  assert.equal(Boolean(match.liveObservedAt), modern);
  if (modern) {
    assert.equal(match.venue, 'Test Arena');
    assert.equal(match.referee, 'Test Referee');
  }
  console.log('PRODUCER_PASS', process.argv[2], process.resourceUsage().maxRSS);
} finally {
  await db.$disconnect();
}
