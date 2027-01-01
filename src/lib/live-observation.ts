import type { Match, Dataset } from '@/types/football';

// Display horizon only. Never advance this clock on a catalogue read or heartbeat.
export const liveHorizonMs = 5 * 60000;
export function publicLive(m: Match, now: number): Match {
  if (m.status !== 'live' || m.source === 'demo') return m;
  const received = Date.parse(m.liveObservedAt ?? ''),
    start = Date.parse(m.kickoff);
  if (
    m.kickoffKnown !== false &&
    start <= received &&
    received <= now &&
    now - received <= liveHorizonMs &&
    now - start <= 3 * 3600000 &&
    [m.homeScore, m.awayScore].every((n) => n !== null && Number.isSafeInteger(n) && n >= 0)
  )
    return m;
  // Use the existing pending-result presentation, never persist this view.
  return {
    ...m,
    status: 'scheduled',
    liveUnconfirmed: true,
    minute: null,
    extra: null,
    phase: undefined,
    homeScore: null,
    awayScore: null,
    events: [],
    statistics: [],
    performances: [],
    scoreBreakdown: undefined,
  };
}
export function publicLiveDataset(data: Dataset, now = Date.now()) {
  if (!data.matches.some((m) => m.status === 'live' && publicLive(m, now) !== m)) return data;
  return {
    ...data,
    matches: data.matches.map((m) => publicLive(m, now)),
    degraded: true,
    warning: [
      data.warning,
      'Direct non confirmé : les scores sans observation récente sont masqués.',
    ]
      .filter(Boolean)
      .join(' '),
  };
}
