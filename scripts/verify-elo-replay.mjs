// Extract the unchanged reference engine beside this checkout before running.
import assert from 'node:assert/strict';
import { eloHistory as old } from '../../src/prediction-engine/elo.ts';
import { eloHistory as next } from '../src/prediction-engine/elo.ts';
import { PredictionEngine as Previous } from '../../src/prediction-engine/index.ts';
import { PredictionEngine } from '../src/prediction-engine/index.ts';
const at = (i) => new Date(Date.UTC(2026, 0, 1) + 3600000 * i).toISOString();
const fixture = (i, k, t) => ({
  id: String(10000 + i),
  competitionId: 'lab',
  homeId: 'a',
  awayId: 'b',
  status: 'finished',
  resultPeriod: 'regulation',
  source: 'api-football',
  kickoff: at(k),
  resultObservedAt: at(t),
  homeScore: i % 3,
  awayScore: i % 4,
  lineups: [],
  statistics: [],
  events: [],
});
const target = {
  ...fixture(99999, 2000, 2100),
  status: 'scheduled',
  homeScore: null,
  awayScore: null,
};
const cutoff = at(1900);
let count = 0;
function compare(rows, limit = cutoff) {
  const a = old(rows, limit),
    b = next(rows, limit);
  assert.deepEqual([...b.ratings], [...a.ratings]);
  assert.deepEqual(b.history, a.history);
  count++;
}
let n = 7;
const random = (max) => (n = (n * 16807) % 2147483647) % max;
for (let run = 0; run < 100; run++) {
  const rows = Array.from({ length: 48 }, (_, i) => {
    const k = random(28),
      t = k + 1 + random(18),
      m = fixture(i, k, t);
    m.homeId = 'h' + random(4);
    m.awayId = 'v' + random(4);
    if (i % 5 === 0)
      m.resultRevisions = [
        { observedAt: at(t) },
        { observedAt: at(t + 2), status: i % 10 ? 'finished' : 'abandoned', homeScore: 3 },
      ];
    return m;
  });
  for (const t of [10, 18, 25, 49]) compare(rows, at(t));
}
for (const mode of ['ordered', 'late', 'reverse']) {
  const rows = Array.from({ length: 800 }, (_, i) =>
    fixture(i, mode === 'reverse' ? 799 - i : i, mode === 'late' ? 1700 - i : 1600),
  );
  compare(rows);
  for (const method of ['predict', 'predictReconstructed']) {
    const expected = new Previous()[method](target, rows, cutoff);
    assert.ok(expected);
    assert.deepEqual(new PredictionEngine()[method](target, rows, cutoff), expected);
  }
  const times = [[], []];
  for (const i of [0, 1, 1, 0, 0, 1]) {
    const t = performance.now();
    [old, next][i](rows, cutoff);
    times[i].push(Number((performance.now() - t).toFixed(2)));
  }
  console.log(mode, times);
}
console.log('PASS', count, process.resourceUsage().maxRSS);
