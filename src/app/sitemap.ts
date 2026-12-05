import type { MetadataRoute } from 'next';
import { getDataset } from '@/services/football';
import { absoluteUrl, indexablePaths, editorialPaths } from '@/lib/seo';
import { footballGuidesPath } from '@/lib/football-guides';
import { editorialReviewDate } from '@/lib/editorial';
import { isPreviewDeployment } from '@/lib/deployment';
import { contentModificationIndex } from '@/lib/sitemap-lastmod';
export const dynamic = 'force-dynamic';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (isPreviewDeployment()) return [];
  const data = process.env.DATABASE_URL ? await getDataset() : undefined;
  const modifications = data && contentModificationIndex(data);
  // Match updatedAt can be refreshed by a sync without any significant content change.
  // Omit that date until a dedicated content-change timestamp exists.
  return (data ? indexablePaths(data) : editorialPaths).map((path) => {
    const isGuide = path === footballGuidesPath || path.startsWith(footballGuidesPath + '/');
    const modified =
      editorialPaths.includes(path) && !isGuide
        ? editorialReviewDate(path)
        : modifications?.get(path);
    return { url: absoluteUrl(path), ...(modified ? { lastModified: modified } : {}) };
  });
}
