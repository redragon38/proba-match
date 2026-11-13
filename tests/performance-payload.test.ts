import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createDemoDataset } from '@/services/football/providers/mock';
import { Performance } from '@/features/performance/performance';

const mocks = vi.hoisted(() => ({ dataset: vi.fn(), evaluations: vi.fn() }));
vi.mock('@/services/football', () => ({ getDataset: mocks.dataset }));
vi.mock('@/services/predictions', () => ({ getEvaluations: mocks.evaluations }));
import PredictionReportPage from '@/app/bilan-predictions/page';

describe('Public prediction report payload', () => {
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
    mocks.evaluations.mockResolvedValue([]);
    const page = await PredictionReportPage();
    const props = page.props as Parameters<typeof Performance>[0];
    const serialized = JSON.stringify(props.data);
    expect(serialized).not.toContain('DETAILS_MUST_STAY_ON_SERVER');
    expect(serialized).not.toContain('statistics');
    expect(serialized).not.toContain('lineups');
    expect(serialized.length).toBeLessThan(JSON.stringify(data).length / 4);
    expect(props.data.matches.map((m) => m.id)).toEqual(data.matches.map((m) => m.id));
    const before = renderToStaticMarkup(createElement(Performance, { ...props, data }));
    const after = renderToStaticMarkup(page);
    expect(after).toBe(before);
    expect(after).toContain('80');
  });
});
