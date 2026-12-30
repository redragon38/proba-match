// node scripts/bench-sitemap.mjs from the project root with npm ci and the baseline in Git.
// Executes both sitemap() handlers in separate Node processes, with the dataset module stubbed.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { relative } from 'node:path';
const baseline = '351200093e50f40f3f3ebf1dccbd955ffb32c6ff';
const [mode, size] = process.argv.slice(2);
const require = createRequire(import.meta.url);
if (!mode) {
  for (const count of [7596, 20000]) {
    const groups = { before: [], after: [] };
    for (let i = 0; i < 3; i++) {
      for (const key of i % 2 ? ['after', 'before'] : ['before', 'after']) {
        const raw = execFileSync(process.execPath, [
          '--expose-gc',
          fileURLToPath(import.meta.url),
          key,
          String(count),
        ]);
        groups[key].push(JSON.parse(raw.toString()));
      }
    }
    const reference = groups.before[0];
    for (const [key, rows] of Object.entries(groups)) {
      for (const row of rows) assert.equal(row.digest, reference.digest);
      const median = (field) => rows.map((r) => r[field]).sort((a, b) => a - b)[1];
      console.log(
        JSON.stringify({
          key,
          count,
          urls: reference.urls,
          digest: reference.digest,
          ms: median('ms'),
          peakRSSKiB: median('peakRSSKiB'),
          heapDeltaKiB: median('heapDeltaKiB'),
        }),
      );
    }
  }
} else {
  assert(['before', 'after'].includes(mode) && ['7596', '20000'].includes(size));
  process.env.DATABASE_URL = 'fixture-only';
  process.env.NEXT_PUBLIC_SITE_URL = 'https://proba-match.com';
  process.env.APP_ENV = 'production';
  process.env.VERCEL_ENV = 'production';
  let calls = 0;
  const built = await require('esbuild').build({
    entryPoints: ['src/app/sitemap.ts'],
    platform: 'node',
    format: 'cjs',
    bundle: true,
    write: false,
    plugins: [
      {
        name: 'offline',
        setup(build) {
          build.onResolve({ filter: /^@\/services\/football$/ }, () => ({
            path: 'dataset',
            namespace: 'mock',
          }));
          build.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
            contents: 'export const getDataset=globalThis.sample',
          }));
          if (mode === 'before')
            build.onLoad({ filter: /\.(ts|json)$/ }, ({ path }) => {
              const name = relative(process.cwd(), path);
              assert(!name.startsWith('..'));
              return {
                contents: execFileSync('git', ['show', baseline + ':' + name]),
                loader: name.endsWith('.ts') ? 'ts' : 'json',
              };
            });
        },
      },
    ],
  });
  const count = Number(size);
  const make = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const dataset = {
    source: 'openfootball',
    players: [],
    teams: make(400, (i) => ({ id: 't' + i, slug: 'team-' + i })),
    competitions: make(20, (i) => ({ id: 'c' + i, slug: 'league-' + i })),
    matches: make(count, (i) => ({
      id: String(i),
      slug: 'fixture-' + i,
      homeId: 't' + (i % 400),
      awayId: 't' + ((i + 20) % 400),
      competitionId: 'c' + (i % 20),
      status: 'finished',
      homeScore: i % 4,
      awayScore: 1,
      kickoff: new Date(Date.UTC(2024, 0, 1) + 3600000 * i).toISOString(),
      resultObservedAt:
        i % 9 ? new Date(Date.UTC(2024, 0, 1) + 3600000 * (i + 2)).toISOString() : undefined,
      events: [{}],
      statistics: [],
      lineups: [],
    })),
  };
  globalThis.sample = async () => {
    calls++;
    return dataset;
  };
  const bundle = { exports: {} };
  new Function('module', 'exports', 'require', built.outputFiles[0].text)(
    bundle,
    bundle.exports,
    require,
  );
  global.gc();
  const heap = process.memoryUsage().heapUsed;
  const start = performance.now();
  const result = await bundle.exports.default();
  const ms = performance.now() - start;
  const heapDeltaKiB = Math.round((process.memoryUsage().heapUsed - heap) / 1024);
  const peakRSSKiB = process.resourceUsage().maxRSS;
  assert.equal(calls, 1);
  assert.equal(result.filter((r) => r.url.includes('/match/')).length, count);
  assert.equal(result.filter((r) => r.url.includes('/guides-football/')).length, 161);
  const digest = createHash('sha256').update(JSON.stringify(result)).digest('hex');
  console.log(JSON.stringify({ digest, urls: result.length, ms, heapDeltaKiB, peakRSSKiB }));
}
