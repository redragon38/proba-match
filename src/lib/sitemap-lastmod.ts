import type { Dataset, Match } from '@/types/football';
import { validResult } from '@/prediction-engine/availability';

import { isoDate, isoDateTime } from './factual-dates';
export function sitemapDate(value?: string) {
  return isoDate(value) ?? isoDateTime(value);
}
function latest(values: Array<string | undefined>) {
  return values
    .filter((value): value is string => Boolean(sitemapDate(value)))
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}

/** Only timestamps tied to a visible, significant content change qualify for sitemap lastmod. */
export function matchContentModifiedAt(match: Match) {
  return latest([
    validResult(match) ? match.resultObservedAt : undefined,
    match.events.length ? match.detailObservedAt?.events : undefined,
    match.lineups.length ? match.detailObservedAt?.lineups : undefined,
    match.statistics.length ? match.detailObservedAt?.statistics : undefined,
    match.performances?.length ? match.detailObservedAt?.performances : undefined,
  ]);
}

export function entityContentModifiedAt(path: string, data: Dataset) {
  if (path.startsWith('/match/')) {
    const slug = path.slice('/match/'.length);
    const match = data.matches.find((item) => item.slug === slug);
    return match && matchContentModifiedAt(match);
  }
  if (path.startsWith('/equipe/')) {
    const slug = path.slice('/equipe/'.length);
    const team = data.teams.find((item) => item.slug === slug);
    return team
      ? latest(
          data.matches
            .filter((match) => match.homeId === team.id || match.awayId === team.id)
            .map(matchContentModifiedAt),
        )
      : undefined;
  }
  if (path.startsWith('/competition/')) {
    const slug = path.slice('/competition/'.length);
    const competition = data.competitions.find((item) => item.slug === slug);
    return competition
      ? latest(
          data.matches
            .filter((match) => match.competitionId === competition.id)
            .map(matchContentModifiedAt),
        )
      : undefined;
  }
  return undefined;
}

/** Request-local. The original path list remains the sole authority on order and eligibility. */
export function indexContentDates(data: Dataset): ReadonlyMap<string, string | undefined> {
  const dates = new Map<string, string | undefined>();
  if (data.source === 'demo') return dates;
  const teams = new Map<string, string>();
  const competitions = new Map<string, string>();
  function latestFor(index: Map<string, string>, id: string, value: string, time: number) {
    const previous = index.get(id);
    // Stable sort used to retain the first spelling of equal instants.
    if (previous === undefined || time > Date.parse(previous)) index.set(id, value);
  }
  function first(path: string, value: string | undefined) {
    // Even an undated first occurrence must shadow later duplicate slugs.
    if (!dates.has(path)) dates.set(path, value);
  }
  for (const match of data.matches) {
    const value = matchContentModifiedAt(match);
    first('/match/' + match.slug, value);
    if (value === undefined) continue;
    const time = Date.parse(value);
    latestFor(teams, match.homeId, value, time);
    latestFor(teams, match.awayId, value, time);
    latestFor(competitions, match.competitionId, value, time);
  }
  for (const team of data.teams) first('/equipe/' + team.slug, teams.get(team.id));
  for (const c of data.competitions) first('/competition/' + c.slug, competitions.get(c.id));
  return dates;
}
