import { competitionSeason } from '@/lib/competition-season';
import { competitionQuery, competitionAliasTarget, type QueryValue } from '@/lib/catalogue-query';
import { notFound, permanentRedirect } from 'next/navigation';
import { seoMetadata } from '@/lib/seo';
import { competitionView } from '@/services/competition-view';
import { getDataset } from '@/services/football';
import { CompetitionProfile } from '@/features/profiles/competition-profile';
import { getPredictions } from '@/services/predictions';
import { JsonLd } from '@/components/json-ld';
import { competitionStructuredData } from '@/lib/sports-structured-data';
const aliases: Record<string, string> = {
  'ligue-1': '61',
  'premier-league': '39',
  'la-liga': '140',
  'serie-a': '135',
  bundesliga: '78',
  'ligue-des-champions': '2',
};
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ saison?: QueryValue; statut?: QueryValue }>;
}) {
  const { slug } = await params;
  const d = await getDataset();
  const c = d.competitions.find((c) => c.slug === slug || c.id === aliases[slug]);
  if (!c) notFound();
  const query = competitionQuery(await searchParams);
  const requested = Number(query.saison);
  const season =
    requested === c.season ||
    d.matches.some((m) => m.competitionId === c.id && m.season === requested)
      ? requested
      : c.season;
  const label = competitionSeason(c, season);
  const fixtures = d.matches.filter(
    (m) => m.competitionId === c.id && (m.season ?? c.season) === season,
  );
  const table = season === c.season ? Boolean(d.standings[c.id]?.length) : false;
  const offer = table ? 'classement et calendrier' : 'calendrier et résultats';
  return seoMetadata(
    `/competition/${c.slug}`,
    `${c.name} — saison ${label}, ${offer}`,
    `Saison ${label} de ${c.name} : ${fixtures.length ? fixtures.length + ' rencontre' + (fixtures.length === 1 ? '' : 's') + ' au calendrier.' : 'Aucune rencontre disponible pour cette saison.'} Couverture partielle possible.`,
    d.source !== 'demo' && !query.saison && d.matches.some((m) => m.competitionId === c.id),
  );
}
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ saison?: QueryValue; statut?: QueryValue }>;
}) {
  const { slug } = await params;
  const data = await getDataset();
  const c = data.competitions.find((c) => c.slug === slug || c.id === aliases[slug]);
  if (!c) notFound();
  const query = competitionQuery(await searchParams);
  if (slug !== c.slug) permanentRedirect(competitionAliasTarget(c.slug, query));
  const view = competitionView(data, c, query);
  return (
    <>
      {data.source !== 'demo' && <JsonLd value={competitionStructuredData(c)} />}
      <CompetitionProfile
        view={view}
        predictions={await getPredictions(
          data,
          new Set(view.matches.map((match) => match.id)),
          false,
        )}
      />
    </>
  );
}
