import type { Competition } from '@/types/football';
/** A Brazilian or MLS season is one calendar year, not a European split-year season. */
export function competitionSeason(
  competition: Pick<Competition, 'name'> | undefined,
  year: number,
) {
  return competition && ['Brasileirão', 'Major League Soccer'].includes(competition.name)
    ? String(year)
    : `${year}/${year + 1}`;
}

export function competitionSeasonPath(
  competition: Pick<Competition, 'slug' | 'season'>,
  season = competition.season,
) {
  return `/competition/${competition.slug}${season === competition.season ? '' : `?saison=${season}`}`;
}
