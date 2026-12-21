import { describe, expect, it } from 'vitest';
import { competitionStructuredData, teamStructuredData } from '@/lib/sports-structured-data';
import { createDemoDataset } from '@/services/football/providers/mock';

describe('Competition structured data', () => {
  it('uses the same competition identity as its member teams', () => {
    const data = createDemoDataset(new Date('2026-09-11T12:00:00Z'));
    const team = data.teams[0];
    const competition = data.competitions.find((item) => item.id === team.competitionId)!;
    const entity = competitionStructuredData(competition);
    const membership = teamStructuredData(team, competition).memberOf;
    expect(entity.name).toBe(competition.name);
    expect(entity['@id']).toBe(membership?.['@id']);
    expect(entity.url).toBe(membership?.url);
  });
});
