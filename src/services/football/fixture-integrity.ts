import type { Match } from '@/types/football';

// Both sides must already use local IDs. Reject the scope rather than publish a partial table.
export function assertFixture(previous: Match | undefined, next: Match, seen?: Set<string>) {
  if (
    !next.id ||
    !next.homeId ||
    !next.awayId ||
    next.homeId === next.awayId ||
    !Number.isFinite(Date.parse(next.kickoff)) ||
    seen?.has(next.id) ||
    (previous &&
      (['id', 'competitionId', 'homeId', 'awayId'] as const).some(
        (k) => previous[k] !== next[k],
      )) ||
    (previous?.season != null && next.season !== previous.season)
  )
    throw new Error('FIXTURE_IDENTITY_CONFLICT');
  seen?.add(next.id);
}

export function fixtureFields(previous: Match | undefined, next: Match, lockTime = false) {
  assertFixture(previous, next);
  const keep =
    previous &&
    (lockTime ||
      (next.status === 'scheduled' &&
        previous.status === 'scheduled' &&
        previous.kickoffKnown === true &&
        next.kickoffKnown === false));
  const schedule = keep ? previous : next;
  const sameAppointment =
    previous &&
    Date.parse(previous.kickoff) === Date.parse(schedule.kickoff) &&
    !['postponed', 'cancelled', 'abandoned'].includes(next.status) &&
    !['postponed', 'cancelled', 'abandoned'].includes(previous.status);
  // Do not backdate evidence for legacy fields. A new observation is not a provider revision date.
  const evidence: NonNullable<Match['fixtureEvidence']> = {};
  const observed = { source: next.source, observedAt: next.updatedAt };
  evidence.kickoff = keep ? previous.fixtureEvidence?.kickoff : observed;
  const metadata = (key: 'venue' | 'referee') => {
    if (next[key]?.trim() && (!keep || Date.parse(next.kickoff) === Date.parse(schedule.kickoff))) {
      evidence[key] = observed;
      return next[key]?.trim();
    }
    if (sameAppointment) {
      evidence[key] = previous.fixtureEvidence?.[key];
      return previous[key];
    }
    return undefined;
  };
  const fields = {
    kickoff: schedule.kickoff,
    kickoffKnown: schedule.kickoffKnown,
    sourceDate: schedule.sourceDate,
    venue: metadata('venue'),
    referee: metadata('referee'),
    fixtureEvidence: evidence,
    provenance: {
      schedule: schedule.provenance?.schedule ?? schedule.source,
      details: next.provenance?.details,
    },
  };
  return fields;
}

export function secondaryScope(local: Match, remote: Match, externalLeague: string) {
  return (
    remote.competitionId === externalLeague &&
    local.season != null &&
    remote.season === local.season &&
    Number.isFinite(Date.parse(remote.kickoff))
  );
}
