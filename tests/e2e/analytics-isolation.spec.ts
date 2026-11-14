import { expect, test } from '@playwright/test';

test('local interactions never load the production Analytics collector', async ({ page }) => {
  let attempts = 0;
  // The reproducer itself must never send test traffic to the real property.
  await page.route('https://www.googletagmanager.com/**', (route) => {
    attempts++;
    return route.fulfill({ contentType: 'text/javascript', body: '/* isolated test */' });
  });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Rechercher une équipe, un joueur ou un match', exact: true })
    .click();
  await expect(page.getByRole('combobox', { name: 'Rechercher partout' })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(attempts).toBe(0);
  await expect(page.locator('script[src*="googletagmanager.com"]')).toHaveCount(0);
});
