import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { TeamProfile } from '@/features/profiles/team-profile';
import { createDemoDataset } from '@/services/football/providers/mock';

it('makes older and cancelled fixtures reachable through HTML links on their team profile', () => {
  const data = createDemoDataset(new Date('2026-09-12T12:00:00Z'));
  const match = data.matches.find((m) => m.status === 'finished')!;
  const team = data.teams.find((t) => t.id === match.homeId)!;
  data.matches = Array.from({ length: 30 }, (_, i) => ({
    ...match,
    id: `archive-${i}`,
    slug: `archive-${i}`,
    kickoff: new Date(Date.UTC(2024, 0, i + 1)).toISOString(),
  }));
  data.matches.push({ ...match, id: 'cancelled', slug: 'cancelled', status: 'cancelled' });
  const html = renderToStaticMarkup(createElement(TeamProfile, { data, team }));
  expect(html.includes('href="/match/archive-0"')).toBe(true);
  expect(html.includes('href="/match/cancelled"')).toBe(true);
  expect(html).toContain('aria-label="Archives et calendrier de l’équipe"');
});
