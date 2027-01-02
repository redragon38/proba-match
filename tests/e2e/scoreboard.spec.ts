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
test('dates et résultats partageables sans scripts', async ({ browser, baseURL }) => {
  const page = await browser.newPage({
    javaScriptEnabled: false,
    baseURL,
    viewport: { width: 375, height: 812 },
  });
  try {
    await page.goto('/matchs');
    const form = page.locator('form.fixture-form');
    await form.locator('[name=statut]').selectOption('finished');
    await form.locator('button').click();
    await expect(page).toHaveURL(/statut=finished/);
    await expect(form.locator('[name=statut]')).toHaveValue('finished');
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /\/matchs$/);
    const first = form.locator('[name=competition] option').nth(1);
    const id = await first.getAttribute('value');
    expect(id).toBeTruthy();
    await form.locator('[name=competition]').selectOption(id!);
    await form.locator('[name=date]').fill('2000-01-01');
    await form.locator('button').click();
    expect(new URL(page.url()).searchParams.get('competition')).toBe(id);
    await expect(page.locator('.chosen-date')).toHaveAttribute('datetime', '2000-01-01');
    await expect(page.getByText('Aucune rencontre pour cette sélection')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
  } finally {
    await page.close();
  }
});
test('logo décodé, focus et favoris locaux', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  for (const width of [375, 390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((v) => (document.documentElement.dataset.theme = v), theme);
      const logo = page.locator('.brand img:visible');
      await expect(logo).toHaveCount(1);
      await expect
        .poll(() =>
          logo.evaluate(async (el) => {
            const img = el as HTMLImageElement;
            await img.decode();
            return img.naturalWidth >= img.width;
          }),
        )
        .toBe(true);
      // A width descriptor must agree with the decoded resource, even on a 3x display.
      const metrics = await logo.evaluate(async (el) => {
        const img = el as HTMLImageElement;
        const decoded = new Image();
        decoded.src = img.currentSrc;
        await decoded.decode();
        return {
          width: img.width,
          decoded: decoded.naturalWidth,
          requested: Number(new URL(img.currentSrc).searchParams.get('w')),
          density: window.devicePixelRatio,
        };
      });
      if (metrics.requested) expect(metrics.decoded).toBe(metrics.requested);
      expect(metrics.decoded).toBeGreaterThanOrEqual(metrics.width * metrics.density);
    }
  }
  const tab = page.locator('.match-filters button').filter({ hasText: 'Favoris' });
  await page.keyboard.press('Tab');
  await tab.focus();
  expect(await tab.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/Vos favoris restent dans ce navigateur/)).toBeVisible();
  await expect(page.getByText('Votre sélection commence ici')).toBeVisible();
});
