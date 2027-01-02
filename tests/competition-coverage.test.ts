import { it, expect } from 'vitest';
import { observedCoverage } from '@/services/competition-coverage';
import { createDemoDataset } from '@/services/football/providers/mock';
import type { Match } from '@/types/football';
const now = Date.parse('2027-01-02T09:00Z');
const m: Match = {
  ...createDemoDataset(new Date(now)).matches[0],
  source: 'openfootball',
  season: 2026,
  status: 'finished',
  kickoff: '2027-01-01T13:00Z',
  resultObservedAt: '2027-01-01T15:00Z',
  homeScore: 0,
  awayScore: 0,
  venue: 'Terrain',
  referee: ' ',
  fixtureEvidence: { venue: { source: 'api-football', observedAt: '2027-01-01T16:00Z' } },
};
it('separates missing finals, uncertain appointments and future fixtures from known scores', () => {
  const matches: Match[] = [
    m,
    { ...m, homeScore: null },
    { ...m, season: undefined },
    { ...m, season: 2025 },
    { ...m, status: 'postponed' },
    { ...m, status: 'scheduled', kickoffKnown: true, kickoff: '2027-01-03T14:00Z' },
    { ...m, status: 'scheduled', liveUnconfirmed: true },
  ];
  const before = JSON.stringify(matches);
  expect(observedCoverage(matches, 2026, now)).toMatchObject({
    listed: 5,
    undatedSeason: 1,
    final: 1,
    missing: 1,
    future: 1,
    pending: 1,
    other: 1,
    venue: 5,
    referee: 0,
    stampedVenue: 5,
    lastResult: Date.parse(m.resultObservedAt!),
    sources: ['api-football', 'openfootball'],
  });
  expect(JSON.stringify(matches)).toBe(before);
});
it('does not substitute catalogue refresh or future observations for evidence', () => {
  expect(
    observedCoverage(
      [{ ...m, fixtureEvidence: undefined, resultObservedAt: '2028-01-01T00:00Z' }],
      2026,
      now,
    ),
  ).toMatchObject({ lastResult: null, lastMetadata: null, stampedVenue: 0 });
  expect(observedCoverage([], 2026, now).listed).toBe(0);
});
