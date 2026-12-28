import { catalogueQuery, type QueryValue } from '@/lib/catalogue-query';
import { Catalog } from '@/features/profiles/catalog';
import { getDataset } from '@/services/football';
import { catalogueMetadata } from '@/lib/seo';
import { cataloguePage } from '@/services/seo';
import { normalizeSearch, tolerantNameMatch } from '@/services/search-index';
type Props = { searchParams: Promise<{ page?: QueryValue; q?: QueryValue }> };
const filtered = (data: Awaited<ReturnType<typeof getDataset>>, q = '') => {
  const term = normalizeSearch(q.slice(0, 100));
  return term
    ? data.players.filter((r) => tolerantNameMatch(normalizeSearch(r.name), term))
    : data.players;
};
export async function generateMetadata({ searchParams }: Props) {
  const [data, rawQuery] = await Promise.all([getDataset(), searchParams]);
  const query = catalogueQuery(rawQuery);
  const count = filtered(data, query.q).length;
  const page = cataloguePage(query.page, count);
  return catalogueMetadata('/joueurs', count, page, data.source !== 'demo', query.q);
}
export default async function Page({ searchParams }: Props) {
  const [data, rawQuery] = await Promise.all([getDataset(), searchParams]);
  const query = catalogueQuery(rawQuery);
  const rows = filtered(data, query.q);
  const page = cataloguePage(query.page, rows.length);
  const players = rows.slice((page - 1) * 24, page * 24);
  const ids = new Set(players.map((p) => p.teamId));
  const display = {
    ...data,
    players,
    teams: data.teams.filter((t) => ids.has(t.id)),
    matches: [],
    injuries: [],
    standings: {},
    competitions: [],
  };
  return (
    <Catalog
      key={`${page}:${query.q ?? ''}`}
      data={display}
      total={rows.length}
      initialSearch={query.q?.slice(0, 100) ?? ''}
      kind="players"
      initialPage={page}
    />
  );
}
