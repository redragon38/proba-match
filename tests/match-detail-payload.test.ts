import { createElement, isValidElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createDemoDataset } from '@/services/football/providers/mock';
import { teamDataset } from '@/services/football/read-model';
import { teamSummary } from '@/services/statistics';
import { indexablePaths, matchIndexable } from '@/lib/seo';
import { MatchDetail } from '@/features/matches/match-detail';

const mocks = vi.hoisted(() => ({ dataset: vi.fn() }));
vi.mock('@/services/football', () => ({ getDataset: mocks.dataset }));
vi.mock('@/services/predictions', () => ({
  getPredictions: async () => ({}),
  getPredictionHistory: async () => [],
  computeDisplayPrediction: vi.fn(),
}));
import MatchPage, { generateMetadata } from '@/app/match/[id]/page';
import MatchImage from '@/app/match/[id]/opengraph-image';

describe('Match route history payload', () => {
  it('renders the match sharing image as a 1200 by 630 PNG', async () => {
    const data = createDemoDataset(new Date('2026-09-12T12:00:00Z'));
    const target = data.matches.find((match) => match.status === 'finished')!;
    mocks.dataset.mockResolvedValue(data);

    const props = { params: Promise.resolve({ id: target.slug }) };
    const metadata = await generateMetadata(props);
    const image = await MatchImage(props);
    const png = Buffer.from(await image.arrayBuffer());

    expect(metadata.openGraph.images[0].url).toContain(`/match/${target.slug}/opengraph-image`);
    expect(metadata.twitter.images[0].url).toBe(metadata.openGraph.images[0].url);
    expect(image.headers.get('content-type')).toBe('image/png');
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  it.each(['homeId', 'awayId', 'competitionId'] as const)(
    'returns not-found and omits an otherwise indexable fixture with an unknown %s',
    async (field) => {
      const data = createDemoDataset(new Date('2026-09-12T12:00:00Z'));
      const target = {
        ...data.matches[0],
        events: [
          { minute: 30, type: 'goal' as const, player: 'Joueur', teamId: data.matches[0].homeId },
        ],
      };
      const broken = { ...target, [field]: 'missing' };
      const scoped = { ...data, source: 'openfootball' as const, matches: [target] };
      const path = `/match/${target.slug}`;
      expect(matchIndexable(broken)).toBe(true);
      expect(indexablePaths(scoped)).toContain(path);
      const corrupted = { ...scoped, matches: [broken] };
      expect(indexablePaths(corrupted)).not.toContain(path);
      mocks.dataset.mockResolvedValue(corrupted);
      const props = { params: Promise.resolve({ id: broken.slug }) };
      await expect(generateMetadata(props)).rejects.toMatchObject({
        digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
      });
      await expect(
        MatchPage({ ...props, searchParams: Promise.resolve({}) }),
      ).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
    },
  );

  it.each([
    ['official', 'apercu', '/match/official'],
    ['official', 'inconnu', '/match/official'],
    ['legacy', 'statistiques', '/match/official?onglet=statistiques'],
    ['legacy', undefined, '/match/official'],
  ])('normalizes %s with tab %s to %s', async (id, onglet, destination) => {
    const data = createDemoDataset(new Date('2026-09-12T12:00:00Z'));
    const target = { ...data.matches[0], id: 'legacy', slug: 'official' };
    mocks.dataset.mockResolvedValue({ ...data, matches: [target] });

    await expect(
      MatchPage({
        params: Promise.resolve({ id }),
        searchParams: Promise.resolve({ onglet }),
      }),
    ).rejects.toMatchObject({ digest: `NEXT_REDIRECT;replace;${destination};308;` });
  });

  it('retains every result and all seven rendered tabs without serializing other matches’ detailed rosters', async () => {
    const data = createDemoDataset(new Date('2026-09-12T12:00:00Z'));
    data.source = 'openfootball';
    const target = data.matches.find((match) => match.status === 'finished')!;
    const marker = 'HISTORY_DETAILS_STAY_ON_SERVER';
    data.matches = [
      target,
      ...Array.from({ length: 80 }, (_, i) => ({
        ...target,
        id: `past-${i}`,
        slug: `past-${i}`,
        kickoff: new Date(Date.UTC(2024, 0, i + 1)).toISOString(),
        events: [
          { minute: 30, teamId: target.homeId, type: 'goal' as const, player: marker.repeat(20) },
          { minute: 60, teamId: target.awayId, type: 'red' as const, player: 'Expulsé' },
        ],
        lineups: [
          {
            teamId: target.homeId,
            formation: '4-4-2',
            confirmed: true,
            starters: [{ id: 'old-player', name: marker.repeat(20), number: 9, row: 1, column: 1 }],
            substitutes: [],
          },
        ],
        performances: [{ ...data.players[0], playerId: 'old-player', name: marker.repeat(20) }],
      })),
    ];
    const before = JSON.stringify(data);
    mocks.dataset.mockResolvedValue(data);
    const page = await MatchPage({
      params: Promise.resolve({ id: target.slug }),
      searchParams: Promise.resolve({}),
    });
    const detail = (page.props.children as unknown[]).find(
      (child) => isValidElement(child) && child.type === MatchDetail,
    );
    const props = (detail as ReactElement<Parameters<typeof MatchDetail>[0]>).props;
    const serialized = JSON.stringify(props.data);
    expect(serialized.includes(marker)).toBe(false);
    expect(serialized.length).toBeLessThan(
      JSON.stringify(teamDataset(data, [target.homeId, target.awayId])).length / 2,
    );
    expect(props.match).toBe(target);
    const original = teamDataset(data, [target.homeId, target.awayId]);
    for (const id of [target.homeId, target.awayId]) {
      const summary = teamSummary(original, id, target.kickoff);
      expect(teamSummary(props.data, id, target.kickoff)).toMatchObject({
        played: summary.played,
        scored: summary.scored,
        conceded: summary.conceded,
        form: summary.form,
        lastTen: summary.lastTen,
      });
    }
    for (const tab of [
      'apercu',
      'prediction',
      'statistiques',
      'compositions',
      'evenements',
      'h2h',
      'joueurs',
    ]) {
      expect(renderToStaticMarkup(createElement(MatchDetail, { ...props, tab }))).toBe(
        renderToStaticMarkup(createElement(MatchDetail, { ...props, tab, data: original })),
      );
    }
    expect(JSON.stringify(data)).toBe(before);
  });
});
