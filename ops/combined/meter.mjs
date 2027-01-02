import fs from 'node:fs';
import { PerformanceObserver } from 'node:perf_hooks';
if (process.argv[1]?.endsWith('/server.js') || process.argv[1]?.endsWith('/worker.cjs')) {
  const read = (k) => fs.readFileSync('/sys/fs/cgroup/memory.' + k, 'utf8').trim();
  let gc = 0,
    ms = 0;
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) {
      gc++;
      ms += e.duration;
    }
  }).observe({ entryTypes: ['gc'] });
  setInterval(() => {
    const { rss, heapUsed, external } = process.memoryUsage();
    console.log(
      'METER ' +
        JSON.stringify({
          at: Date.now(),
          rss,
          heapUsed,
          external,
          current: +read('current'),
          peak: +read('peak'),
          oom: +read('events').match(/oom_kill (\d+)/)[1],
          gc,
          ms: Math.round(ms),
        }),
    );
  }, 1000).unref();
}
