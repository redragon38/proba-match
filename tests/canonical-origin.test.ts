import { describe, expect, it } from 'vitest';
import { siteOrigin } from '@/lib/seo';

describe('Canonical origin migration', () => {
  it('uses the chosen origin for the previously published domain', () => {
    expect(siteOrigin('https://proba-match.com')).toBe('https://proba-match.com');
    expect(siteOrigin('https://proba-match.vercel.app/')).toBe('https://proba-match.com');
    expect(siteOrigin('https://www.proba-match.com')).toBe('https://proba-match.com');
  });
});
