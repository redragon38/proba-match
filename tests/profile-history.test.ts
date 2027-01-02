import { expect, it } from 'vitest';
import { createDemoDataset } from '@/services/football/providers/mock';
import { teamMetricSummary, teamSummary } from '@/services/statistics';
import { upcomingTeamMatches } from '@/services/football/match-selection';
import { profileHistory, teamDataset } from '@/services/football/read-model';

it('keeps complete display history, venue metrics, cards, H2H and unmodified detailed fixtures', () => {
  const now = new Date('2026-12-15T11:00Z');
  const data = createDemoDataset(now);
  const first = data.matches[0];
  const original = structuredClone(data);
  const cutoff = now.toISOString();
  for (const ids of [[first.homeId], [first.homeId, first.awayId]]) {
    const full = teamDataset(data, ids);
    const view = profileHistory(data, ids);
    const visible = (m: typeof first) => {
      const row = { ...m, lineups: [] };
      delete row.resultRevisions;
      delete row.performances;
      delete row.fixtureEvidence;
      delete row.detailPresence;
      delete row.detailSource;
      delete row.detailObservedAt;
      return row;
    };
    expect(view.matches).toEqual(full.matches.map(visible));
    for (const id of ids) {
      for (const venue of ['all', 'home', 'away'] as const) {
        const a = teamSummary(full, id, cutoff, venue);
        const b = teamSummary(view, id, cutoff, venue);
        expect(b).toEqual({ ...a, matches: a.matches.map(visible) });
        for (const key of ['Possession', 'Tirs', 'Tirs cadrés'])
          expect(teamMetricSummary(view, id, key, venue, cutoff)).toEqual(
            teamMetricSummary(full, id, key, venue, cutoff),
          );
      }
      expect(upcomingTeamMatches(view, id)).toEqual(upcomingTeamMatches(full, id).map(visible));
    }
    for (const m of view.matches) {
      for (const id of [m.homeId, m.awayId])
        expect(view.teams.find((t) => t.id === id)).toEqual(full.teams.find((t) => t.id === id));
      expect(view.competitions.find((c) => c.id === m.competitionId)).toEqual(
        full.competitions.find((c) => c.id === m.competitionId),
      );
    }
  }
  expect(data).toEqual(original);
});

it('retains every historical row and its statistics while leaving source evidence intact', () => {
  const data = createDemoDataset(new Date('2026-12-15T11:00Z'));
  const match = data.matches[0];
  const stamp = match.kickoff;
  const proof = { venue: { source: 'espn' as const, observedAt: stamp } };
  const example = {
    ...match,
    fixtureEvidence: proof,
    detailSource: { statistics: 'espn' as const },
    detailPresence: { statistics: true },
    detailObservedAt: { statistics: stamp },
  };
  data.matches = Array.from({ length: 7650 }, (_, i) => ({
    ...example,
    id: String(i),
    lineups: [],
    performances: undefined,
    resultRevisions: undefined,
  }));
  for (const ids of [[match.homeId], [match.homeId, match.awayId]]) {
    const after = profileHistory(data, ids).matches;
    expect(after.map((m) => m.id)).toEqual(data.matches.map((m) => m.id));
    expect(
      after.every(
        (m) =>
          m.statistics === example.statistics && m.events === example.events && m.kickoff === stamp,
      ),
    ).toBe(true);
    expect(
      after.every(
        (m) => !m.fixtureEvidence && !m.detailPresence && !m.detailSource && !m.detailObservedAt,
      ),
    ).toBe(true);
    expect(
      data.matches.every(
        (m) => m.fixtureEvidence === proof && m.detailObservedAt?.statistics === stamp,
      ),
    ).toBe(true);
  }
});
