import Link from 'next/link';
import { eventMinute, compareEventTime } from '@/lib/event-time';
import type { Dataset, Match, Standing } from '@/types/football';
import { Form, SectionTitle } from '@/components/ui';
import { isoDateTime } from '@/lib/factual-dates';
import { matchDateLabel } from '@/lib/match-facts';
import { teamSummary } from '@/services/statistics';
import {
  MatchPeriodScores,
  matchStatsSummary,
  StatComparisonRow,
  validMatchStats,
} from './match-statistics';
export type UpcomingTeamMatch = {
  teamId: string;
  slug: string;
  opponent: string;
  date: string | null;
};

export function MatchOverview({
  data,
  match,
  standings = [],
  upcoming = [],
}: {
  data: Dataset;
  match: Match;
  standings?: Standing[];
  upcoming?: UpcomingTeamMatch[];
}) {
  const teams = [match.homeId, match.awayId].map((id) => data.teams.find((t) => t.id === id)!);
  const form = teams.map((team) => {
    const summary = teamSummary(data, team.id, match.kickoff);
    const previous = summary.matches[0];
    const elapsedHours =
      match.kickoffKnown !== false &&
      previous &&
      previous.kickoffKnown !== false &&
      isoDateTime(match.kickoff) &&
      isoDateTime(previous.kickoff)
        ? Math.floor((Date.parse(match.kickoff) - Date.parse(previous.kickoff)) / 3_600_000)
        : null;
    return { team, ...summary, elapsedHours };
  });
  const observed = match.status === 'scheduled' ? [] : validMatchStats(match.statistics);
  const stats = observed.filter((s) =>
    ['Possession', 'Tirs', 'Tirs cadrés', 'Corners'].includes(s.label),
  );
  const summary = matchStatsSummary(stats, teams[0], teams[1]);
  return (
    <section className="match-overview">
      <SectionTitle
        title="L’essentiel du match"
        {...(observed.length > 0 && {
          href: `/match/${match.slug}?onglet=statistiques`,
          action: 'Toutes les statistiques',
        })}
      />
      <MatchPeriodScores match={match} />
      <div className="profile-shortcuts">
        <div className="card padded">
          <h3>Résultats des matchs précédents</h3>
          <p className="data-note">
            Forme recalculée sur les résultats actuellement connus des matchs antérieurs à cette
            rencontre.
          </p>
          {form.map(({ team, form, matches, elapsedHours }) => (
            <details className="match-form-team" key={team.id}>
              <summary>
                {team.name} · {Math.min(matches.length, 20)} résultats disponibles
              </summary>
              {elapsedHours !== null && elapsedHours > 0 && (
                <p className="data-note">
                  {elapsedHours} h entre les coups d’envoi, depuis le dernier match terminé
                  disponible.
                </p>
              )}
              {form.length > 0 && <Form values={form} />}
              {matches.length > 0 && (
                <dl className="match-form-windows">
                  {[5, 10, 20]
                    .filter((size) => size === 5 || matches.length >= size)
                    .map((size) => {
                      const sample = matches.slice(0, size);
                      let scored = 0;
                      let conceded = 0;
                      let wins = 0;
                      let draws = 0;
                      for (const result of sample) {
                        const atHome = result.homeId === team.id;
                        const goals = (atHome ? result.homeScore : result.awayScore)!;
                        const allowed = (atHome ? result.awayScore : result.homeScore)!;
                        scored += goals;
                        conceded += allowed;
                        wins += Number(goals > allowed);
                        draws += Number(goals === allowed);
                      }
                      return (
                        <div key={size}>
                          <dt>{sample.length} derniers matchs</dt>
                          <dd>
                            {wins} V · {draws} N · {sample.length - wins - draws} D
                          </dd>
                          <dd>
                            Buts marqués {scored} · Encaissés {conceded}
                          </dd>
                        </div>
                      );
                    })}
                </dl>
              )}
              {matches.length > 0 && (
                <ul
                  className="match-form-results"
                  aria-label={`Derniers scores de ${team.name}, buts de cette équipe en premier`}
                >
                  {matches.slice(0, 5).map((result) => {
                    const atHome = result.homeId === team.id;
                    const opponentId = atHome ? result.awayId : result.homeId;
                    const opponent = data.teams.find((entry) => entry.id === opponentId);
                    const date = matchDateLabel(result, false);
                    return (
                      <li key={result.id}>
                        <Link href={`/match/${result.slug}`} prefetch={false}>
                          <span>{opponent?.name ?? 'Adversaire non renseigné'}</span>
                          <strong>
                            {atHome ? result.homeScore : result.awayScore}–
                            {atHome ? result.awayScore : result.homeScore}
                          </strong>
                          {date && <small>{date}</small>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              <Link className="text-link" href={`/equipe/${team.slug}`}>
                Voir la fiche de l’équipe
              </Link>
            </details>
          ))}
        </div>
        <div className="card padded">
          <h3>Derniers événements</h3>
          {match.events.length ? (
            [...match.events]
              .sort((a, b) => compareEventTime(b, a))
              .slice(0, 3)
              .map((event, index) => (
                <p key={index}>
                  <b>{eventMinute(event)}′</b> ·{' '}
                  {event.type === 'goal'
                    ? 'But'
                    : event.type === 'penalty-miss'
                      ? 'Penalty manqué'
                      : event.type === 'yellow'
                        ? 'Carton jaune'
                        : event.type === 'red'
                          ? 'Carton rouge'
                          : event.type === 'substitution'
                            ? 'Remplacement'
                            : 'Vérification vidéo'}{' '}
                  · {event.player}
                </p>
              ))
          ) : (
            <p className="data-note">Aucun événement transmis pour ce match.</p>
          )}
          {match.events.length > 0 && (
            <Link className="text-link" href={`/match/${match.slug}?onglet=evenements`}>
              Voir le fil du match →
            </Link>
          )}
        </div>
      </div>
      {upcoming.length > 0 && (
        <section className="card padded">
          <h3>Prochaines rencontres</h3>
          <ul className="match-form-results">
            {upcoming.map((row) => (
              <li key={row.teamId}>
                <Link href={`/match/${row.slug}`} prefetch={false}>
                  <span>
                    {teams.find((team) => team.id === row.teamId)?.name} – {row.opponent}
                  </span>
                  {row.date && <span>{row.date}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {standings.length === 2 && (
        <section className="card padded">
          <h3>Contexte du championnat avant le match</h3>
          <p className="data-note">
            Calcul sur les résultats de championnat disponibles avant le coup d’envoi. La
            couverture, les sanctions et les règles de départage peuvent modifier le classement
            officiel.
          </p>
          <dl className="match-form-windows">
            {standings.map((row) => (
              <div key={row.teamId}>
                <dt>{teams.find((team) => team.id === row.teamId)?.name}</dt>
                <dd>
                  {row.position}. · {row.points} pts · {row.played} matchs
                </dd>
                <dd>
                  {row.won} V · {row.drawn} N · {row.lost} D · Diff. {row.scored - row.conceded}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {stats.length > 0 && (
        <div>
          {summary && <p className="card padded match-stats-summary">{summary}</p>}
          <div className="card match-stats-card">
            <div className="match-stat-header">
              <strong>{teams[0].short}</strong>
              <span>Données du match</span>
              <strong>{teams[1].short}</strong>
            </div>
            {stats.map((stat) => (
              <StatComparisonRow stat={stat} key={stat.label} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
