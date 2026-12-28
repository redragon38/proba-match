import { expect, it } from 'vitest';
import { footballGuidePath, footballGuides } from '@/lib/football-guides';
import { editorialPaths, publicPages } from '@/lib/seo';

it('preserves the historical guides and exposes each article exactly once', () => {
  const slugs = footballGuides.map((g) => g.slug);
  expect(slugs).toEqual(
    expect.arrayContaining([
      'gambardella-fc-bondues-losc-tirage-novembre-2026',
      'ligue-champions-j6-decembre-2026',
      'treve-hivernale-ligue-1-decembre-2026-reprise-janvier',
      'france-maroc-feminines-sochaux-decembre-2026',
    ]),
  );
  for (const guide of footballGuides) {
    const path = footballGuidePath(guide.slug);
    expect(editorialPaths.filter((p) => p === path)).toHaveLength(1);
    expect(publicPages[path]).toEqual([guide.title, guide.description]);
    expect(guide.sections.length).toBeGreaterThan(0);
    expect(guide.source.url).toMatch(/^https:/);
  }
});

it('publie le lot des 27 et 28 décembre avec des liens résolus et des sources distinctes', () => {
  const batch = footballGuides.filter((g) => g.publishedAt === '2026-12-28');
  expect(batch.length).toBeGreaterThanOrEqual(5);
  const slugs = new Set(footballGuides.map((g) => g.slug));
  expect(slugs.size).toBe(footballGuides.length);
  expect(new Set(batch.map((g) => g.source.url)).size).toBeGreaterThanOrEqual(5);
  for (const guide of batch) {
    expect(guide.related.length).toBeGreaterThan(0);
    for (const link of guide.related) {
      expect(slugs.has(link)).toBe(true);
      expect(link).not.toBe(guide.slug);
    }
  }
});
