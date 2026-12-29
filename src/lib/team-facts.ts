import type { Dataset, Team } from '@/types/football';
import { validResult } from '@/prediction-engine/availability';
import { isUpcoming } from '@/services/football/match-selection';

const commonNames: Record<string, string> = {
  'Olympique Lyonnais': 'OL',
  'Olympique de Marseille': 'OM',
  'Paris Saint-Germain FC': 'PSG',
  'Paris Saint-Germain': 'PSG',
};

export function teamCommonName(team: Team) {
  return commonNames[team.name] ?? team.name;
}

export function teamSeoTitle(team: Team, data: Pick<Dataset, 'matches'>) {
  const hasUpcoming = data.matches.some(
    (match) => (match.homeId === team.id || match.awayId === team.id) && isUpcoming(match),
  );
  return `${teamCommonName(team)} : ${hasUpcoming ? 'prochain match, ' : ''}résultats et statistiques`;
}

export function teamFactSummary(team: Team, data: Pick<Dataset, 'matches' | 'competitions'>) {
  const results = data.matches.filter(
    (m) => (m.homeId === team.id || m.awayId === team.id) && validResult(m),
  );
  const next = data.matches
    .filter((match) => (match.homeId === team.id || match.awayId === team.id) && isUpcoming(match))
    .sort((a, b) => a.kickoff.localeCompare(b.kickoff))[0];
  const n = results.length;
  const history = n
    ? `${n} résultat${n > 1 ? 's' : ''} terminé${n > 1 ? 's' : ''}`
    : 'Aucun résultat terminé';
  const scope = new Set(results.map((m) => m.competitionId));
  const league =
    scope.size === 1 ? data.competitions.find((c) => c.id === results[0].competitionId) : undefined;
  const years = results
    .map((m) => m.kickoff?.slice(0, 4))
    .filter((y) => /^\d{4}$/.test(y))
    .sort();
  const period =
    years.length === n && n
      ? years[0] === years[n - 1]
        ? ' en ' + years[0]
        : ' de ' + years[0] + ' à ' + years[n - 1]
      : '';
  const calendar =
    next && next.kickoffKnown !== false
      ? ' Prochain match disponible le ' +
        new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' }).format(
          new Date(next.kickoff),
        ) +
        '.'
      : '';
  return `${team.name} : ${history}${league ? ' en ' + league.name : scope.size > 1 ? ' toutes compétitions confondues' : ''}${period}.${calendar} Ce relevé ne garantit pas un historique complet.`;
}
