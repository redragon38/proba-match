import { evidence } from '../src/lib/display-results';
/** Synthetic fixtures are permitted ONLY in an explicitly named disposable test database. */
import { db } from '../src/database/client';
import { createDemoDataset } from '../src/services/football/providers/mock';
import { persistDataset } from '../src/services/football/persistence';
import { persistPredictions } from '../src/services/predictions';
try {
  const name = new URL(process.env.DATABASE_URL ?? '').pathname;
  if (!/^\/proba_match_ci_[a-z0-9_]+$/.test(name) || process.env.VERCEL)
    throw new Error('TEST_DATABASE_REQUIRED');
  const data = createDemoDataset();
  // Fixture payloads emulate a provider response; this is not the public corpus.
  data.source = 'api-football';
  data.warning = 'Fixtures synthétiques de tests — base isolée';
  for (const m of data.matches) {
    m.source = 'api-football';
    m.kickoffKnown = true;
    // Synthetic fixture scores are explicitly regulation-time scores. Production
    // ingestion still requires actual provider confirmation of this period.
    if (m.status === 'finished') m.resultPeriod = 'regulation';
    if (m.status === 'finished' && Date.parse(m.kickoff) > Date.now())
      m.kickoff = new Date(Date.now() - 14400000).toISOString();
  }
  for (const p of data.players) p.source = 'api-football';
  // Local fixture assets eliminate reliance on third-party image availability in CI.
  for (const team of data.teams) team.logo = '/icon.png';
  // Only the guarded disposable seed above. Scores must come from the UI.
  const competitionId = 'ci-editorial-pl';
  data.competitions.push({
    id: competitionId,
    slug: competitionId,
    name: 'Premier League',
    country: 'England',
    flag: '',
    season: 2026,
  });
  for (const [id, date, home, away] of evidence) {
    for (const name of [home, away]) {
      const key = 'ci-' + name.toLowerCase().replaceAll(' ', '-');
      data.teams.push({
        id: key,
        slug: key,
        name,
        short: name,
        color: '#224466',
        country: 'England',
        competitionId,
        logo: '/icon.png',
      });
    }
    data.matches.push({
      id,
      slug: id,
      competitionId,
      homeId: data.teams.at(-2)!.id,
      awayId: data.teams.at(-1)!.id,
      kickoff: date + 'T14:00:00Z',
      kickoffKnown: true,
      sourceDate: date,
      status: 'scheduled',
      homeScore: null,
      awayScore: null,
      round: '17',
      events: [],
      lineups: [],
      statistics: [],
      updatedAt: data.updatedAt,
      source: 'api-football',
    });
  }
  await persistDataset(data, new Set(data.matches.map((m) => m.id)));
  await persistPredictions(data);
  console.info(
    JSON.stringify({
      status: 'PASS',
      fixtures: data.matches.length,
      players: data.players.length,
      scope: 'isolated_test_database',
    }),
  );
} finally {
  await db.$disconnect();
}
