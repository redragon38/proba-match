import type { Competition, Dataset, Match } from '@/types/football';
import { validResult } from '@/prediction-engine/availability';
import { derivedStandings } from './derived-standings';

// Public presentation only. Never infer a missing season or amend a provider's points.
export function tableCoverage(
  data: Dataset,
  c: Competition,
  season = c.season,
  now = Date.now(),
  subset?: Match[],
) {
  const rows = (subset ?? data.matches).filter(
    (m) =>
      m.competitionId === c.id &&
      (m.season ?? c.season) === season &&
      m.countsForStandings !== false,
  );
  const seen = new Set<string>();
  const fixtures = new Set<string>();
  let missing = 0,
    ambiguous = 0,
    results = 0;
  for (const m of rows) {
    const at = Date.parse(m.kickoff);
    const key = JSON.stringify([m.homeId, m.awayId, at]);
    if (m.season == null || !Number.isFinite(at) || seen.has(m.id) || fixtures.has(key))
      ambiguous++;
    seen.add(m.id);
    fixtures.add(key);
    if (validResult(m)) {
      results++;
      if (at > now) ambiguous++;
    } else if (
      m.status === 'finished' ||
      (['scheduled', 'live'].includes(m.status) &&
        now - at > (m.kickoffKnown === false ? 24 : 6) * 3600000)
    )
      missing++;
  }
  const current = season === c.season;
  const stored = current ? (data.standings[c.id] ?? []) : [];
  const expected = current ? derivedStandings(rows, c.id, 'general') : [];
  const byTeam = new Map(expected.map((r) => [r.teamId, r]));
  const mismatch =
    current &&
    (stored.length !== expected.length ||
      new Set(stored.map((r) => r.teamId)).size !== stored.length ||
      stored.some((r) => {
        const e = byTeam.get(r.teamId);
        return (
          !e ||
          (['played', 'won', 'drawn', 'lost', 'scored', 'conceded'] as const).some(
            (k) => r[k] !== e[k],
          ) ||
          (data.source === 'openfootball' && (r.points !== e.points || r.position !== e.position))
        );
      }));
  const blocked =
    data.source !== 'demo' && (!results || !!ambiguous || !!missing || mismatch || !!data.degraded);
  const reasons = [
    !results && 'aucun score exploitable',
    ambiguous && 'saison ou rencontre ambiguë',
    missing && 'résultats manquants',
    mismatch && 'tableau et résultats discordants',
    data.degraded && 'source dégradée',
  ].filter(Boolean);
  const note =
    data.source === 'demo'
      ? 'Démonstration'
      : results +
        ' résultats sur ' +
        rows.length +
        ' rencontres répertoriées, calendrier à venir inclus. ' +
        (blocked
          ? 'Rang non confirmé : ' + reasons.join(', ') + '.'
          : 'Rang indicatif sur les seuls matchs disponibles. Couverture du calendrier non vérifiée, classement non officiel.');
  return { blocked, note, results, missing, ambiguous, mismatch };
}
