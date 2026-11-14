import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Catalog } from '@/features/profiles/catalog';
import { createDemoDataset } from '@/services/football/providers/mock';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));

describe('Catalogue discovery without JavaScript', () => {
  it('links every page from the first page instead of requiring 84 next-page clicks', () => {
    const data = createDemoDataset(new Date('2026-09-12T12:00:00Z'));
    const html = renderToStaticMarkup(
      createElement(Catalog, { data, kind: 'players', total: 2040, initialPage: 1 }),
    );
    for (let page = 2; page <= 85; page++)
      expect(html.includes(`href="/joueurs?page=${page}"`), `page ${page} has an HTML link`).toBe(
        true,
      );
    expect(html).toContain('aria-label="Pages du catalogue"');
  });
  it('preserves the search term in direct page links', () => {
    const data = createDemoDataset(new Date('2026-09-12T12:00:00Z'));
    const html = renderToStaticMarkup(
      createElement(Catalog, {
        data,
        kind: 'teams',
        total: 240,
        initialPage: 3,
        initialSearch: 'Paris',
      }),
    );
    expect(html.includes('href="/equipes?page=10&amp;q=Paris"')).toBe(true);
    expect(html.includes('href="/equipes?q=Paris"')).toBe(true);
  });
});
