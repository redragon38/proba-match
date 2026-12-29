import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
const guides: { slug: string; title: string; publishedAt?: string }[] = JSON.parse(
  readFileSync('content/guides-football.json', 'utf8'),
);

test.use({ javaScriptEnabled: false, viewport: { width: 375, height: 812 } });

test('home links to dated articles without JavaScript', async ({ page }) => {
  await page.goto('/');
  const links = page.locator('section[aria-labelledby="recent-articles"] li a');
  await expect(links).toHaveCount(5);
  const paths = await links.evaluateAll((nodes) => nodes.map((a) => a.getAttribute('href')));
  expect(new Set(paths).size).toBe(5);
  for (const path of paths) {
    const article = guides.find((g) => '/guides-football/' + g.slug === path);
    expect(article?.publishedAt).toBeTruthy();
    const response = await page.goto(path!);
    expect(response?.status()).toBe(200);
    await expect(page.locator('main h1')).toHaveText(article!.title);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
      'href',
      new RegExp(path! + '$'),
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(
      true,
    );
  }
});
