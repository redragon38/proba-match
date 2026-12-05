import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createDemoDataset } from '@/services/football/providers/mock';
import { MatchOverview } from '@/features/matches/match-overview';
import { PlayerPerformances } from '@/features/matches/player-performances';
import {
  MatchStatistics,
  matchStatsSummary,
  statReading,
  StatComparisonRow,
} from '@/features/matches/match-statistics';

vi.mock('next/link', () => ({ default: 'a' }));
const data = createDemoDataset(new Date('2026-09-12T12:00:00Z'));
const match = data.matches.find((row) => row.id === 'demo-0-5')!;
const home = data.teams.find((team) => team.id === match.homeId)!;
const away = data.teams.find((team) => team.id === match.awayId)!;

describe('joueurs et statistiques du match', () => {
  it('montre les profils connus sans les présenter comme participants quand aucune composition n’existe', () => {
    const html = renderToStaticMarkup(
      createElement(PlayerPerformances, {
        match: { ...match, lineups: [], performances: [] },
        data,
      }),
    );
    expect(html).toContain('participation non confirmée');
    expect(html).toContain(
      `/joueur/${data.players.find((player) => player.teamId === home.id)?.slug}`,
    );
    expect(html).not.toContain('Titulaires');
  });

  it('relie titulaires, remplaçants et statistiques réelles du match sans perdre les zéros', () => {
    const html = renderToStaticMarkup(
      createElement(PlayerPerformances, { match: { ...match, status: 'live' }, data }),
    );
    expect(html).toContain('Titulaires');
    expect(html).toContain('Remplaçants');
    expect(html).toContain('Voir toutes les statistiques individuelles');
    expect(html).not.toContain('undefined');
    expect(html).not.toContain('NaN');
  });

  it('shows only complete period scores in both the overview and statistics', () => {
    const finished = {
      ...match,
      status: 'finished' as const,
      scoreBreakdown: {
        halftime: { home: 0, away: 0 },
        extratime: { home: 2, away: null },
        penalty: { home: 5, away: 4 },
      },
    };
    const overview = renderToStaticMarkup(createElement(MatchOverview, { data, match: finished }));
    const statistics = renderToStaticMarkup(
      createElement(MatchStatistics, { match: finished, home, away }),
    );
    for (const html of [overview, statistics]) {
      expect(html).toContain('Mi-temps</span><strong>0 – 0</strong>');
      expect(html).toContain('Tirs au but</span><strong>5 – 4</strong>');
      expect(html).not.toContain('Prolongations</span>');
    }
    const scheduled = { ...finished, status: 'scheduled' as const };
    expect(
      renderToStaticMarkup(createElement(MatchOverview, { data, match: scheduled })),
    ).not.toContain('match-period-scores');
  });

  it('uses the actual percentage scale and leaves missing data uncharted', () => {
    const render = (home: number | null, away: number) =>
      renderToStaticMarkup(
        createElement(StatComparisonRow, {
          stat: { label: 'Précision des passes', home, away, unit: '%' },
        }),
      );
    expect(render(80, 90)).toContain('width:80%');
    expect(render(80, 90)).toContain('width:90%');
    expect(render(null, 90)).not.toContain('match-stat-track');
    expect(render(0, 90)).toContain('width:0%');
  });

  it('affiche les métriques transmises, masque les absentes et garde domicile/extérieur', () => {
    const stats = [
      { label: 'Possession', home: 58, away: 42, unit: '%' },
      { label: 'Tirs cadrés', home: 6, away: 3 },
      { label: 'xG', home: null, away: 0 },
    ];
    const html = renderToStaticMarkup(
      createElement(MatchStatistics, { match: { ...match, statistics: stats }, home, away }),
    );
    expect(html).toContain('58%');
    expect(html).toContain('42%');
    expect(html).toContain('Tirs cadrés');
    expect(html).toContain('—');
    expect(html).toContain('0');
    expect(html).not.toContain('NaN');
    expect(matchStatsSummary(stats, home, away)).toContain('Possession');
    expect(statReading(stats[0], home, away)).toContain(home.short);
  });
});
