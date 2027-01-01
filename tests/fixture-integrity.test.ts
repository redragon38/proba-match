import { expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import {
  assertFixture,
  fixtureFields,
  secondaryScope,
} from '@/services/football/fixture-integrity';
import { mergeOpenMatch } from '@/services/football/openfootball-sync';
import { openKickoff } from '@/services/football/providers/openfootball';
import type { Match } from '@/types/football';
const previous: Match = {
  id: 'f',
  slug: 'f',
  homeId: 'h',
  awayId: 'a',
  competitionId: 'league',
  season: 2026,
  status: 'scheduled',
  round: '15',
  events: [],
  lineups: [],
  statistics: [],
  homeScore: null,
  awayScore: null,
  ...openKickoff('2027-01-03', '15:00', 'Europe/Paris'),
  source: 'api-football',
  updatedAt: '2026-12-29T10:00:00Z',
  venue: 'Stade test',
  referee: 'Officiel test',
};
const incoming: Match = {
  ...previous,
  venue: undefined,
  referee: undefined,
  source: 'openfootball',
  updatedAt: '2027-01-01T00:00:00Z',
};
it('keeps a precise appointment against a day-only refresh, accepts precise rescheduling', () => {
  const vague = { ...incoming, ...openKickoff('2027-01-02', null, 'Europe/Paris') };
  const merged = mergeOpenMatch(previous, vague);
  expect(merged.kickoff).toBe('2027-01-03T14:00:00.000Z');
  expect(merged.sourceDate).toBe('2027-01-03');
  expect(merged.provenance?.schedule).toBe(previous.source);
  expect(mergeOpenMatch(vague, incoming).kickoff).toBe(previous.kickoff);
  const postponed = mergeOpenMatch(previous, { ...vague, status: 'postponed' });
  expect(postponed.status).toBe('postponed');
  expect(postponed.kickoffKnown).toBe(false);
  expect(postponed.referee).toBeUndefined();
  expect(mergeOpenMatch(postponed, incoming).status).toBe('scheduled');
  const moved = mergeOpenMatch(previous, {
    ...incoming,
    ...openKickoff('2027-01-04', '17:00', 'Europe/Paris'),
  });
  expect(moved.kickoff).toBe('2027-01-04T16:00:00.000Z');
  expect(moved.venue).toBeUndefined();
  expect(previous.venue).toBe('Stade test');
});
it('retains prior metadata and observation time for omissions and accepts corrections', () => {
  const initial = { ...previous, ...fixtureFields(undefined, previous) };
  const missing = fixtureFields(initial, { ...incoming, referee: '  ' });
  expect(missing).toMatchObject({ venue: previous.venue, referee: previous.referee });
  expect(missing.fixtureEvidence.referee?.observedAt).toBe(previous.updatedAt);
  const corrected = fixtureFields(initial, {
    ...incoming,
    source: 'api-football',
    referee: 'Remplacement',
  });
  expect(corrected.referee).toBe('Remplacement');
  expect(corrected.fixtureEvidence.referee?.observedAt).toBe(incoming.updatedAt);
  expect(fixtureFields(initial, { ...incoming, status: 'cancelled' }).venue).toBeUndefined();
});
it('rejects identity collisions and ambiguous secondary scopes', () => {
  for (const change of [
    { id: 'other' },
    { homeId: 'away' },
    { awayId: 'h' },
    { competitionId: 'cup' },
    { season: 2025 },
    { kickoff: '?' },
  ])
    expect(() => mergeOpenMatch(previous, { ...incoming, ...change })).toThrow(
      'FIXTURE_IDENTITY_CONFLICT',
    );
  const seen = new Set<string>();
  assertFixture(previous, incoming, seen);
  expect(() => assertFixture(previous, incoming, seen)).toThrow();
  expect(secondaryScope(previous, incoming, 'league')).toBe(true);
  expect(secondaryScope(previous, incoming, 'cup')).toBe(false);
  expect(secondaryScope(previous, { ...incoming, season: 2025 }, 'league')).toBe(false);
  expect(secondaryScope({ ...previous, season: undefined }, incoming, 'league')).toBe(false);
});
