import fs from 'node:fs';
import v8 from 'node:v8';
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
          ...details(),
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

export function details() {
  const { rss, heapUsed, heapTotal, external, arrayBuffers } = process.memoryUsage();
  const { total_physical_size: physical, malloced_memory: malloc } = v8.getHeapStatistics();
  const anon = +fs.readFileSync('/proc/self/status', 'utf8').match(/RssAnon:\s+(\d+)/)[1] * 1024;
  return { rss, heapUsed, heapTotal, external, arrayBuffers, physical, malloc, anon };
}
