import type { MetadataRoute } from 'next';
import { getDataset } from '@/services/football';
import { absoluteUrl, indexablePaths, editorialPaths } from '@/lib/seo';
import { footballGuidePath, footballGuides, footballGuidesPath } from '@/lib/football-guides';
import { editorialReviewDate } from '@/lib/editorial';
import { isPreviewDeployment } from '@/lib/deployment';
import { contentModificationIndex } from '@/lib/sitemap-lastmod';
export const dynamic = 'force-dynamic';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (isPreviewDeployment()) return [];
  const data = process.env.DATABASE_URL ? await getDataset() : undefined;
  const modifications = data && contentModificationIndex(data);
  const latestGuideDate = footballGuides.reduce<string | undefined>((latest, entry) => {
    const value = 'updatedAt' in entry && typeof entry.updatedAt === 'string'
      ? entry.updatedAt
      : 'publishedAt' in entry && typeof entry.publishedAt === 'string'
        ? entry.publishedAt
        : undefined;
    return value && (!latest || value > latest) ? value : latest;
  }, undefined);
  // Match updatedAt can be refreshed by a sync without any significant content change.
  // Omit that date until a dedicated content-change timestamp exists.
  return (data ? indexablePaths(data) : editorialPaths).map((path) => {
    const isGuide = path === footballGuidesPath || path.startsWith(footballGuidesPath + '/');
    const guide = isGuide && path !== footballGuidesPath
      ? footballGuides.find((entry) => footballGuidePath(entry.slug) === path)
      : undefined;
    const guideDate = guide && 'updatedAt' in guide && typeof guide.updatedAt === 'string'
      ? guide.updatedAt
      : guide && 'publishedAt' in guide && typeof guide.publishedAt === 'string'
        ? guide.publishedAt
        : undefined;
    const modified = isGuide
      ? guideDate ?? (path === footballGuidesPath ? latestGuideDate : undefined)
      : editorialPaths.includes(path)
        ? editorialReviewDate(path)
        : modifications?.get(path);
    return { url: absoluteUrl(path), ...(modified ? { lastModified: modified } : {}) };
  });
}
