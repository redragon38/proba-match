import { expect, it } from 'vitest';
import { analyticsPrivacyConfig } from '@/lib/analytics';
import { contentSecurityPolicy } from '@/lib/security-policy';

it('allows regional Analytics measurements without enabling advertising beacons', () => {
  const directives = Object.fromEntries(
    contentSecurityPolicy()
      .split('; ')
      .map((value) => {
        const [key, ...sources] = value.split(' ');
        return [key, sources];
      }),
  );
  expect(directives['connect-src']).toContain('https://*.analytics.google.com');
  expect(directives['img-src']).toContain('https://*.google-analytics.com');
  expect(analyticsPrivacyConfig()).toEqual({
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  expect(directives['frame-src']).toEqual(["'none'"]);
  expect(directives['script-src']).not.toContain('https:');
});
