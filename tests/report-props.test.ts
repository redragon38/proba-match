import { expect, it } from 'vitest';
import { metrics } from '@/prediction-engine/evaluation';
import { walkForwardBacktest } from '@/prediction-engine/backtest';
import { createDemoDataset } from '@/services/football/providers/mock';
import { reportProps } from '@/features/performance/report';

it('conserve les résultats et les indicateurs sans envoyer les détails inutilisés', () => {
  const data = createDemoDataset(new Date('2026-09-11T12:00:00Z'));
  const rows = walkForwardBacktest(data.matches);
  expect(rows.length).toBeGreaterThan(0);
  const report = reportProps(data, rows);
  expect(report.rows).toHaveLength(rows.length);
  expect(metrics(report.rows)).toEqual(metrics(rows));
  expect(report.rows.map((r) => r.prediction.id)).toEqual(rows.map((r) => r.prediction.id));
  const ids = new Set(rows.map((r) => r.prediction.matchId));
  expect(report.data.matches.map((m) => m.id)).toEqual(
    data.matches.filter((m) => ids.has(m.id)).map((m) => m.id),
  );
  expect(report.nonEvaluable).toBe(
    data.matches.filter((m) => m.status === 'finished' && !ids.has(m.id)).length,
  );
  expect(reportProps(data, []).nonEvaluable).toBe(
    data.matches.filter((m) => m.status === 'finished').length,
  );
  const before = JSON.stringify({
    data: {
      ...data,
      players: [],
      injuries: [],
      standings: {},
      matches: data.matches.filter((m) => m.status === 'finished' || ids.has(m.id)),
    },
    rows,
  }).length;
  const after = JSON.stringify(report).length;
  console.log({ before, after });
  expect(after).toBeLessThan(before);
});
