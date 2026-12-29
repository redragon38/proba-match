import { describe, expect, it } from 'vitest';
import { createDemoDataset } from '@/services/football/providers/mock';
import { matchSeoCopy } from '@/lib/match-facts';

describe('status-aware match metadata', () => {
  const data = createDemoDataset(new Date('2026-09-11T12:00:00Z'));
  const base = data.matches[0];
  const home = data.teams.find((team) => team.id === base.homeId)!.name;
  const away = data.teams.find((team) => team.id === base.awayId)!.name;

  it('describes a confirmed result without announcing unavailable content', () => {
    const copy = matchSeoCopy({ ...base, status: 'finished', homeScore: 0, awayScore: 0 }, data);
    expect(copy.title).toContain(`${home}–${away} : résultat 0–0`);
    expect(copy.description).toContain('Score enregistré : 0–0');
  });

  it('announces analysis only when a pre-match forecast exists', () => {
    const scheduled = {
      ...base,
      kickoff: '2099-09-11T13:00:00Z',
      kickoffKnown: true,
      status: 'scheduled' as const,
      homeScore: null,
      awayScore: null,
    };
    expect(matchSeoCopy(scheduled, data, true).title).toContain('analyse et probabilités');
    expect(matchSeoCopy(scheduled, data, false).title).not.toContain('probabilités');
  });

  it('does not advertise an overdue fixture as upcoming', () => {
    const copy = matchSeoCopy(
      {
        ...base,
        status: 'scheduled',
        kickoffKnown: true,
        kickoff: '2020-01-01T14:00:00Z',
        homeScore: null,
        awayScore: null,
      },
      data,
      true,
    );
    expect(copy.title).toContain('résultat en attente');
    expect(copy.description).toContain('probabilités archivées');
  });
  it('uses live wording only for a live provider status', () => {
    expect(matchSeoCopy({ ...base, status: 'live' }, data).title).toContain('en direct');
    expect(
      matchSeoCopy({ ...base, status: 'scheduled', homeScore: null, awayScore: null }, data).title,
    ).not.toContain('en direct');
  });
});
