import { matchPageStructuredData } from '@/lib/sports-structured-data';
import { notFound, permanentRedirect } from 'next/navigation';
import { absoluteUrl, seoMetadata, matchIndexable } from '@/lib/seo';
import { matchDetailDataset } from '@/services/football/read-model';
import { getDataset } from '@/services/football';
import {
  computeDisplayPrediction,
  getPredictionHistory,
  getPredictions,
} from '@/services/predictions';
import { MatchDetail } from '@/features/matches/match-detail';
import { informationQuality, predictionInsights } from '@/prediction-engine/insights';
import { JsonLd } from '@/components/json-ld';
import { derivedStandings } from '@/services/derived-standings';
import { matchDateKey } from '@/lib/match-date';
import { isUpcoming } from '@/services/football/match-selection';
import { matchDateLabel, matchSeoCopy } from '@/lib/match-facts';
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getDataset();
  const m = data.matches.find((m) => m.slug === id || m.id === id);
  if (
    !m ||
    !data.teams.some((team) => team.id === m.homeId) ||
    !data.teams.some((team) => team.id === m.awayId) ||
    !data.competitions.some((competition) => competition.id === m.competitionId)
  ) notFound();
  const prediction = (await getPredictions(data, new Set([m.id]), false))[m.id];
  const copy = matchSeoCopy(m, data, Boolean(prediction));
  const path = `/match/${m.slug}`;
  const metadata = seoMetadata(
    path,
    copy.title,
    copy.description,
    data.source !== 'demo' && matchIndexable(m, data),
  );
  const image = {
    url: absoluteUrl(`${path}/opengraph-image`),
    alt: 'Fiche de match — Proba Match',
  };
  return {
    ...metadata,
    openGraph: { ...metadata.openGraph, images: [{ ...image, width: 1200, height: 630 }] },
    twitter: { ...metadata.twitter, images: [image] },
  };
}
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ onglet?: string }>;
}) {
  const [{ id }, q, data] = await Promise.all([params, searchParams, getDataset()]);
  const m = data.matches.find((m) => m.id === id || m.slug === id);
  if (
    !m ||
    !data.teams.some((team) => team.id === m.homeId) ||
    !data.teams.some((team) => team.id === m.awayId) ||
    !data.competitions.some((competition) => competition.id === m.competitionId)
  ) notFound();
  const allowed = [
    'apercu',
    'prediction',
    'statistiques',
    'compositions',
    'evenements',
    'h2h',
    'joueurs',
  ];
  const tab = q.onglet && allowed.includes(q.onglet) ? q.onglet : 'apercu';
  const canonicalPath = `/match/${m.slug}`;
  if (id !== m.slug || (q.onglet !== undefined && tab === 'apercu')) {
    permanentRedirect(tab === 'apercu' ? canonicalPath : `${canonicalPath}?onglet=${tab}`);
  }
  const cutoff = Date.parse(m.kickoff);
  const standings =
    tab === 'apercu' && m.countsForStandings === true && m.season != null
      ? derivedStandings(
          data.matches.filter(
            (row) =>
              row.countsForStandings === true &&
              row.competitionId === m.competitionId &&
              row.season === m.season &&
              Date.parse(row.kickoff) < cutoff,
          ),
          m.competitionId,
          'general',
          m.season,
        ).filter((row) => row.teamId === m.homeId || row.teamId === m.awayId)
      : [];
  const calendarOrder = (row: typeof m) =>
    matchDateKey(row) + (row.kickoffKnown === false ? '' : new Date(row.kickoff).toISOString());
  const upcoming =
    tab === 'apercu'
      ? [m.homeId, m.awayId].flatMap((teamId) => {
          const next = data.matches
            .filter(
              (row) =>
                row.id !== m.id &&
                (row.homeId === teamId || row.awayId === teamId) &&
                isUpcoming(row) &&
                Boolean(matchDateLabel(row)) &&
                (row.kickoffKnown === false || Number.isFinite(Date.parse(row.kickoff))) &&
                (row.kickoffKnown === false || m.kickoffKnown === false
                  ? Boolean(matchDateLabel(m)) && matchDateKey(row) > matchDateKey(m)
                  : Date.parse(row.kickoff) > cutoff),
            )
            .sort((a, b) => calendarOrder(a).localeCompare(calendarOrder(b)))[0];
          if (!next) return [];
          const home = data.teams.find((team) => team.id === next.homeId);
          const away = data.teams.find((team) => team.id === next.awayId);
          return home && away
            ? [
                {
                  slug: next.slug,
                  order: calendarOrder(next),
                  label: `${home.name} – ${away.name}`,
                  date: matchDateLabel(next),
                },
              ]
            : [];
        })
      : [];
  const structured = data.source !== 'demo' ? matchPageStructuredData(m, data) : null;

  // Most match tabs only need the latest forecast. Loading an entire prediction
  // history (whose DB records contain immutable model inputs) made unrelated tabs
  // compete for CPU and memory during concurrent SSR requests.
  const [latest, history] = await Promise.all([
    // A match page must remain useful even when the background publication job
    // missed one fixture: compute this single missing forecast from the scoped
    // dataset instead of silently rendering an empty prediction panel.
    getPredictions(data, new Set([m.id]), true),
    tab === 'prediction' ? getPredictionHistory(m.id, data.source) : Promise.resolve([]),
  ]);
  const archivedPrediction = history.at(-1);
  const storedPrediction = archivedPrediction ?? latest[m.id];
  // Production forecasts are prepared by the isolated prediction job. Computing
  // one synchronously scans the historical corpus and can block all public SSR
  // requests when several uncached match pages arrive together.
  const prediction =
    storedPrediction ?? (data.source === 'demo' ? computeDisplayPrediction(m, data) : undefined);
  return (
    <>
      {structured && <JsonLd value={structured} />}
      <MatchDetail
        data={matchDetailDataset(data, m)}
        match={m}
        history={history}
        prediction={prediction}
        predictionArchived={Boolean(storedPrediction)}
        analysis={prediction ? predictionInsights(prediction) : undefined}
        quality={prediction ? informationQuality(prediction, data.degraded) : undefined}
        tab={tab}
        standings={standings}
        upcoming={[...new Map(upcoming.map((row) => [row.slug, row])).values()]
          .sort((a, b) => a.order.localeCompare(b.order))
          .map(({ slug, label, date }) => ({ slug, label, date }))}
      />
    </>
  );
}
