import { it, expect, vi, afterEach } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('server-only', () => ({}));
import { reconcileArchives, archiveReport, type ArchiveRow } from '@/services/archive-report';
import { ArchivePanel } from '@/features/performance/archive-panel';
import { createDemoDataset } from '@/services/football/providers/mock';
import type { Match, Prediction } from '@/types/football';
const now = Date.parse('2027-01-01T20:00Z');
const data = createDemoDataset(new Date(now));
data.source = 'openfootball';
const m: Match = {
  ...data.matches[0],
  season: 2026,
  source: 'openfootball',
  status: 'finished',
  kickoffKnown: true,
  kickoff: '2027-01-01T15:00:00Z',
  resultPeriod: 'regulation',
  homeScore: 1,
  awayScore: 0,
  scoreBreakdown: undefined,
};
data.matches = [m];
const cutoff = '2027-01-01T12:00:00Z';
const row: ArchiveRow = {
  id: 'p',
  matchId: m.id,
  versionId: 'v',
  model: 'v',
  createdAt: new Date(cutoff),
  cutoff: new Date(cutoff),
  cutoffEvidence: cutoff,
  mode: 'observed',
  linked: true,
  target: { ...m, status: 'scheduled' },
  current: m,
  prediction: {
    id: 'p',
    matchId: m.id,
    version: 'v',
    createdAt: cutoff,
    cutoff,
    home: 0.4,
    away: 0.4,
    draw: 0.2,
  } as Prediction,
};
afterEach(() => vi.unstubAllEnvs());
it('only evaluates observed, linked, timely archives with matching identity and regulation result', () => {
  const report = reconcileArchives(
    data,
    [
      row,
      { ...row, mode: 'reconstructed' },
      { ...row, target: null },
      { ...row, current: { ...m, homeId: 'other' } },
      { ...row, linked: false },
      { ...row, createdAt: new Date(m.kickoff) },
      { ...row, current: { ...m, homeScore: 3 } },
    ],
    now,
  );
  expect(report.rows).toHaveLength(1);
  expect(report.groups).toMatchObject([
    { season: 2026, initial: 7, evaluated: 1, latest: Date.parse(m.kickoff) },
  ]);
  expect(report.counts).toEqual({
    total: 7,
    reconstructed: 1,
    missingEvidence: 1,
    identity: 1,
    unlinked: 1,
    invalidTime: 1,
    unconfirmed: 1,
  });
  expect(
    reconcileArchives({ ...data, matches: [{ ...m, resultPeriod: 'extra-time' }] }, [row], now)
      .rows,
  ).toEqual([]);
  expect(reconcileArchives({ ...data, matches: [m, m] }, [row], now).counts.identity).toBe(1);
});
it('renders unknown on read failure without a zero, a secret or a fake count', async () => {
  vi.stubEnv('DATABASE_URL', 'fixture-only');
  const report = await archiveReport(data, async () => {
    throw Error('private-marker');
  });
  const html = renderToStaticMarkup(
    createElement(ArchivePanel, { data, report, publicReport: true }),
  );
  expect(html).toContain('inconnu');
  expect(html).not.toMatch(/private-marker|0 prédictions/);
  expect(await archiveReport(data, async () => [])).toMatchObject({
    state: 'available',
    counts: { total: 0 },
  });
  expect(await archiveReport({ ...data, matches: [] }, async () => [])).toMatchObject({
    state: 'catalogue',
  });
  vi.stubEnv('DATABASE_URL', '');
  expect(await archiveReport(data)).toMatchObject({ state: 'unconfigured' });
});
