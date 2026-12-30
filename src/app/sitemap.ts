import type { MetadataRoute } from 'next';
import { getDataset } from '@/services/football';
import { absoluteUrl, indexablePaths, editorialPaths } from '@/lib/seo';
import { editorialReviewDate } from '@/lib/editorial';
import { isPreviewDeployment } from '@/lib/deployment';
import { indexContentDates, sitemapDate } from '@/lib/sitemap-lastmod';
import { footballGuidePath, footballGuides, footballGuidesPath } from '@/lib/football-guides';
const editorial = new Set(editorialPaths);
const guideDates = new Map(
  footballGuides.map((g) => [footballGuidePath(g.slug), g.updatedAt ?? g.publishedAt]),
);
function reviewDate(path: string) {
  if (path === footballGuidesPath) return undefined;
  return sitemapDate(guideDates.has(path) ? guideDates.get(path) : editorialReviewDate(path));
}
export const dynamic = 'force-dynamic';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (isPreviewDeployment()) return [];
  if (!process.env.DATABASE_URL)
    return editorialPaths.map((path) => ({
      url: absoluteUrl(path),
      lastModified: reviewDate(path),
    }));
  const data = await getDataset();
  // Match updatedAt can be refreshed by a sync without any significant content change.
  // Omit that date until a dedicated content-change timestamp exists.
  const dates = indexContentDates(data);
  return indexablePaths(data).map((path) => {
    const modified = editorial.has(path) ? reviewDate(path) : dates.get(path);
    return { url: absoluteUrl(path), ...(modified ? { lastModified: modified } : {}) };
  });
}
