import { RelatedReading } from '@/components/related-reading';
import { playerBirthDate, playerAge } from '@/lib/factual-dates';
import { playerStructuredData } from '@/lib/sports-structured-data';
import Link from 'next/link';
import { competitionSeason } from '@/lib/competition-season';
import { ProviderImage } from '@/components/provider-image';
import { notFound } from 'next/navigation';
import { getDataset } from '@/services/football';
import { FavoriteButton } from '@/features/favorites';
import { SourceBanner } from '@/components/source-banner';
import { Metric, SectionTitle, TeamBadge } from '@/components/ui';
import { number } from '@/lib/format';
import { playerPerformance } from '@/prediction-engine/player';
import { playerHistory } from '@/services/profile-history';
import { JsonLd } from '@/components/json-ld';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { TrendChart } from '@/components/charts';
import { seoMetadata, playerIndexable } from '@/lib/seo';
import { playerStatGroups } from '@/features/matches/player-performances';
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = await getDataset();
  const p = d.players.find((p) => p.slug === slug);
  if (!p) notFound();
  const birthDate = playerBirthDate(p.birthDate);
  const club = d.teams.find((t) => t.id === p.teamId);
  if (!club) notFound();
  const homonym = d.players.some(
    (other) => other.id !== p.id && other.name === p.name && other.teamId === p.teamId,
  );
  const identity = `${p.name}${club ? ` — ${club.name}` : ''}${homonym ? ` (${p.position}${birthDate ? `, ${birthDate.slice(0, 4)}` : ''})` : ''}`;
  const scope = p.statsScope;
  const league =
    scope?.verified && scope.teamId === club.id
      ? d.competitions.find((c) => c.id === scope.competitionId)
      : undefined;
  const count = p.stats.appearances;
  const details =
    league && scope && count != null && count > 0
      ? `${count} match${count === 1 ? '' : 's'} en ${league.name}, saison ${scope.season}. ${p.stats.minutes != null ? p.stats.minutes + ' minutes de jeu.' : ''}`.trim()
      : 'Consultez les statistiques disponibles et leur périmètre.';
  return seoMetadata(
    `/joueur/${slug}`,
    p.source === 'thesportsdb'
      ? `${identity} — profil joueur`
      : `${identity} — profil et statistiques`,
    p.source === 'thesportsdb'
      ? `Profil communautaire de ${identity} : club et poste indiqués par TheSportsDB. Effectif partiel, sans statistiques individuelles vérifiées.`
      : `${identity} (${p.position}). ${details}`,
    d.source !== 'demo' && playerIndexable(p.stats.appearances),
  );
}
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ match?: string }>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const data = await getDataset();
  const p = data.players.find((p) => p.slug === slug);
  if (!p) notFound();
  const birthDate = playerBirthDate(p.birthDate);
  const fromMatch =
    query.match &&
    data.matches.find(
      (match) =>
        match.slug === query.match &&
        (match.homeId === p.teamId ||
          match.awayId === p.teamId ||
          match.lineups.some((lineup) =>
            [...lineup.starters, ...lineup.substitutes].some((row) => row.id === p.id),
          ) ||
          match.performances?.some((row) => row.playerId === p.id)),
    );
  const history = p.source === 'thesportsdb' ? [] : await playerHistory(p.id, data.updatedAt);
  const matchPerformance = fromMatch
    ? fromMatch.performances?.find((row) => row.playerId === p.id)
    : undefined;
  const t = data.teams.find((t) => t.id === p.teamId);
  if (!t) notFound();
  const score = playerPerformance(p.stats, p.position);
  const mainMetric =
    p.position === 'Gardien'
      ? (['Arrêts', p.stats.saves] as const)
      : p.position === 'Défenseur'
        ? (['Tacles', p.stats.tackles] as const)
        : p.position === 'Milieu'
          ? (['Passes clés', p.stats.keyPasses] as const)
          : (['Buts', p.stats.goals] as const);
  const secondaryMetric =
    p.position === 'Gardien'
      ? (['Buts encaissés', p.stats.conceded] as const)
      : p.position === 'Défenseur'
        ? (['Interceptions', p.stats.interceptions] as const)
        : (['Passes décisives', p.stats.assists] as const);
  const avatar = (
    <span className="profile-avatar" aria-hidden="true">
      {p.name
        .split(' ')
        .map((n) => n[0])
        .slice(0, 2)
        .join('')}
    </span>
  );
  const recent = data.matches
    .flatMap((m) =>
      (m.performances ?? [])
        .filter((r) => r.playerId === p.id)
        .map((r) => ({ match: m, stats: r.stats })),
    )
    .sort((a, b) => a.match.kickoff.localeCompare(b.match.kickoff))
    .slice(-10);
  const age = playerAge(birthDate, data.updatedAt);
  const rows: [string, number | null | undefined][] = [
    ['Matchs', p.stats.appearances],
    ['Titularisations', p.stats.starts],
    ['Minutes', p.stats.minutes],
    ['Buts', p.stats.goals],
    ['Passes décisives', p.stats.assists],
    ['Tirs', p.stats.shots],
    ['Tirs cadrés', p.stats.shotsOnTarget],
    ['xG', p.stats.xg],
    ['xGOT', p.stats.xgot],
    ['xA', p.stats.xa],
    ['Passes', p.stats.passes],
    ['Passes réussies', p.stats.passesCompleted],
    ['Précision des passes (%)', p.stats.passAccuracy],
    ['Passes clés', p.stats.keyPasses],
    ['Dribbles', p.stats.dribbles],
    ['Duels', p.stats.duels],
    ['Tacles', p.stats.tackles],
    ['Interceptions', p.stats.interceptions],
    ['Cartons jaunes', p.stats.yellow],
    ['Cartons rouges', p.stats.red],
  ];
  if (p.position === 'Gardien')
    rows.unshift(['Arrêts', p.stats.saves], ['Buts encaissés', p.stats.conceded]);
  const availableRows = rows.filter(([, value]) => value != null && Number.isFinite(value));
  const unavailableCount = rows.length - availableRows.length;
  return (
    <div className="page">
      {data.source !== 'demo' && p.source !== 'thesportsdb' && (
        <JsonLd value={playerStructuredData(p, t)} />
      )}
      <SourceBanner data={data} />
      {p.source !== 'thesportsdb' && (
        <p className="data-note">
          {p.statsScope?.verified
            ? `Relevé identifié : saison ${p.statsScope.season}, compétition ${data.competitions.find((c) => c.id === p.statsScope!.competitionId)?.name ?? p.statsScope.competitionId}, observé le ${p.statsScope.observedAt.slice(0, 10)}.`
            : 'Le périmètre exact de saison et de compétition de ces compteurs n’est pas confirmé. Ils ne sont pas utilisés dans les classements de compétition.'}
        </p>
      )}
      {fromMatch && (
        <Link className="text-link" href={`/match/${fromMatch.slug}?onglet=joueurs`}>
          ← Retour au match
        </Link>
      )}
      {fromMatch && (
        <section className="card padded" aria-label="Statistiques du joueur dans ce match">
          <h2>Statistiques dans ce match</h2>
          {matchPerformance ? (
            <>
              <p className="data-note">
                {matchPerformance.stats.starts === 1
                  ? 'Titulaire'
                  : matchPerformance.stats.starts === 0
                    ? 'Remplaçant'
                    : 'Rôle non disponible'}
                {' · '}
                Données de cette rencontre, distinctes du relevé saisonnier.
              </p>
              <div className="metrics three">
                {playerStatGroups
                  .flatMap((group) => group.fields)
                  .filter(({ key }) => matchPerformance.stats[key] != null)
                  .map(({ key, label, digits }) => (
                    <Metric
                      key={key}
                      label={label}
                      value={number(matchPerformance.stats[key], digits)}
                    />
                  ))}
              </div>
            </>
          ) : (
            <p className="data-note">
              Aucune statistique individuelle transmise pour cette rencontre. La présence d’un
              profil dans l’effectif ne confirme pas sa participation.
            </p>
          )}
        </section>
      )}
      {p.source === 'espn' && (
        <p className="data-note">
          Effectif et statistiques de saison fournis par ESPN. Les valeurs absentes restent
          indisponibles ; l’effectif du club ne confirme pas la participation à une rencontre.
        </p>
      )}
      {p.source === 'thesportsdb' && (
        <p className="data-note">
          Profil issu du catalogue communautaire TheSportsDB, synchronisé le{' '}
          {new Intl.DateTimeFormat('fr-FR', {
            dateStyle: 'short',
            timeZone: 'Europe/Paris',
          }).format(new Date(p.updatedAt ?? data.updatedAt))}
          . L’effectif affiché est partiel et les statistiques individuelles ne sont pas fournies
          par cette source.
        </p>
      )}
      <Breadcrumbs
        items={[
          { name: 'Joueurs', href: '/joueurs' },
          { name: p.name, href: `/joueur/${p.slug}` },
        ]}
        real={data.source !== 'demo'}
      />
      <div className="card profile-header player-header">
        {p.photo ? (
          <ProviderImage
            key={p.photo}
            src={p.photo}
            alt={`Portrait de ${p.name}`}
            size={90}
            fallback={avatar}
            eager
          />
        ) : (
          <span className="profile-avatar">
            {p.name
              .split(' ')
              .map((n) => n[0])
              .slice(0, 2)
              .join('')}
          </span>
        )}
        <div>
          <span className="eyebrow">
            {p.position} · N° {p.number ?? '–'}
          </span>
          <h1>{p.name}</h1>
          <p>
            {age !== undefined ? `${age} ans` : 'Âge non disponible'} ·{' '}
            {p.nationality ?? 'Nationalité non disponible'}
          </p>
          <Link className="table-team" href={`/equipe/${t.slug}`}>
            <TeamBadge team={t} size={23} />
            {t.name}
          </Link>
        </div>
        <FavoriteButton id={`player:${p.id}`} label={p.name} />
      </div>
      {p.photoSource && p.photoLicenseUrl && (
        <p className="player-photo-credit">
          Photo :{' '}
          <a href={p.photoSource} target="_blank" rel="noopener noreferrer">
            {p.photoCredit}
          </a>
          {' · '}
          <a href={p.photoLicenseUrl} target="_blank" rel="noopener noreferrer">
            {p.photoLicense}
          </a>
          {' · '}Wikimedia Commons
        </p>
      )}
      {p.source === 'thesportsdb' ? (
        <>
          <div className="metrics">
            <Metric label="Poste" value={p.position} />
            {p.number !== null && <Metric label="Numéro" value={p.number} />}
            {p.height && <Metric label="Taille" value={p.height} />}
            {p.foot && <Metric label="Pied préféré" value={p.foot} />}
          </div>
          <section className="card padded player-known-facts">
            <h2>Profil du joueur</h2>
            {birthDate && (
              <p>
                Né le{' '}
                {new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' }).format(
                  new Date(birthDate),
                )}
                .
              </p>
            )}
            <p>
              Le club, le poste et les informations ci-dessus proviennent du catalogue
              communautaire. Les statistiques individuelles de la saison ne sont pas disponibles
              dans cette source ; elles ne sont donc pas remplacées par des estimations.
            </p>
            <Link href={`/comparateur/joueurs?a=${p.id}`} className="button">
              Comparer ce joueur
            </Link>
          </section>
        </>
      ) : (
        <>
          <div className="metrics">
            <Metric label="Minutes jouées" value={number(p.stats.minutes)} />
            <Metric label={mainMetric[0]} value={number(mainMetric[1])} />
            <Metric label={secondaryMetric[0]} value={number(secondaryMetric[1])} />
            <Metric
              label="Indice de performance calculé"
              value={score === null ? 'Données insuffisantes' : `${score}/100`}
              note="Heuristique adaptée au poste"
            />
          </div>
          <div className="detail-columns">
            <div>
              <SectionTitle title="La forme match après match" />
              <section className="card padded">
                {recent.some((r) => r.stats.rating !== null) ? (
                  <TrendChart
                    label="Notes du fournisseur · rencontres disponibles"
                    values={recent
                      .filter((r) => r.stats.rating !== null)
                      .map((r) => ({
                        label: r.match.kickoff.slice(5, 10),
                        value: r.stats.rating!,
                      }))}
                  />
                ) : (
                  <p className="data-note">Aucune série de notes individuelles disponible.</p>
                )}
                {recent.map((r) => (
                  <Link
                    className="squad-row"
                    href={`/match/${r.match.slug}?onglet=joueurs`}
                    key={r.match.id}
                  >
                    <span>{r.match.kickoff.slice(0, 10)}</span>
                    <span>{r.stats.minutes ?? '–'} min</span>
                    <strong>{number(r.stats.rating, 1)}</strong>
                  </Link>
                ))}
              </section>
              <SectionTitle title="Statistiques disponibles" />
              <div
                className="card data-table"
                tabIndex={0}
                role="region"
                aria-label="Tableau de statistiques"
              >
                <table>
                  <thead>
                    <tr>
                      <th>Indicateur</th>
                      <th>Valeur</th>
                    </tr>
                  </thead>
                  <tbody>
                    {availableRows.map(([label, v]) => (
                      <tr key={label}>
                        <th>{label}</th>
                        <td>{number(v, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {unavailableCount > 0 && (
                <p className="data-note">
                  {unavailableCount} indicateur{unavailableCount > 1 ? 's' : ''} non transmis par la
                  source {unavailableCount > 1 ? 'sont regroupés' : 'est regroupé'} ici plutôt que
                  remplacé{unavailableCount > 1 ? 's' : ''} par zéro.
                </p>
              )}
              <SectionTitle title="Historique saison par saison" />
              {history.length > 0 && (
                <div
                  className="card data-table"
                  tabIndex={0}
                  role="region"
                  aria-label="Historique saisonnier"
                >
                  <table>
                    <thead>
                      <tr>
                        <th>Saison</th>
                        <th>Compétition</th>
                        <th>Matchs</th>
                        <th>Minutes</th>
                        <th>Buts</th>
                        <th>Passes D.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((h) => (
                        <tr key={`${h.competition}-${h.season}`}>
                          <th>{competitionSeason({ name: h.competition }, h.season)}</th>
                          <td>{h.competition}</td>
                          <td>{number(h.stats.appearances)}</td>
                          <td>{number(h.stats.minutes)}</td>
                          <td>{number(h.stats.goals)}</td>
                          <td>{number(h.stats.assists)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="card padded data-note">
                {history.length
                  ? 'Dernier relevé disponible pour chaque saison et compétition synchronisée.'
                  : 'Historique non disponible. Les statistiques affichées décrivent uniquement le dernier relevé du fournisseur ou le scénario de démonstration.'}
              </p>
            </div>
            <aside>
              <SectionTitle title="Profil" />
              <section className="card padded">
                <div className="factor">
                  <strong>Taille</strong>
                  <p>{p.height ?? 'Non disponible'}</p>
                </div>
                <div className="factor">
                  <strong>Pied préféré</strong>
                  <p>{p.foot ?? 'Non disponible'}</p>
                </div>
                <div className="factor">
                  <strong>Note moyenne de la source</strong>
                  <p>{number(p.stats.rating, 2)}</p>
                </div>
                <p className="data-note">
                  L’indice de performance est un calcul Proba Match, distinct de la note du
                  fournisseur. Il décrit les observations disponibles ; il ne prédit pas une
                  performance future.
                </p>
                <Link href={`/comparateur/joueurs?a=${p.id}`} className="button full-width">
                  Comparer ce joueur
                </Link>
              </section>
            </aside>
          </div>
        </>
      )}
      <RelatedReading kind="player" />
    </div>
  );
}
