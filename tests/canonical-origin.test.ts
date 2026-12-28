import { describe, expect, it } from 'vitest';
import { siteOrigin } from '@/lib/seo';

describe('Canonical origin migration', () => {
  it('uses the chosen origin for the previously published domain', () => {
    expect(siteOrigin('https://proba-match.com')).toBe('https://proba-match.com');
    expect(siteOrigin('https://proba-match.vercel.app/')).toBe('https://proba-match.com');
    expect(siteOrigin('https://www.proba-match.com')).toBe('https://proba-match.com');
  });
});

it('redirige uniquement l’ancien identifiant de Manchester City vers la fiche vérifiée', async () => {
  const config = (await import('../next.config')).default;
  const redirects = await config.redirects!();
  const target = 'https://proba-match.com/equipe/manchester-city-fc-fc24e65d';
  expect(redirects[0]).toEqual({
    source: '/equipe/manchester-city-fc-5db9065c',
    destination: target,
    statusCode: 301,
  });
  expect(redirects.some((r) => r.source === new URL(target).pathname)).toBe(false);
});
