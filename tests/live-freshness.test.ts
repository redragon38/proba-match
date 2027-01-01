import { describe, expect, it } from 'vitest';
import { createDemoDataset } from '@/services/football/providers/mock';
import { mergeLiveMatches } from '@/features/matches/use-live';

describe('live score freshness', () => {
  it('never lets a late older response replace a newer saved score', () => {
    const match = {
      ...createDemoDataset(new Date('2026-09-11T12:00:00Z')).matches[0],
      status: 'live' as const,
      homeScore: 2,
      awayScore: 1,
      minute: 70,
      updatedAt: '2026-09-11T14:30:00Z',
    };
    const [merged] = mergeLiveMatches([match], {
      [match.id]: {
        homeScore: 1,
        awayScore: 1,
        minute: 65,
        updatedAt: '2026-09-11T14:25:00Z',
      },
    });
    expect(merged).toEqual(match);
  });

  it('accepts a newer official correction as one coherent patch', () => {
    const match = {
      ...createDemoDataset(new Date('2026-09-11T12:00:00Z')).matches[0],
      status: 'live' as const,
      homeScore: 2,
      awayScore: 1,
      minute: 70,
      updatedAt: '2026-09-11T14:30:00Z',
    };
    const [merged] = mergeLiveMatches([match], {
      [match.id]: {
        homeScore: 1,
        awayScore: 1,
        minute: 71,
        updatedAt: '2026-09-11T14:31:00Z',
      },
    });
    expect(merged.homeScore).toBe(1);
    expect(merged.minute).toBe(71);
    expect(merged.updatedAt).toBe('2026-09-11T14:31:00Z');
  });
});

import { publicLiveDataset, liveHorizonMs } from '@/lib/live-observation';
import { matchSeoCopy } from '@/lib/match-facts';
import { matchStructuredData } from '@/lib/sports-structured-data';
import { isAwaitingResult, isUpcoming } from '@/services/football/match-selection';
it('expires a live score independently of catalogue timestamps, on SSR, metadata and lists', () => {
  const now = Date.parse('2027-01-01T18:00Z');
  const data = createDemoDataset(new Date(now));
  data.source = 'openfootball';
  const m = {
    ...data.matches[0],
    status: 'live' as const,
    source: 'openfootball' as const,
    kickoffKnown: true,
    kickoff: new Date(now - 1800000).toISOString(),
    updatedAt: new Date(now).toISOString(),
    homeScore: 2,
    awayScore: 1,
    liveObservedAt: new Date(now - liveHorizonMs).toISOString(),
  };
  data.matches = [m];
  expect(publicLiveDataset(data, now)).toBe(data);
  for (const liveObservedAt of [
    undefined,
    '?',
    new Date(now + 2000).toISOString(),
    m.liveObservedAt,
  ]) {
    const next = publicLiveDataset({ ...data, matches: [{ ...m, liveObservedAt }] }, now + 1);
    const x = next.matches[0];
    expect(x).toMatchObject({
      homeScore: null,
      awayScore: null,
      events: [],
      liveUnconfirmed: true,
    });
    expect(isAwaitingResult(x, now)).toBe(true);
    expect(isUpcoming(x, now)).toBe(false);
    expect(matchSeoCopy(x, next).title).toContain('en attente');
    expect(JSON.stringify(matchStructuredData(x, next))).not.toMatch(
      /EventInProgress|EventScheduled/,
    );
  }
  expect(m.homeScore).toBe(2);
});
