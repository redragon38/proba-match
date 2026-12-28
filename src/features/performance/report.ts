import type { Dataset, EvaluatedPrediction } from '@/types/football';

export function reportProps(data: Dataset, rows: EvaluatedPrediction[]) {
  const evaluated = new Set(rows.map((r) => r.prediction.matchId));
  const matches = data.matches.filter((m) => evaluated.has(m.id));
  const teams = new Set(matches.flatMap((m) => [m.homeId, m.awayId]));
  return {
    nonEvaluable: data.matches.filter((m) => m.status === 'finished' && !evaluated.has(m.id))
      .length,
    data: {
      source: data.source,
      warning: data.warning,
      updatedAt: data.updatedAt,
      competitions: data.competitions.map(({ id, name }) => ({ id, name })),
      teams: data.teams.filter((t) => teams.has(t.id)).map(({ id, short }) => ({ id, short })),
      matches: matches.map(({ id, status, slug, homeId, awayId }) => ({
        id,
        status,
        slug,
        homeId,
        awayId,
      })),
    },
    rows: rows.map(({ prediction: p, ...row }) => ({
      ...row,
      prediction: {
        id: p.id,
        matchId: p.matchId,
        version: p.version,
        confidence: p.confidence,
        home: p.home,
        draw: p.draw,
        away: p.away,
        expectedHome: p.expectedHome,
        expectedAway: p.expectedAway,
        scores: p.scores?.slice(0, 1) ?? [],
      },
    })),
  };
}
export type Report = ReturnType<typeof reportProps>;
