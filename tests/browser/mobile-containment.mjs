import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test(
  'keeps deferred dashboard sections inside mobile viewports before and after scrolling',
  { timeout: 120000 },
  async () => {
    const css = readFileSync(new URL('../../src/app/mobile.css', import.meta.url), 'utf8');
    const browser = await chromium.launch({ channel: 'chromium' });
    try {
      for (const width of [320, 390]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.setContent(`<style>
        body { margin: 0; } .dashboard-grid { display: grid; grid-template-columns: 1fr; }
        ${css}
        </style><main class="dashboard-grid"><section style="height:5000px">Calendrier</section>
        <aside class="right-rail"><section>La lecture du modèle</section></aside></main>`);
        const before = await page.evaluate(() => document.documentElement.scrollWidth);
        assert.ok(
          before <= width,
          `${width}px viewport has ${before}px content before deferred sections are rendered`,
        );
        await page.locator('.right-rail').scrollIntoViewIfNeeded();
        assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= width);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
);
