import { expect, test, type Page } from '@playwright/test';

// The featured match for today's date can legitimately have insufficient data.
// Open a visible upcoming match with a published projection, using the real navigation.
async function openAvailablePrediction(page: Page) {
  await page.goto('/');
  const card = page
    .locator('.home-insights .sport-match-card')
    .filter({ has: page.getByRole('group', { name: /^Probabilités avant-match/ }) })
    .first();
  await expect(card).toBeVisible();
  await card.locator('a.sport-card-body').click();
  await page.getByRole('button', { name: 'Prédiction', exact: true }).click();
  await expect(page).toHaveURL(/[?&]onglet=prediction(?:&|$)/);
  return page.url();
}

test('probabilités réelles lisibles sur mobile, tablette et desktop', async ({ page }) => {
  const href = await openAvailablePrediction(page);

  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(href);
    await expect(page.getByRole('heading', { name: 'Probabilités du match' })).toBeVisible();
    await expect(page.locator('.prediction-outcome')).toHaveCount(3);
    await expect(page.locator('.prediction-outcome strong').first()).toContainText('%');
    await expect(page.locator('.prediction-essential.score')).toContainText(
      '% pour ce score précis',
    );
    await expect(page.locator('.prediction-essential.confidence')).toContainText(
      'Qualité des données',
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    if (width === 375)
      await page.locator('.prediction-summary').screenshot({
        path: test.info().outputPath('probability-simple-375.png'),
      });
    await page.getByText('Voir l’analyse détaillée').click();
    await expect(page.getByText('Autres scénarios probables')).toBeVisible();
    await expect(page.getByText('Nombre total de buts')).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath(`probability-${width}.png`),
      fullPage: width === 375,
    });
  }
});

test('la projection reste lisible sans JavaScript et une URL inconnue répond 404', async ({
  browser,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
  });
  const page = await context.newPage();
  try {
    await openAvailablePrediction(page);
    await expect(page.getByRole('heading', { name: 'Probabilités du match' })).toBeVisible();
    const missing = await page.goto('/match/inconnu');
    expect(missing?.status()).toBe(404);
  } finally {
    await context.close();
  }
});
