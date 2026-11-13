import type { Dataset } from '@/types/football';

/** Only fields consumed by the interactive report cross the server/client boundary. */
export type PerformanceData = Pick<Dataset, 'source' | 'warning' | 'updatedAt'> & {
  competitions: Pick<Dataset['competitions'][number], 'id' | 'name'>[];
  teams: Pick<Dataset['teams'][number], 'id' | 'short'>[];
  matches: Pick<Dataset['matches'][number], 'id' | 'slug' | 'homeId' | 'awayId' | 'status'>[];
};

export function performanceData(data: Dataset, evaluated: ReadonlySet<string>): PerformanceData {
  return {
    source: data.source,
    warning: data.warning,
    updatedAt: data.updatedAt,
    competitions: data.competitions.map(({ id, name }) => ({ id, name })),
    teams: data.teams.map(({ id, short }) => ({ id, short })),
    matches: data.matches
      .filter((match) => match.status === 'finished' || evaluated.has(match.id))
      .map(({ id, slug, homeId, awayId, status }) => ({ id, slug, homeId, awayId, status })),
  };
}
