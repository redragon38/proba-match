import { footballGuidePath, footballGuides } from '@/lib/football-guides';
import { absoluteUrl } from '@/lib/seo';

export const dynamic = 'force-dynamic';

function escapeXml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function guideDate(guide: (typeof footballGuides)[number]) {
  const datedGuide = guide as { updatedAt?: unknown; publishedAt?: unknown };
  const value = typeof datedGuide.updatedAt === 'string'
    ? datedGuide.updatedAt
    : typeof datedGuide.publishedAt === 'string'
      ? datedGuide.publishedAt
      : undefined;
  return value ? new Date(`${value}T12:00:00Z`).toUTCString() : undefined;
}

export function GET() {
  const items = [...footballGuides]
    .reverse()
    .slice(0, 50)
    .map((guide) => {
      const url = absoluteUrl(footballGuidePath(guide.slug));
      const date = guideDate(guide);
      return [
        '<item>',
        `<title>${escapeXml(guide.title)}</title>`,
        `<link>${escapeXml(url)}</link>`,
        `<guid isPermaLink="true">${escapeXml(url)}</guid>`,
        `<description>${escapeXml(guide.description)}</description>`,
        date ? `<pubDate>${escapeXml(date)}</pubDate>` : '',
        '</item>',
      ].join('');
    })
    .join('');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Proba Match — actualité et analyses football</title>
    <link>${escapeXml(absoluteUrl('/guides-football'))}</link>
    <description>Articles, analyses et actualité football de Proba Match.</description>
    <language>fr-FR</language>
    ${items}
  </channel>
</rss>`;
  return new Response(xml, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600',
    },
  });
}
