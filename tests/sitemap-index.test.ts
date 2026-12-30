import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Dataset, Match } from '@/types/football';
import { createDemoDataset } from '@/services/football/providers/mock';
import { entityContentModifiedAt, indexContentDates, sitemapDate } from '@/lib/sitemap-lastmod';
import { editorialReviewDate } from '@/lib/editorial';
import { footballGuidePath, footballGuides, footballGuidesPath } from '@/lib/football-guides';
import { absoluteUrl, editorialPaths, indexablePaths } from '@/lib/seo';
import sitemap from '@/app/sitemap';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/services/football', () => ({ getDataset: read }));

beforeEach(() => {
  read.mockReset();
  vi.stubEnv('DATABASE_URL', 'fixture-only');
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('APP_ENV', 'production');
});
afterEach(() => vi.unstubAllEnvs());

function fixture(): Dataset {
  const d = createDemoDataset(new Date('2026-09-11T12:00:00Z'));
  d.source = 'openfootball';
  return d;
}

function checkAll(data: Dataset) {
  const dates = indexContentDates(data);
  for (const path of new Set([
    ...indexablePaths(data),
    ...data.matches.map((m) => '/match/' + m.slug),
    ...data.teams.map((t) => '/equipe/' + t.slug),
    ...data.competitions.map((c) => '/competition/' + c.slug),
    '/match/missing',
    '/competition/missing',
    '/equipe/missing',
    '/joueur/missing',
  ])) {
    expect(dates.get(path), path).toBe(entityContentModifiedAt(path, data));
  }
}

it('preserves first slug even when undated, identity aliases and stable offset ties', () => {
  const d = fixture();
  const team = d.teams[0],
    comp = d.competitions[0];
  d.teams = [{ ...team, id: 'empty' }, team, { ...team, slug: 'alias' }];
  d.competitions = [{ ...comp, id: 'empty' }, comp, { ...comp, slug: 'alias' }];
  const m: Match = {
    ...d.matches[0],
    competitionId: comp.id,
    homeId: team.id,
    awayId: 'other',
    status: 'finished',
    homeScore: 2,
    awayScore: 0,
    detailObservedAt: undefined,
    resultObservedAt: '2026-02-30',
  };
  const first = '2026-12-30T01:00+01:00';
  d.matches = [
    m,
    { ...m, resultObservedAt: first },
    { ...m, slug: 'later', homeId: 'other', awayId: team.id, resultObservedAt: '2026-12-30' },
  ];
  const dates = indexContentDates(d);
  expect(dates.get('/match/' + m.slug)).toBeUndefined();
  expect(dates.get('/equipe/' + team.slug)).toBeUndefined();
  expect(dates.get('/competition/' + comp.slug)).toBeUndefined();
  expect(dates.get('/equipe/alias')).toBe(first);
  expect(dates.get('/competition/alias')).toBe(first);
  checkAll(d);
  d.matches.reverse();
  checkAll(d);
});

it('matches the scalar reference across all paths and every visibility mask', () => {
  const d = fixture();
  const dates = [
    undefined,
    '',
    '2026-02-29',
    'invalid',
    '2026-10-10T23:22',
    '2026-01-01T24:00Z',
    '2024-02-29',
    '2026-12-30T00:00:00.123Z',
    '2026-12-30T02:00+02:00',
    '2026-12-29T19:00:00-05:00',
  ];
  d.matches = Array.from({ length: 32 * dates.length }, (_, i): Match => {
    const base = d.matches[i % d.matches.length];
    const mask = Math.floor(i / dates.length);
    return {
      ...base,
      slug: 'm-' + i,
      status: mask & 16 ? 'finished' : 'scheduled',
      homeScore: 1,
      awayScore: 0,
      resultObservedAt: dates[i % dates.length],
      events: mask & 1 ? ([{}] as Match['events']) : [],
      lineups: mask & 2 ? ([{}] as Match['lineups']) : [],
      statistics: mask & 4 ? [{ label: 'Tirs', home: 4, away: 1 }] : [],
      performances: mask & 8 ? ([{}] as Match['performances']) : [],
      detailObservedAt: {
        events: dates[(i + 1) % dates.length],
        lineups: dates[(i + 2) % dates.length],
        statistics: dates[(i + 3) % dates.length],
        performances: dates[(i + 4) % dates.length],
      },
    };
  });
  checkAll(d);
});

it('preserves ordered sitemap entries and optional lastModified across requests', async () => {
  const d = fixture();
  read.mockResolvedValue(d);
  const guides = new Map(
    footballGuides.map((g) => [footballGuidePath(g.slug), g.updatedAt ?? g.publishedAt]),
  );
  expect(guides.size).toBeGreaterThanOrEqual(161);
  for (const value of ['2026-12-29', '2026-12-30T01:00+01:00']) {
    d.matches = d.matches.map((m) => ({
      ...m,
      status: 'finished',
      homeScore: 1,
      awayScore: 0,
      resultObservedAt: value,
    }));
    const expected = indexablePaths(d).map((path) => {
      const date = editorialPaths.includes(path)
        ? path === footballGuidesPath
          ? undefined
          : sitemapDate(guides.has(path) ? guides.get(path) : editorialReviewDate(path))
        : entityContentModifiedAt(path, d);
      return { url: absoluteUrl(path), ...(date ? { lastModified: date } : {}) };
    });
    const rows = await sitemap();
    expect(rows).toStrictEqual(expected);
    expect(rows.filter((r) => r.url.includes('/guides-football/'))).toHaveLength(guides.size);
  }
  expect(read).toHaveBeenCalledTimes(2);
});

it('keeps preview, static, demo and empty-dataset behavior', async () => {
  vi.stubEnv('APP_ENV', 'preview');
  expect(await sitemap()).toStrictEqual([]);
  vi.stubEnv('APP_ENV', 'production');
  vi.stubEnv('DATABASE_URL', '');
  const rows = await sitemap();
  expect(rows.map((r) => r.url)).toEqual(editorialPaths.map(absoluteUrl));
  expect(read).not.toHaveBeenCalled();
  vi.stubEnv('DATABASE_URL', 'fixture-only');
  const d = fixture();
  for (const data of [
    { ...d, source: 'demo' },
    { ...d, teams: [], matches: [] },
  ]) {
    read.mockResolvedValue(data);
    expect(JSON.stringify(await sitemap())).toEqual(JSON.stringify(rows));
  }
});
