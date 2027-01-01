import { createElement } from 'react';
import { it, expect } from 'vitest';
import { createDemoDataset } from '@/services/football/providers/mock';
import { derivedStandings } from '@/services/derived-standings';
import { tableCoverage } from '@/services/table-coverage';
import { standingsView } from '@/services/football/read-model';
import { competitionView } from '@/services/competition-view';
import { renderToStaticMarkup } from 'react-dom/server';
import { StandingTable } from '@/features/profiles/standing-table';
const now = Date.parse('2027-01-01T12:00:00Z');
function setup() {
  const d = createDemoDataset(new Date(now));
  d.source = 'openfootball';
  const c = d.competitions[0];
  const sample = d.matches[0];
  d.matches = Array.from({ length: 18 }, (_, i) => ({
    ...sample,
    competitionId: c.id,
    season: c.season,
    id: String(i),
    homeId: 't' + i,
    awayId: 't' + ((i + 1) % 18),
    kickoff: new Date(now - (i + 1) * 86400000).toISOString(),
    status: 'finished' as const,
    homeScore: 1,
    awayScore: 0,
    countsForStandings: true,
  }));
  d.standings[c.id] = derivedStandings(d.matches, c.id, 'general');
  return { d, c };
}
it('suppresses a cached 17th place instead of claiming an unsupported 2nd', () => {
  const { d, c } = setup();
  const rows = d.standings[c.id];
  expect(tableCoverage(d, c, c.season, now).blocked).toBe(false);
  const club = rows[1];
  club.position = 17;
  const check = tableCoverage(d, c, c.season, now);
  expect(check.mismatch).toBe(true);
  expect(competitionView(d, c).coverage.blocked).toBe(true);
  expect(standingsView(d).coverage[c.id + ':' + c.season].blocked).toBe(true);
  const render = (hideRank: boolean) =>
    renderToStaticMarkup(createElement(StandingTable, { rows: [club], teams: [], hideRank }));
  expect(render(false)).toContain('>17<');
  expect(render(check.blocked)).not.toContain('>17<');
  expect(club.position).toBe(17);
});
it('detects an incomplete import batch without mixing seasons or excluded rounds', () => {
  const { d, c } = setup();
  const first = d.matches[0];
  d.matches.push(
    { ...first, id: 'other', season: c.season - 1 },
    { ...first, id: 'cup', countsForStandings: false },
  );
  expect(tableCoverage(d, c, c.season, now).blocked).toBe(false);
  d.standings[c.id] = derivedStandings(d.matches.slice(1, 18), c.id, 'general');
  expect(tableCoverage(d, c, c.season, now).mismatch).toBe(true);
});
it('counts missing, uncertain and duplicate results separately from future or postponed fixtures', () => {
  const { d, c } = setup();
  const m = d.matches[0];
  const pending = {
    ...m,
    id: 'pending',
    status: 'scheduled' as const,
    kickoff: new Date(now + 3600000).toISOString(),
  };
  d.matches.push(pending);
  expect(tableCoverage(d, c, c.season, now).blocked).toBe(false);
  expect(tableCoverage(d, c, c.season, now + 8 * 3600000).missing).toBe(1);
  d.matches.pop();
  d.matches.push({ ...pending, status: 'postponed' });
  expect(tableCoverage(d, c, c.season, now + 8 * 3600000).blocked).toBe(false);
  d.matches.push({ ...m, id: 'copy' });
  expect(tableCoverage(d, c, c.season, now).ambiguous).toBe(1);
  d.matches.pop();
  m.season = undefined;
  expect(tableCoverage(d, c, c.season, now).blocked).toBe(true);
});
