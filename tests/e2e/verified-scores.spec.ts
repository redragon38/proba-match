import { test, expect } from '@playwright/test';
import { evidence } from '../../src/lib/display-results';
test.use({ javaScriptEnabled: false });
test('verified scores in server HTML and canonical match URLs', async ({ page, request }) => {
  for (const [id, , home, away, x, y, url] of evidence) {
    const path = '/match/' + id;
    expect((await page.goto(path))?.status()).toBe(200);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
      'href',
      new RegExp(path + '$'),
    );
    await expect(page.locator('main h1')).toHaveText(home + ' – ' + away + ' : ' + x + '–' + y);
    await expect(page).toHaveTitle(new RegExp(x + '–' + y));
    await expect(page.locator('.score-block strong')).toHaveText(x + ' : ' + y);
    await expect(page.locator('.score-block a')).toHaveAttribute('href', url);
  }
  for (const path of ['/', '/matchs']) {
    expect((await page.goto(path + '?date=2026-12-27&statut=finished'))?.status()).toBe(200);
    for (const [id, , , , x, y] of evidence)
      await expect(page.locator('a.match-score[href="/match/' + id + '"] b')).toHaveText([
        String(x),
        String(y),
      ]);
  }
  expect((await request.get('/match/unknown-editorial-fixture')).status()).toBe(404);
});
