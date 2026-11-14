import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createDemoDataset } from '@/services/football/providers/mock';
import { Performance } from '@/features/performance/performance';
import type { EvaluatedPrediction } from '@/types/football';
import { metrics } from '@/prediction-engine/evaluation';
import { performanceData } from '@/lib/performance-payload';

const mocks = vi.hoisted(() => ({ dataset: vi.fn(), evaluations: vi.fn() }));
vi.mock('@/services/football', () => ({ getDataset: mocks.dataset }));
vi.mock('@/services/predictions', () => ({
  getEvaluations: mocks.evaluations,
  getPublicEvaluations: mocks.evaluations,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'test' }) }) }));
vi.mock('@/lib/auth', () => ({ verifyAdminSession: () => true }));
import PredictionReportPage from '@/app/bilan-predictions/page';
import AdminReportPage from '@/app/admin/performance-modele/page';

describe('Public prediction report payload', () => {
  it('keeps the shared administrative report compatible and excludes unevaluated matches', async () => {
    const data = createDemoDataset(new Date('2026-09-12T12:00:00Z'));
    data.source = 'openfootball';
    data.matches[0].referee = 'DETAILS_MUST_STAY_ON_SERVER';
    mocks.dataset.mockResolvedValue(data);
    mocks.evaluations.mockResolvedValue([{ prediction: { matchId: data.matches[0].id } }]);
    const page = await AdminReportPage();
    const props = page.props as Parameters<typeof Performance>[0];
    expect(JSON.stringify(props.data).includes('DETAILS_MUST_STAY_ON_SERVER')).toBe(false);
    expect(props.data.matches.map((m) => m.id)).toEqual([data.matches[0].id]);
  });
  it('omits unfinished fixtures unless an evaluation references them, without mutating the dataset', () => {
    const data = createDemoDataset(new Date('2026-09-12T12:00:00Z'));
    const base = data.matches[0];
    data.matches = [
      { ...base, id: 'finished', status: 'finished' },
      { ...base, id: 'scheduled', status: 'scheduled' },
      { ...base, id: 'archived', status: 'cancelled' },
    ];
    const before = JSON.stringify(data);
    expect(performanceData(data, new Set(['archived'])).matches.map((m) => m.id)).toEqual([
      'finished',
      'archived',
    ]);
    expect(JSON.stringify(data)).toBe(before);
    data.matches = [];
    expect(performanceData(data, new Set()).matches).toEqual([]);
  });
  it('keeps every filter, result and non-evaluable count without shipping match details', async () => {
    const data = createDemoDataset(new Date('2026-09-12T12:00:00Z'));
    data.source = 'openfootball';
    const finished = data.matches.find((match) => match.status === 'finished')!;
    data.matches = Array.from({ length: 80 }, (_, i) => ({
      ...finished,
      id: `report-${i}`,
      slug: `report-${i}`,
      referee: 'DETAILS_MUST_STAY_ON_SERVER'.repeat(100),
    }));
    mocks.dataset.mockResolvedValue(data);
    const rows: EvaluatedPrediction[] = [
      {
        prediction: {
          id: 'evaluation',
          matchId: 'report-0',
          version: 'test',
          createdAt: data.updatedAt,
          cutoff: data.updatedAt,
          home: 0.5,
          draw: 0.3,
          away: 0.2,
          expectedHome: 1.5,
          expectedAway: 0.8,
          likelyScore: '1–0',
          scores: [{ home: 1, away: 0, probability: 0.2 }],
          cleanHome: 0.4,
          cleanAway: 0.2,
          confidence: 75,
          sample: 10,
          factors: [],
          inputHash: 'test',
          lineupConfirmed: false,
        },
        homeScore: 1,
        awayScore: 0,
        competitionId: finished.competitionId,
        kickoff: finished.kickoff,
      },
    ];
    mocks.evaluations.mockResolvedValue(rows);
    const page = await PredictionReportPage({ searchParams: Promise.resolve({}) });
    const props = page.props as Parameters<typeof Performance>[0];
    const serialized = JSON.stringify(props.data);
    expect(serialized).not.toContain('DETAILS_MUST_STAY_ON_SERVER');
    expect(props.data.matches.every((m) => !m.statistics.length && !m.lineups.length)).toBe(true);
    expect(serialized.length).toBeLessThan(JSON.stringify(data).length / 4);
    expect(props.data.matches.map((m) => m.id)).toEqual(['report-0']);
    expect(props.summary?.nonEvaluable).toBe(79);
    expect(metrics(props.rows)).toEqual(metrics(rows));
    const before = renderToStaticMarkup(createElement(Performance, { ...props, data }));
    const after = renderToStaticMarkup(page);
    expect(after).toBe(before);
    expect(after).toContain('79');
  });
});
