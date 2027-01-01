import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { verifyAdminSession } from '@/lib/auth';
export const metadata = {
  title: 'Performance du modèle — Administration',
  robots: { index: false, follow: false },
};
import { getDataset } from '@/services/football';
import { archiveReport } from '@/services/archive-report';
import { ArchivePanel } from '@/features/performance/archive-panel';
import { walkForwardBacktest } from '@/prediction-engine/backtest';
import { Performance } from '@/features/performance/performance';
import { cache } from '@/services/cache';
import { MODEL_VERSION } from '@/prediction-engine';
export default async function Page() {
  if (!verifyAdminSession((await cookies()).get('ms-admin')?.value)) redirect('/admin');
  const data = await getDataset();
  const demo = data.source === 'demo';
  if (!demo) return <ArchivePanel data={data} report={await archiveReport(data)} />;
  const rows = await cache.get(
    `backtest:${MODEL_VERSION}:${data.updatedAt.slice(0, 10)}`,
    async () => walkForwardBacktest(data.matches),
    3_600_000,
  );
  const evaluated = new Set(rows.map((row) => row.prediction.matchId));
  return (
    <Performance
      data={{
        ...data,
        players: [],
        injuries: [],
        standings: {},
        matches: data.matches.filter((m) => evaluated.has(m.id)),
      }}
      rows={rows}
      demo={demo}
    />
  );
}
