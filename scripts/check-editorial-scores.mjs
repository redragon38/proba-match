// Run from project root with Node, React, React DOM and esbuild. No database or network.
import { createRequire } from 'node:module';
const localRequire = createRequire(import.meta.url);
const es = localRequire('esbuild'),
  React = localRequire('react'),
  assert = localRequire('node:assert/strict'),
  render = localRequire('react-dom/server').renderToStaticMarkup;
(async () => {
  const built = await es.build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `export * from './src/app/match/[id]/page';
export {default as page} from './src/app/match/[id]/page';
export * from './src/features/matches/match-list';
export * from './src/lib/display-results';
export * from './src/services/football/match-selection';
export * from './src/features/matches/dashboard';
export {default as calendar} from './src/app/matchs/page';
`,
    },
    write: false,
    platform: 'node',
    bundle: true,
    external: ['react', 'react/*'],
    jsx: 'automatic',
    plugins: [
      {
        name: 'fixture',
        setup(b) {
          b.onResolve({ filter: /.*/ }, (a) => {
            if (
              !a.importer ||
              /^react(\/|$)|dashboard$|match-detail$|match-list$|match-selection$|match-facts$|display-results$|format$|availability$|result-period$|factual-dates$|sports-structured-data$|\/page$/.test(
                a.path,
              )
            )
              return;
            return { path: a.path, namespace: 'mock' };
          });
          b.onLoad({ filter: /.*/, namespace: 'mock' }, (a) =>
            a.path === 'next/link'
              ? { contents: "module.exports='a'" }
              : {
                  contents: `module.exports=new Proxy({...Object.fromEntries("PageShortcuts ArrowRight CalendarDays ChevronLeft SlidersHorizontal Star TrendingUp Zap HomeHeading Breadcrumbs FavoriteButton JsonLd LocalTime ChevronRight ArrowLeft MapPin UserRound MatchOverview MatchStatistics PlayerPerformances ProbabilitySummary RelatedReading ShareButton SourceBanner CompetitionBadge Empty ProbabilityCompact TeamBadge Form Metric ProbabilityBar SectionTitle useRouter recordedGoals".split(" ").map(k=>[k,()=>null])),__esModule:true,default:'a',useLive:matches=>({matches}),dashboardDataset:d=>d,useTimeZone:()=>'Europe/Paris',useSearchParams:()=>new URLSearchParams(),useFavorites:()=>({values:[]}),teamSummary:()=>({}),getDataset:()=>global.d,teamDataset:d=>d,getPredictions:d=>{if(d.matches.some(m=>m.editorialSource))throw Error('leak');return {}},absoluteUrl:p=>'https://proba-match.com'+p,matchIndexable:()=>true,seoMetadata:(path,title,description)=>({path,title,description})},{get:(o,k)=>o[k]??(()=>null)})`,
                },
          );
        },
      },
    ],
  });
  const wrapper = { exports: {} };
  localRequire('node:vm').compileFunction(built.outputFiles[0].text, ['module', 'require'])(
    wrapper,
    localRequire,
  );
  const f = wrapper.exports;
  Date.now = () => Date.parse('2026-12-29T12:00Z');
  assert.deepEqual(
    f.evidence.map((row) => row.slice(4, 6)),
    [
      [1, 3],
      [2, 0],
      [1, 1],
    ],
  );
  for (const [id, date, a, b, x, y, url] of f.evidence) {
    const m = Object.freeze({
      id,
      slug: id,
      homeId: 'a',
      awayId: 'b',
      status: 'scheduled',
      sourceDate: date,
      kickoff: date + 'T14:00:00Z',
      competitionId: 'c',
      homeScore: null,
      awayScore: null,
      statistics: [],
      events: [],
      lineups: [],
      round: '17',
    });
    global.d = {
      source: 'openfootball',
      teams: [
        { name: a, id: 'a', short: a, slug: 'a' },
        { name: b, id: 'b', short: b, slug: 'b' },
      ],
      competitions: [{ id: 'c', name: 'Premier League', country: 'England', slug: 'pl' }],
      matches: [m],
      players: [],
      injuries: [],
    };
    const r = f.displayResult(m, d);
    assert.equal(r.editorialSource, url);
    for (const patch of [
      { id: 'bad' },
      { slug: 'bad' },
      { homeId: 'b', awayId: 'a' },
      { sourceDate: '2026-12-26' },
      { kickoff: '2026-12-28T14:00Z' },
      { status: 'postponed' },
      { status: 'live' },
      { homeScore: 0 },
      { status: 'finished', homeScore: x, awayScore: y },
      { status: 'finished', homeScore: 9, awayScore: 9 },
    ]) {
      const row = { ...m, ...patch };
      assert.equal(f.displayResult(row, d), row);
    }
    assert.equal(f.displayResult(m, { ...d, teams: [] }), m);
    assert.equal(f.displayResult(m, { ...d, source: 'demo' }), m);
    assert.equal(f.displayResult(m, d, Date.parse(date)), m);
    const args = { params: { id }, searchParams: {} },
      meta = await f.generateMetadata(args),
      html = render(await f.page(args));
    assert.equal(meta.path, '/match/' + id);
    assert(meta.title.includes(x + '–' + y) && meta.description.includes(x + '–' + y));
    assert(html.includes(url) && html.includes('Terminé') && !html.includes('Résultat en attente'));
    assert(html.match(/<h1[^>]*>(.*?)<\/h1>/)[1].includes(x + '–' + y));
    const sel = f.matchSelection({ ...d, matches: [r] }, { statut: 'finished', date });
    assert.equal(sel.total, 1);
    const list = render(
      React.createElement(f.MatchList, { ...d, matches: sel.matches, predictions: {} }),
    );
    assert(list.includes(url) && list.includes('<b>' + x + '</b><b>' + y + '</b>'));
    for (const el of [
      React.createElement(f.Dashboard, {
        data: d,
        initialStatus: 'finished',
        predictions: {},
        initialDate: date,
      }),
      await f.calendar({ searchParams: { date, statut: 'finished' } }),
    ]) {
      const output = render(el);
      assert(output.includes(url) && output.includes('<b>' + x + '</b><b>' + y + '</b>'));
    }
    console.log(meta.title, 'SSR OK');
  }
})();
