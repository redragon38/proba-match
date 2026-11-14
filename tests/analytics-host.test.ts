import { expect, it } from 'vitest';
import { isProductionAnalyticsHost } from '@/lib/analytics';

it('keeps production Analytics enabled on the canonical public hostname', () => {
  expect(isProductionAnalyticsHost('proba-match.com')).toBe(true);
});

it('excludes localhost, previews and lookalike domains from the production property', () => {
  for (const hostname of [
    'localhost',
    '127.0.0.1',
    '[::1]',
    'proba-match.vercel.app',
    'preview-proba-match.vercel.app',
    'proba-match.com.example.org',
  ])
    expect(isProductionAnalyticsHost(hostname)).toBe(false);
});
