import { displayResult } from '@/lib/display-results';
import Link from 'next/link';
import { redirect, notFound } from 'next/navigation';
import { publicMetadata, catalogueMetadata, catalogueSize } from '@/lib/seo';
import { Dashboard } from '@/features/matches/dashboard';
import { getDataset } from '@/services/football';
import { getPredictions } from '@/services/predictions';
import { dateKey } from '@/lib/format';
import { dashboardDataset } from '@/services/football/read-model';
import {
  matchSelection,
  matchSummary,
  upcomingSelection,
  type MatchQuery,
} from '@/services/football/match-selection';
import { Empty } from '@/components/ui';
function plain(q: MatchQuery) {
  return Object.keys(q).every((k) => k === 'page');
}
export async function generateMetadata({ searchParams }: { searchParams: Promise<MatchQuery> }) {
  const q = await searchParams;
  if (!plain(q) || !q.page || q.page === '1') return publicMetadata('/matchs');
  const data = await getDataset();
  return catalogueMetadata('/matchs', data.matches.length, Number(q.page), data.source !== 'demo');
}
export const dynamic = 'force-dynamic';
export default async function Matches({ searchParams }: { searchParams: Promise<MatchQuery> }) {
  const q = await searchParams;
  if (q.statut === 'favorites') redirect('/favoris');
  const data = await getDataset();
  if (
    plain(q) &&
    q.page !== undefined &&
    (typeof q.page !== 'string' ||
      !/^[1-9]\d*$/.test(q.page) ||
      Number(q.page) > Math.max(1, Math.ceil(data.matches.length / catalogueSize)))
  )
    notFound();
  let selection;
  try {
    const rows = data.matches.map((m) => displayResult(m, data));
    const originals = new Map(
      rows.flatMap((row, i) =>
        row.editorialSource ? [[row.id, matchSummary(data.matches[i])] as const] : [],
      ),
    );
    const selected = matchSelection({ ...data, matches: rows }, q);
    selection = { ...selected, matches: selected.matches.map((m) => originals.get(m.id) ?? m) };
  } catch {
    return (
      <div className="page">
        <h1>Tous les matchs</h1>
        <Empty text="Filtres invalides. Revenez au calendrier pour choisir une autre sélection." />
        <Link href="/matchs">Revenir aux matchs</Link>
      </div>
    );
  }
  const view = {
    ...dashboardDataset(data, dateKey(), selection.matches),
    matches: selection.matches,
  };
  return (
    <Dashboard
      key={JSON.stringify(q)}
      full
      data={view}
      predictions={await getPredictions(view, undefined, false)}
      initialDate={q.date || dateKey()}
      initialStatus={selection.status}
      pagination={{ total: selection.total, page: selection.page, pages: selection.pages }}
      upcomingMatches={upcomingSelection(data)}
    />
  );
}
