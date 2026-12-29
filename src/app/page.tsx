import { displayResult } from '@/lib/display-results';
import { footballGuides, footballGuidePath } from '@/lib/football-guides';
import { publicMetadata } from '@/lib/seo';
import Link from 'next/link';
import { HomeAbout } from '@/features/matches/home-about';
import { HomeHeading } from '@/features/matches/home-heading';
import { SourceBanner } from '@/components/source-banner';
import { JsonLd } from '@/components/json-ld';
import { absoluteUrl } from '@/lib/seo';
export const metadata = publicMetadata('/');
import { Dashboard } from '@/features/matches/dashboard';
import { getDataset } from '@/services/football';
import { getPredictions } from '@/services/predictions';
import { dashboardDataset } from '@/services/football/read-model';
import { closestMatchDate, upcomingSelection } from '@/services/football/match-selection';
import { HomeInsights } from '@/features/matches/home-insights';
import { publicPredictionIds } from '@/services/prediction-visibility';
export const dynamic = 'force-dynamic';
function LatestArticles() {
  const latest = footballGuides
    .flatMap((g) => (g.publishedAt ? [{ ...g, publishedAt: g.publishedAt }] : []))
    .reverse()
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .slice(0, 5);
  return (
    <section className="card padded" aria-labelledby="recent-articles">
      <h2 id="recent-articles">Derniers articles de football</h2>
      <ul>
        {latest.map((g) => (
          <li key={g.slug}>
            <Link className="text-link" prefetch={false} href={footballGuidePath(g.slug)}>
              {g.title}
            </Link>
            {' · '}
            <time dateTime={g.publishedAt}>{g.publishedAt.split('-').reverse().join('/')}</time>
          </li>
        ))}
      </ul>
      <Link className="text-link" href="/guides-football">
        Tous les articles de football
      </Link>
    </section>
  );
}
export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; statut?: string }>;
}) {
  const query = await searchParams;
  const data = await getDataset();
  const pageData = (
    <JsonLd
      value={{
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': absoluteUrl('/#webpage'),
        url: absoluteUrl('/'),
        name: 'Scores, calendrier et analyses football | Proba Match',
        inLanguage: 'fr',
        isPartOf: { '@id': absoluteUrl('/#website') },
        about: { '@id': absoluteUrl('/#organization') },
      }}
    />
  );
  if (!data.matches.length)
    return (
      <div className="page">
        {pageData}
        <HomeHeading />
        <SourceBanner data={data} />
        <section className="card padded">
          <h2>Les rencontres ne sont pas disponibles pour le moment</h2>
          <p>
            Retrouvez ici les résultats et les probabilités lorsque des données vérifiées seront
            disponibles. En attendant, découvrez comment lire nos estimations.
          </p>
          <Link className="button" href="/comprendre-probabilites">
            Lire le guide →
          </Link>
          <p>
            <Link className="text-link" href="/sources-donnees">
              Sources et couverture des données
            </Link>
          </p>
        </section>
        <HomeAbout />
        <LatestArticles />
      </div>
    );
  const date =
    query.date &&
    /^\d{4}-\d{2}-\d{2}$/.test(query.date) &&
    Number.isFinite(new Date(query.date).getTime())
      ? query.date
      : closestMatchDate(
          { ...data, matches: data.matches.map((m) => displayResult(m, data)) },
          query.statut,
        );
  const upcomingMatches = upcomingSelection(data);
  const view = dashboardDataset(data, date, upcomingMatches);
  const now = Date.parse(data.updatedAt);
  const completedByTeam = new Map<string, number>();
  for (const match of data.matches) {
    if (match.status !== 'finished' || Date.parse(match.kickoff) >= now) continue;
    completedByTeam.set(match.homeId, (completedByTeam.get(match.homeId) ?? 0) + 1);
    completedByTeam.set(match.awayId, (completedByTeam.get(match.awayId) ?? 0) + 1);
  }
  const hasModelHistory = (match: (typeof data.matches)[number]) =>
    [match.homeId, match.awayId].every((teamId) => (completedByTeam.get(teamId) ?? 0) >= 5);
  // Request every archived forecast shown by the dashboard so a match has the
  // same public prediction here and in the complete calendar.
  // Keep archived forecasts visible while a delayed provider still reports the
  // fixture as scheduled. Other pages select predictions by match identity too;
  // filtering here by the wall clock caused the same match to disagree by page.
  const dashboardIds = publicPredictionIds(view.matches);
  const insightMatches = upcomingSelection(data, now, 48).filter(hasModelHistory).slice(0, 6);
  const visibleIds = new Set([...dashboardIds, ...insightMatches.map((match) => match.id)]);
  const predictions = await getPredictions(data, visibleIds, false);
  const dashboardPredictions = Object.fromEntries(
    Object.entries(predictions).filter(([id]) => visibleIds.has(id)),
  );
  return (
    <>
      {pageData}
      <Dashboard
        key={`${date}-${query.statut}`}
        data={view}
        predictions={dashboardPredictions}
        initialDate={date}
        automaticDate={!query.date}
        initialStatus={query.statut}
        upcomingMatches={upcomingMatches}
      />
      <HomeInsights data={data} predictions={predictions} />
      <div className="page">
        <LatestArticles />
      </div>
    </>
  );
}
