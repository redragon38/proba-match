'use client';
import Link from 'next/link';
import { CompetitionBadge } from '@/components/ui';
import { ArrowLeft, MapPin, UserRound } from 'lucide-react';
import type { Dataset, Match, Prediction, Standing } from '@/types/football';
import { Empty, Form, Metric, ProbabilityBar, SectionTitle, TeamBadge } from '@/components/ui';
import { SourceBanner } from '@/components/source-banner';
import { FavoriteButton } from '@/features/favorites';
import { countryLabel, dayLabel, number, roundLabel, time } from '@/lib/format';
import { playerWatch } from '@/prediction-engine/player';
import { MatchList } from './match-list';
import { PlayerPerformances } from './player-performances';
import { validResult } from '@/prediction-engine/availability';
import { recordedGoals, teamSummary } from '@/services/statistics';
import { useLive } from './use-live';
import { LocalTime } from '@/components/local-time';
import { ShareButton } from '@/components/share-button';
import type { predictionInsights, informationQuality } from '@/prediction-engine/insights';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { MatchOverview, type UpcomingTeamMatch } from './match-overview';
import { ProbabilitySummary } from './probability-summary';
import { MatchStatistics } from './match-statistics';
import { competitionSeason, competitionSeasonPath } from '@/lib/competition-season';
import { isoDateTime } from '@/lib/factual-dates';
import { matchDateLabel, matchFactSummary } from '@/lib/match-facts';
import { isAwaitingResult } from '@/services/football/match-selection';
import { compareEventTime, eventMinute } from '@/lib/event-time';
const tabs = [
  ['apercu', 'Aperçu'],
  ['prediction', 'Prédiction'],
  ['statistiques', 'Statistiques'],
  ['compositions', 'Compositions'],
  ['evenements', 'Événements'],
  ['h2h', 'Face-à-face'],
  ['joueurs', 'Joueurs'],
];
export function MatchDetail({
  data,
  match: initialMatch,
  prediction,
  predictionArchived = false,
  tab,
  standings = [],
  upcoming = [],
  history = [],
  analysis,
  quality,
}: {
  data: Dataset;
  match: Match;
  prediction?: Prediction;
  predictionArchived?: boolean;
  tab: string;
  standings?: Standing[];
  upcoming?: UpcomingTeamMatch[];
  history?: Prediction[];
  analysis?: ReturnType<typeof predictionInsights>;
  quality?: ReturnType<typeof informationQuality>;
}) {
  const live = useLive([initialMatch], true);
  const match = live.matches[0];
  const home = data.teams.find((t) => t.id === match.homeId)!,
    away = data.teams.find((t) => t.id === match.awayId)!,
    comp = data.competitions.find((c) => c.id === match.competitionId)!;
  const homeSummary = teamSummary(data, home.id, match.kickoff);
  const awaySummary = teamSummary(data, away.id, match.kickoff);
  const h2h = data.matches
    .filter(
      (m) =>
        m.id !== match.id &&
        m.status === 'finished' &&
        new Date(m.kickoff) < new Date(match.kickoff) &&
        ((m.homeId === home.id && m.awayId === away.id) ||
          (m.homeId === away.id && m.awayId === home.id)),
    )
    .sort((a, b) => b.kickoff.localeCompare(a.kickoff))
    .slice(0, 10);
  const h2hGoals = recordedGoals(h2h);
  const h2hResults = h2h.filter(validResult);
  const homeWins = h2hResults.filter((row) =>
    row.homeId === home.id ? row.homeScore! > row.awayScore! : row.awayScore! > row.homeScore!,
  ).length;
  const draws = h2hResults.filter((row) => row.homeScore === row.awayScore).length;
  const venues = [
    {
      label: `${home.name} reçoit`,
      matches: h2hResults.filter((row) => !row.neutralVenue && row.homeId === home.id),
    },
    {
      label: `${away.name} reçoit`,
      matches: h2hResults.filter((row) => !row.neutralVenue && row.homeId === away.id),
    },
    { label: 'Terrain neutre', matches: h2hResults.filter((row) => row.neutralVenue) },
  ];
  const competitionIds = [...new Set(h2hResults.map((row) => row.competitionId))];
  const watched = data.players
    .filter((p) => [home.id, away.id].includes(p.teamId))
    .map((p) => ({ player: p, score: playerWatch(p) }))
    .filter((p) => p.score !== null)
    .sort((a, b) => b.score! - a.score!)
    .slice(0, 5);
  const reportedInjuries = data.injuries.filter((injury) =>
    [home.id, away.id].includes(injury.teamId),
  );
  const date = matchDateLabel(match);
  const confirmedKickoff = match.kickoffKnown !== false && Boolean(isoDateTime(match.kickoff));
  const liveClock =
    match.phase === 'halftime'
      ? 'Mi-temps'
      : match.minute == null
        ? null
        : `${eventMinute({ minute: match.minute, extra: match.extra })}′`;
  const detailsObservedAt = isoDateTime(match.detailsUpdatedAt);
  const hasObservedMatchStats = match.statistics.some((s) => s.home != null || s.away != null);
  return (
    <div className="page">
      <SourceBanner data={data} />
      <Breadcrumbs
        items={[
          { name: 'Matchs', href: '/matchs' },
          { name: `${home.name} – ${away.name}`, href: `/match/${match.slug}` },
        ]}
        real={data.source !== 'demo'}
      />
      <Link href="/matchs" className="text-link">
        <ArrowLeft size={14} /> Tous les matchs
      </Link>
      <section className="card match-hero">
        <div className="match-meta">
          <Link href={competitionSeasonPath(comp, match.season)}>
            <CompetitionBadge competition={comp} size={20} /> {comp.name}
          </Link>{' '}
          {[
            comp.country && countryLabel(comp.country),
            match.season != null && `Saison ${competitionSeason(comp, match.season)}`,
            match.round && roundLabel(match.round),
            date && (confirmedKickoff ? <LocalTime iso={match.kickoff} date /> : date),
          ]
            .filter(Boolean)
            .map((item, index) => (
              <span key={index}> · {item}</span>
            ))}
        </div>
        <h1 className="sr-only">
          {home.name} – {away.name}
        </h1>
        <div className="match-headline">
          <Link href={`/equipe/${home.slug}`}>
            <TeamBadge team={home} size={75} />
            <h2>{home.name}</h2>
            <Form values={homeSummary.form} />
          </Link>
          <div className="score-block">
            <span className={match.status === 'live' ? 'live-label' : 'muted'}>
              {match.status === 'live' ? (
                [liveClock, data.source === 'demo' ? 'Direct simulé' : 'En direct']
                  .filter(Boolean)
                  .join(' · ')
              ) : match.status === 'finished' ? (
                'Terminé'
              ) : match.status === 'postponed' ? (
                'Reporté'
              ) : match.status === 'cancelled' || match.status === 'abandoned' ? (
                match.status === 'abandoned' ? (
                  'Abandonné'
                ) : (
                  'Annulé'
                )
              ) : isAwaitingResult(match) ? (
                'Résultat en attente de confirmation'
              ) : (
                <LocalTime iso={match.kickoff} known={confirmedKickoff} showZone />
              )}
            </span>
            <strong>
              {match.homeScore ?? '–'} <span>:</span> {match.awayScore ?? '–'}
            </strong>
            <FavoriteButton id={`match:${match.id}`} label={`${home.short} – ${away.short}`} />
          </div>
          <Link href={`/equipe/${away.slug}`}>
            <TeamBadge team={away} size={75} />
            <h2>{away.name}</h2>
            <Form values={awaySummary.form} />
          </Link>
        </div>
        {(match.venue || match.referee) && (
          <div className="venue-meta">
            {match.venue && (
              <span>
                <MapPin size={13} aria-hidden="true" /> Stade · {match.venue}
              </span>
            )}
            {match.referee && (
              <span>
                <UserRound size={13} aria-hidden="true" /> Arbitre · {match.referee}
              </span>
            )}
          </div>
        )}
        <nav className="detail-tabs" aria-label="Rubriques du match">
          {tabs.map(([id, label]) => (
            <Link
              key={id}
              href={id === 'apercu' ? `/match/${match.slug}` : `/match/${match.slug}?onglet=${id}`}
              className={tab === id ? 'active' : ''}
              aria-current={tab === id ? 'page' : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </section>
      <div className="match-detail-actions">
        <ShareButton path={`/match/${match.slug}`} title={`${home.name} – ${away.name}`} />
        <Link className="button secondary" href={`/match/${match.slug}/calendrier`} download>
          Ajouter au calendrier
        </Link>
      </div>
      <p className="match-fact-summary">
        {matchFactSummary(match, home.name, away.name, comp.name)}{' '}
        {prediction
          ? data.source === 'demo'
            ? 'Les probabilités illustrent un scénario fictif de démonstration.'
            : predictionArchived
              ? 'Les probabilités ci-dessous sont une estimation archivée avant le coup d’envoi.'
              : 'Les probabilités ci-dessous sont calculées maintenant avec les données disponibles ; ce n’est pas un instantané historique archivé.'
          : 'Aucune probabilité pré-match archivée n’est affichée sans données suffisantes.'}{' '}
        <Link href="/comprendre-probabilites">Comprendre les statistiques et leurs limites</Link>.
      </p>
      {match.source !== 'demo' && (
        <p className="data-note">
          Calendrier / résultats :{' '}
          {match.provenance?.schedule === 'espn' || match.source === 'espn'
            ? 'ESPN'
            : match.provenance?.schedule === 'openfootball' || match.source === 'openfootball'
              ? 'OpenFootball'
              : 'API-Football'}
          .{' '}
          {match.detailSource?.statistics || match.provenance?.details
            ? `Statistiques : ${(match.detailSource?.statistics ?? match.provenance?.details) === 'espn' ? 'ESPN' : (match.detailSource?.statistics ?? match.provenance?.details) === 'fotmob' ? 'FotMob' : (match.detailSource?.statistics ?? match.provenance?.details) === 'statsbomb' ? 'StatsBomb Open Data' : 'API-Football'}.`
            : 'Statistiques avancées indisponibles sans enrichissement.'}
        </p>
      )}
      {detailsObservedAt && data.source !== 'demo' && (
        <p className="data-note">
          Détails actualisés le{' '}
          <time dateTime={detailsObservedAt}>{dayLabel(detailsObservedAt)}</time>
        </p>
      )}
      {live.error && (
        <p className="warning" role="status">
          Actualisation indisponible : les dernières données reçues sont conservées.
        </p>
      )}
      {tab === 'apercu' && (match.status !== 'scheduled' || !prediction) && (
        <MatchOverview data={data} match={match} standings={standings} upcoming={upcoming} />
      )}
      {(tab === 'prediction' || tab === 'apercu') && (
        <div
          className={`detail-columns ${watched.length || reportedInjuries.length ? '' : 'single-column'}`}
        >
          <div>
            <SectionTitle title="La lecture du modèle" eyebrow="PROJECTIONS STATISTIQUES" />
            {prediction ? (
              <>
                <ProbabilitySummary
                  prediction={prediction}
                  home={home}
                  away={away}
                  analysis={analysis}
                  quality={quality}
                  demo={data.source === 'demo'}
                />
                <Link href="/methodologie" className="text-link">
                  Lire la méthodologie et les limites →
                </Link>
              </>
            ) : (
              <div className="card">
                <Empty
                  title="Prédiction non disponible"
                  text={
                    homeSummary.played < 5 || awaySummary.played < 5
                      ? 'Une projection exige au moins cinq résultats antérieurs pour chaque équipe.'
                      : match.status === 'scheduled'
                        ? 'Aucune projection pré-match archivée pour cette rencontre. La publication intervient dans les 21 jours avant le match, si l’heure du coup d’envoi est connue et si l’historique pondéré des deux équipes est suffisant. Cinq résultats bruts ne suffisent pas toujours.'
                        : 'Aucune projection enregistrée avant cette rencontre.'
                  }
                />
              </div>
            )}
          </div>
          {(watched.length > 0 || reportedInjuries.length > 0) && (
            <aside>
              {watched.length > 0 && (
                <>
                  <SectionTitle title="Joueurs à suivre" />
                  <section className="card padded">
                    <p className="data-note">
                      Indice heuristique sur les statistiques disponibles et la part de
                      titularisations. Ce classement n’est pas une probabilité de devenir homme du
                      match.
                    </p>
                    {watched.map(({ player: p, score }, i) => (
                      <Link href={`/joueur/${p.slug}`} className="player-ranking" key={p.id}>
                        <span className="rank-index">{i + 1}</span>
                        <span>
                          <strong>{p.name}</strong>
                          <small>{p.position}</small>
                        </span>
                        <b>
                          {score}
                          <small>/100</small>
                        </b>
                      </Link>
                    ))}
                  </section>
                </>
              )}
              {reportedInjuries.length > 0 && (
                <>
                  <SectionTitle title="Absences signalées" />
                  <section className="card padded">
                    {reportedInjuries.map((i) => (
                      <div className="factor" key={i.id}>
                        <strong>
                          {data.players.find((p) => p.id === i.playerId)?.name ??
                            'Joueur non disponible'}
                        </strong>
                        <p>
                          {i.reason} · {i.status}
                        </p>
                      </div>
                    ))}
                  </section>
                </>
              )}
            </aside>
          )}
        </div>
      )}
      {tab === 'apercu' && match.status === 'scheduled' && prediction && (
        <MatchOverview data={data} match={match} standings={standings} upcoming={upcoming} />
      )}
      {tab === 'prediction' && (
        <details id="prediction-archive" className="card advanced-panel prediction-history">
          <summary>Historique des probabilités</summary>
          <p className="data-note">
            Affichage des 100 snapshots les plus récents au maximum ; les plus anciens peuvent ne
            pas figurer dans cette liste.
          </p>
          {history.length ? (
            <ol>
              {history.map((p) => (
                <li key={p.id}>
                  <span>
                    {dayLabel(p.createdAt)} · {time(p.createdAt)} ·{' '}
                    {p.lineupConfirmed ? 'Compositions disponibles' : 'Avant-match'} · {p.version}
                  </span>
                  <ProbabilityBar {...p} />
                </li>
              ))}
            </ol>
          ) : (
            <p className="data-note">
              Aucun historique de prédictions publiées disponible. Une courbe ne sera affichée qu’à
              partir de véritables instantanés enregistrés avant le match.
            </p>
          )}
        </details>
      )}
      {tab === 'statistiques' && (
        <>
          <SectionTitle title="Le match en chiffres" />
          <MatchStatistics match={match} home={home} away={away} />
          {!hasObservedMatchStats && (
            <>
              <SectionTitle title="Historique disponible avant cette rencontre" />
              <p className="data-note">
                Ces chiffres viennent uniquement des matchs déjà joués avant ce coup d’envoi. Ils
                remplacent les statistiques observées du match lorsque la source ne les fournit pas
                encore.
              </p>
              <div className="metrics three">
                <Metric label={`Matchs · ${home.short}`} value={homeSummary.played} />
                <Metric label={`Buts marqués · ${home.short}`} value={homeSummary.scored} />
                <Metric label={`Buts encaissés · ${home.short}`} value={homeSummary.conceded} />
                <Metric label={`Matchs · ${away.short}`} value={awaySummary.played} />
                <Metric label={`Buts marqués · ${away.short}`} value={awaySummary.scored} />
                <Metric label={`Buts encaissés · ${away.short}`} value={awaySummary.conceded} />
              </div>
            </>
          )}
        </>
      )}
      {tab === 'compositions' && (
        <>
          <SectionTitle title="Compositions des équipes" />
          {match.lineups.length ? (
            <div className="lineup-grid">
              {match.lineups.map((l) => (
                <section key={l.teamId} className="card lineup-card">
                  <div className="section-title">
                    <h2>{data.teams.find((t) => t.id === l.teamId)?.name}</h2>
                    <span className="tag">
                      {[
                        l.formation,
                        data.source === 'demo'
                          ? 'Démonstration'
                          : l.confirmed
                            ? 'Officielle'
                            : 'Non confirmée',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  {l.coach && <p className="data-note">Entraîneur · {l.coach}</p>}
                  {l.starters.length > 0 && (
                    <>
                      <h3>Titulaires</h3>
                      <div className="pitch">
                        <div className="pitch-circle" />
                        {[...new Set(l.starters.map((p) => p.row))]
                          .sort((a, b) => b - a)
                          .map((row) => (
                            <div className="pitch-row" key={row}>
                              {l.starters
                                .filter((p) => p.row === row)
                                .sort((a, b) => a.column - b.column)
                                .map((p) => (
                                  <div key={p.id}>
                                    {data.players.find((player) => player.id === p.id) ? (
                                      <Link
                                        href={`/joueur/${data.players.find((player) => player.id === p.id)!.slug}`}
                                      >
                                        <span>{p.number ?? '–'}</span>
                                        <small>{p.name}</small>
                                      </Link>
                                    ) : (
                                      <>
                                        <span>{p.number ?? '–'}</span>
                                        <small>{p.name}</small>
                                      </>
                                    )}
                                  </div>
                                ))}
                            </div>
                          ))}
                      </div>
                    </>
                  )}
                  {l.substitutes.length > 0 && <h3>Remplaçants</h3>}
                  {l.substitutes.map((p) => (
                    <div className="bench-player" key={p.id}>
                      <span>{p.number ?? '–'}</span>
                      {data.players.find((player) => player.id === p.id) ? (
                        <Link
                          href={`/joueur/${data.players.find((player) => player.id === p.id)!.slug}`}
                        >
                          {p.name}
                        </Link>
                      ) : (
                        p.name
                      )}
                    </div>
                  ))}
                </section>
              ))}
            </div>
          ) : (
            <div className="card">
              <Empty
                text={
                  match.status === 'scheduled'
                    ? 'Aucune composition publiée par la source pour le moment.'
                    : 'Aucune composition transmise par la source pour cette rencontre.'
                }
              />
            </div>
          )}
        </>
      )}
      {tab === 'evenements' && (
        <>
          <SectionTitle title="Le fil de la rencontre" />
          {match.events.length ? (
            <ol
              className="card timeline match-event-list"
              aria-label="Événements par ordre chronologique"
            >
              {[...match.events].sort(compareEventTime).map((e, i) => (
                <li key={i} className="timeline-event">
                  <strong>{eventMinute(e)}′</strong>
                  <span className={`event-symbol event-${e.type}`} aria-hidden="true">
                    {e.type === 'goal'
                      ? '⚽'
                      : e.type === 'penalty-miss'
                        ? '×'
                        : e.type === 'yellow'
                          ? '🟨'
                          : e.type === 'red'
                            ? '🟥'
                            : e.type === 'substitution'
                              ? '↔'
                              : 'VAR'}
                  </span>
                  <div>
                    <small>
                      {e.type === 'goal'
                        ? e.detail?.toLowerCase().includes('penalty')
                          ? 'But sur penalty'
                          : 'But'
                        : e.type === 'penalty-miss'
                          ? 'Penalty manqué'
                          : e.type === 'yellow'
                            ? 'Carton jaune'
                            : e.type === 'red'
                              ? e.detail?.toLowerCase().includes('second yellow')
                                ? 'Deuxième jaune'
                                : 'Carton rouge'
                              : e.type === 'substitution'
                                ? 'Remplacement'
                                : 'VAR'}
                    </small>
                    <b>{e.player}</b>
                    <small>
                      {data.teams.find((t) => t.id === e.teamId)?.name}
                      {e.assist
                        ? ` · ${e.type === 'substitution' ? 'Remplacé par' : 'Passe'} : ${e.assist}`
                        : ''}
                    </small>
                    {e.detail && <small>{e.detail}</small>}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <div className="card">
              <Empty text="Aucun événement disponible pour cette rencontre." />
            </div>
          )}
        </>
      )}
      {tab === 'joueurs' && <PlayerPerformances match={match} data={data} />}{' '}
      {tab === 'h2h' && (
        <>
          <SectionTitle title="Confrontations directes" eyebrow="LES 10 DERNIÈRES DISPONIBLES" />
          <p className="data-note">
            Uniquement les rencontres antérieures à ce match. Le modèle n’ajoute pas de poids
            spécifique aux confrontations directes.
          </p>
          {h2h.length ? (
            <>
              <div className="metrics three">
                <Metric label="Confrontations" value={h2h.length} />
                <Metric
                  label="Total de buts"
                  value={h2hGoals.goals ?? 'Non disponible'}
                  note={`${h2hGoals.matches} score(s) disponible(s) sur ${h2h.length} rencontres`}
                />
                <Metric label="Buts par rencontre" value={number(h2hGoals.average, 2)} />
              </div>
              {h2hResults.length > 0 && (
                <section aria-label="Bilan des scores enregistrés">
                  <p className="data-note">
                    Bilan sur {h2hResults.length} confrontations avec score enregistré. Un score à
                    égalité reste compté comme tel, même si une séance de tirs au but a départagé
                    les équipes.
                  </p>
                  <div className="metrics three">
                    <Metric label={`Victoires · ${home.name}`} value={homeWins} />
                    <Metric label="Scores à égalité" value={draws} />
                    <Metric
                      label={`Victoires · ${away.name}`}
                      value={h2hResults.length - homeWins - draws}
                    />
                  </div>
                </section>
              )}
              {h2hResults.length > 0 && (
                <div className="card padded">
                  <h3>Confrontations par lieu et compétition</h3>
                  <p className="data-note">
                    Lieu d’après l’équipe désignée à domicile, sauf terrain neutre signalé.
                  </p>
                  <dl className="match-form-windows">
                    {venues
                      .filter(({ matches }) => matches.length)
                      .map(({ label, matches }) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>
                            {matches.length} match(s) · {recordedGoals(matches).goals} buts
                          </dd>
                        </div>
                      ))}
                  </dl>
                  <ul>
                    {competitionIds.map((id) => {
                      const competition = data.competitions.find((item) => item.id === id);
                      const count = h2hResults.filter((row) => row.competitionId === id).length;
                      return (
                        <li key={id}>
                          {competition ? (
                            <Link href={`/competition/${competition.slug}`}>
                              {competition.name}
                            </Link>
                          ) : (
                            'Compétition non renseignée'
                          )}
                          {' · '}
                          {count} match(s)
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              <MatchList
                matches={h2h}
                teams={data.teams}
                competitions={data.competitions}
                predictions={{}}
              />
            </>
          ) : (
            <Empty />
          )}
        </>
      )}
    </div>
  );
}
