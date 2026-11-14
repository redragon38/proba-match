import { chromium } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';

const directory = 'artifacts/seo-2026-11-13';
const rows = (await readFile(`${directory}/crawl.jsonl`, 'utf8'))
  .trim()
  .split('\n')
  .map(JSON.parse);
const sample = [
  'https://proba-match.com/',
  'https://proba-match.com/joueurs?page=85',
  'https://proba-match.com/bilan-predictions',
  rows.find((row) => row.url.includes('/equipe/'))?.url,
  rows.find((row) => row.url.includes('/match/'))?.url,
].filter(Boolean);
const browser = await chromium.launch({ channel: 'chromium' });
const report = {
  generatedAt: new Date().toISOString(),
  scope:
    'Production, laboratory measurements from this computer; not CrUX field data. No INP measurement.',
  views: [],
};
try {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    await context.addInitScript(() => {
      window.auditVitals = { lcp: null, cls: 0 };
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.auditVitals.lcp = entry.startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          if (!entry.hadRecentInput) window.auditVitals.cls += entry.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    const page = await context.newPage();
    let errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    for (const url of sample) {
      errors = [];
      try {
        const response = await page.goto(url, { waitUntil: 'load', timeout: 90000 });
        await page.waitForTimeout(2000);
        const metrics = await page.evaluate(() => {
          const navigation = performance.getEntriesByType('navigation')[0];
          return {
            ...window.auditVitals,
            ttfb: navigation.responseStart - navigation.requestStart,
            encodedHtmlBytes: navigation.encodedBodySize,
            decodedHtmlBytes: navigation.decodedBodySize,
            title: document.title,
            description: document.querySelector('meta[name="description"]')?.content,
            robots: document.querySelector('meta[name="robots"]')?.content,
            canonical: [...document.querySelectorAll('link[rel="canonical"]')].map((n) => n.href),
            h1: [...document.querySelectorAll('main h1')].map((n) => n.textContent),
            mainWords: document.querySelector('main')?.innerText.trim().split(/\s+/).length,
            overflow: document.documentElement.scrollWidth > innerWidth,
            scriptBytes: performance
              .getEntriesByType('resource')
              .filter((r) => r.initiatorType === 'script')
              .reduce((sum, r) => sum + r.encodedBodySize, 0),
            jsonLdValid: [...document.querySelectorAll('script[type="application/ld+json"]')].every(
              (n) => {
                try {
                  JSON.parse(n.textContent);
                  return true;
                } catch {
                  return false;
                }
              },
            ),
          };
        });
        report.views.push({
          url,
          width,
          status: response.status(),
          errors: [...errors],
          ...metrics,
        });
        console.log(`${width}: ${url} HTTP ${response.status()}`);
      } catch (error) {
        report.views.push({ url, width, error: error.message, errors: [...errors] });
      }
      await writeFile(`${directory}/browser-production.json`, JSON.stringify(report, null, 2));
    }
    await context.close();
  }
} finally {
  await browser.close();
}
