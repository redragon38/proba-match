import type { Match } from '@/types/football';
import { validResult } from '@/prediction-engine/availability';

// Input is already scoped by competition. Count listed records, never infer league size.
export function observedCoverage(matches: Match[], season: number, now = Date.now()) {
  const totals = {
    listed: 0,
    undatedSeason: 0,
    final: 0,
    missing: 0,
    future: 0,
    pending: 0,
    live: 0,
    other: 0,
    venue: 0,
    referee: 0,
    stampedVenue: 0,
    stampedReferee: 0,
  };
  const sources = new Set<string>();
  let lastResult = 0,
    lastMetadata = 0;
  for (const m of matches) {
    if (m.season == null) {
      totals.undatedSeason++;
      continue;
    }
    if (m.season !== season) continue;
    totals.listed++;
    sources.add(m.source);
    const start = Date.parse(m.kickoff);
    if (m.status === 'finished') {
      if (validResult(m) && start <= now) {
        totals.final++;
        const received = Date.parse(m.resultObservedAt ?? '');
        if (received > start && received <= now) lastResult = Math.max(lastResult, received);
      } else totals.missing++;
    } else if (m.status === 'live') totals.live++;
    else if (m.status === 'scheduled') {
      if (m.liveUnconfirmed || !Number.isFinite(start)) totals.pending++;
      else if (m.kickoffKnown === false) {
        const date = m.sourceDate;
        if (
          date &&
          /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          date > new Date(now).toISOString().slice(0, 10)
        )
          totals.future++;
        else totals.pending++;
      } else if (start > now) totals.future++;
      else totals.pending++;
    } else totals.other++;
    for (const key of ['venue', 'referee'] as const) {
      if (!m[key]?.trim()) continue;
      totals[key]++;
      const proof = m.fixtureEvidence?.[key];
      const received = Date.parse(proof?.observedAt ?? '');
      if (proof && received > 0 && received <= now) {
        totals[key === 'venue' ? 'stampedVenue' : 'stampedReferee']++;
        lastMetadata = Math.max(lastMetadata, received);
        sources.add(proof.source);
      }
    }
  }
  return {
    ...totals,
    sources: [...sources].sort(),
    lastResult: lastResult || null,
    lastMetadata: lastMetadata || null,
  };
}
