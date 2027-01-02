import { expect, test } from '@playwright/test';

test('tableau de bord accessible aux quatre largeurs', async ({ page }) => {
  const res = await page.goto('/');
  expect(res?.status()).toBe(200);
  await expect(page.locator('.scoreboard-intro h1')).toHaveCount(1);
  const filters = page.getByRole('group', { name: 'Filtrer les matchs' });
  for (const width of [375, 390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width);
    expect(await filters.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
    if (width < 400)
      await expect(page.locator('.mobile-bottom a[aria-current=page]')).toHaveAttribute(
        'href',
        '/',
      );
  }
  await page.setViewportSize({ width: 375, height: 812 });
  const tab = filters.getByRole('button', { name: 'À venir', exact: true });
  await tab.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/statut=scheduled/);
  await expect(tab).toHaveAttribute('aria-pressed', 'true');
  await page.locator('.mobile-bottom a[href="/matchs"]').click();
  await expect(page).toHaveURL(/\/matchs$/);
});
test('calendrier accessible sans JavaScript', async ({ browser, baseURL }) => {
  const page = await browser.newPage({
    javaScriptEnabled: false,
    baseURL,
    viewport: { width: 390, height: 844 },
  });
  try {
    await page.goto('/');
    await page.locator('.fallback-links a[href="/matchs"]').click();
    await expect(page.locator('h1').first()).toContainText('Tous les matchs');
  } finally {
    await page.close();
  }
});
