import 'server-only';
import { db } from '@/database/client';
import type { Dataset, EvaluatedPrediction, Prediction, Match } from '@/types/football';
import { regulationResult } from '@/prediction-engine/result-period';

// Project evidence in PostgreSQL. Never send training matches or team rosters to the web process.
export interface ArchiveRow {
  id: string;
  matchId: string;
  versionId: string;
  createdAt: Date;
  cutoff: Date;
  prediction: Prediction;
  linked: boolean;
  current: Pick<
    Match,
    | 'id'
    | 'homeId'
    | 'awayId'
    | 'competitionId'
    | 'season'
    | 'kickoff'
    | 'status'
    | 'resultPeriod'
    | 'homeScore'
    | 'awayScore'
    | 'scoreBreakdown'
  >;
  target: Pick<
    Match,
    'id' | 'kickoff' | 'homeId' | 'awayId' | 'season' | 'competitionId' | 'status' | 'kickoffKnown'
  > | null;
  mode: string | null;
  model: string | null;
  cutoffEvidence: string | null;
}
async function readInitial() {
  return db.$queryRaw<ArchiveRow[]>`
 SELECT p."id",p."matchId",p."versionId", p."createdAt" AT TIME ZONE 'UTC' AS "createdAt", p."cutoff" AT TIME ZONE 'UTC' AS "cutoff",
   p.payload - 'inputArchive' AS prediction,
   r.id IS NOT NULL AS linked,
   jsonb_build_object('id',m.id,'homeId',m."homeId",'awayId',m."awayId",'kickoff',m."kickoff" AT TIME ZONE 'UTC',
    'competitionId',s."competitionId",'season',s.year,'status',m.status,'resultPeriod',m.payload->'resultPeriod',
    'homeScore',m."homeScore",'awayScore',m."awayScore",'scoreBreakdown',m.payload->'scoreBreakdown') AS "current",
   (p.payload #> '{inputArchive,target}') - ARRAY['events','lineups','statistics','performances','resultRevisions']::text[] AS target,
   p.payload #>> '{inputArchive,availabilityMode}' AS mode,
   p.payload #>> '{inputArchive,modelVersion}' AS model,
   p.payload #>> '{inputArchive,cutoff}' AS "cutoffEvidence"
 FROM "Prediction" p JOIN "Match" m ON m.id=p."matchId" JOIN "Season" s ON s.id=m."seasonId" LEFT JOIN "PredictionResult" r ON r."predictionId"=p.id
 WHERE p.kind='initial' ORDER BY p."createdAt" DESC,p.id
 `;
}

export function reconcileArchives(data: Dataset, records: ArchiveRow[], now = Date.now()) {
  const index = new Map<string, Match | null>();
  for (const m of data.matches) index.set(m.id, index.has(m.id) ? null : m);
  const rows: EvaluatedPrediction[] = [];
  const counts = {
    total: records.length,
    missingEvidence: 0,
    reconstructed: 0,
    identity: 0,
    invalidTime: 0,
    unconfirmed: 0,
    unlinked: 0,
  };
  const groups = new Map<
    string,
    {
      competition: string;
      season: number;
      initial: number;
      evaluated: number;
      latest: number | null;
    }
  >();
  const names = new Map((data.competitions ?? []).map((c) => [c.id, c.name]));
  for (const r of records) {
    const key = JSON.stringify([r.current.competitionId, r.current.season]);
    const group = groups.get(key) ?? {
      competition: names.get(r.current.competitionId) ?? 'Compétition non identifiée',
      season: r.current.season!,
      initial: 0,
      evaluated: 0,
      latest: null,
    };
    groups.set(key, group);
    group.initial++;
    const at = r.createdAt.getTime();
    if (at > 0 && at <= now) group.latest = Math.max(group.latest ?? 0, at);
    const p = r.prediction,
      t = r.target,
      m = index.get(r.matchId);
    if (r.mode === 'reconstructed') {
      counts.reconstructed++;
      continue;
    }
    if (!p || !t || r.mode !== 'observed' || !r.model || !r.cutoffEvidence) {
      counts.missingEvidence++;
      continue;
    }
    if (
      !m ||
      r.current.id !== m.id ||
      r.current.homeId !== m.homeId ||
      r.current.awayId !== m.awayId ||
      r.current.season !== m.season ||
      r.current.competitionId !== m.competitionId ||
      m.id !== p.matchId ||
      p.id !== r.id ||
      p.version !== r.versionId ||
      r.model !== p.version ||
      m.homeId === m.awayId ||
      t.id !== m.id ||
      t.homeId !== m.homeId ||
      t.awayId !== m.awayId ||
      t.competitionId !== m.competitionId ||
      m.season == null ||
      m.season !== t.season
    ) {
      counts.identity++;
      continue;
    }
    const kickoff = Date.parse(m.kickoff),
      cutoff = r.cutoff.getTime(),
      created = r.createdAt.getTime();
    if (
      t.status !== 'scheduled' ||
      t.kickoffKnown === false ||
      m.kickoffKnown === false ||
      !(
        Date.parse(r.current.kickoff) === kickoff &&
        Date.parse(t.kickoff) === kickoff &&
        cutoff <= created &&
        created < kickoff &&
        Date.parse(r.cutoffEvidence) === cutoff &&
        Date.parse(p.cutoff) === cutoff &&
        Date.parse(p.createdAt) === cutoff
      )
    ) {
      counts.invalidTime++;
      continue;
    }
    const result = regulationResult(m);
    const latest = regulationResult({ ...m, ...r.current });
    if (
      !result ||
      !latest ||
      result.homeScore !== latest.homeScore ||
      result.awayScore !== latest.awayScore ||
      !(kickoff < now) ||
      m.source === 'demo'
    ) {
      counts.unconfirmed++;
      continue;
    }
    if (!r.linked) {
      counts.unlinked++;
      continue;
    }
    if (
      ![p.home, p.draw, p.away].every((x) => Number.isFinite(x) && x >= 0 && x <= 1) ||
      Math.abs(p.home + p.draw + p.away - 1) > 0.00001
    ) {
      counts.missingEvidence++;
      continue;
    }
    group.evaluated++;
    rows.push({
      prediction: p,
      homeScore: result.homeScore!,
      awayScore: result.awayScore!,
      competitionId: m.competitionId,
      kickoff: m.kickoff,
    });
  }
  return { state: 'available' as const, rows, counts, groups: [...groups.values()] };
}
export async function archiveReport(data: Dataset, read = readInitial) {
  if (!process.env.DATABASE_URL) return { state: 'unconfigured' as const };
  if (!data.updatedAt || !data.matches.length) return { state: 'catalogue' as const };
  try {
    return reconcileArchives(data, await read());
  } catch {
    return { state: 'unavailable' as const };
  }
}
