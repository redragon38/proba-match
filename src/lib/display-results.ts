import type { Match, Dataset } from '@/types/football';
// Editorial evidence only. Never pass projected rows to persistence, forecasts or tables.
// Archive by deleting the entry after reconciliation (Git retains the evidence).
export const evidence = [
  [
    '95dcf9d3-f994-881a-9a31-d9d99aa1c80b',
    '2026-12-27',
    'Coventry City',
    'Chelsea',
    1,
    3,
    'https://www.premierleague.com/en/news/4807705/match-report-coventry-city-1-3-chelsea',
  ],
  [
    '34618661-bf7f-8e64-8440-d4495cf3517b',
    '2026-12-27',
    'Manchester United',
    'Nottingham Forest',
    2,
    0,
    'https://www.premierleague.com/en/match/2645362/manchester-united-vs-nottingham-forest/overview',
  ],
  [
    '0337d793-633d-81ac-8e57-b240d63d2bb1',
    '2026-12-27',
    'Crystal Palace',
    'Arsenal',
    1,
    1,
    'https://www.cpfc.co.uk/match/2645357/men/premier-league/2026-27/crystal-palace-vs-arsenal-2026-12-27/',
  ],
] as const;
export type DisplayMatch = Match & { editorialSource?: string };
export function displayResult(
  m: Match,
  d: Pick<Dataset, 'teams' | 'source'>,
  now = Date.now(),
): DisplayMatch {
  const found = evidence.find((r) => r[0] === m.id);
  if (!found || d.source === 'demo') return m;
  const [id, date, h, a, x, y, url] = found;
  const team = (key: string, name: string) => {
    const matches = d.teams.filter((t) => t.id === key);
    return matches.length === 1 && [name, name + ' FC'].includes(matches[0].name);
  };
  const t = Date.parse(m.kickoff);
  if (
    evidence.filter((r) => r[0] === id).length !== 1 ||
    m.slug !== id ||
    !Number.isFinite(t) ||
    new Date(t).toISOString().slice(0, 10) !== date ||
    (m.sourceDate !== undefined && m.sourceDate !== date) ||
    !team(m.homeId, h) ||
    !team(m.awayId, a)
  )
    return m;
  if (m.status === 'finished') {
    if ((m.homeScore !== x || m.awayScore !== y) && typeof window === 'undefined')
      console.warn('EDITORIAL_SCORE_CONFLICT', id);
    return m;
  }
  if (
    m.status !== 'scheduled' ||
    m.homeScore !== null ||
    m.awayScore !== null ||
    !(now >= Date.parse(date + 'T00:00:00Z') + 86400000)
  )
    return m;
  return { ...m, status: 'finished', homeScore: x, awayScore: y, editorialSource: url };
}
