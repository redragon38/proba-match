import footballGuides from '../../content/guides-football.json';

export const footballGuidesPath = '/guides-football';
export { footballGuides };

export function footballGuidePath(slug: string) {
  return `${footballGuidesPath}/${slug}`;
}

export function relatedFootballGuides(slug: string) {
  const guide = footballGuides.find((entry) => entry.slug === slug);
  if (!guide) return [];

  const links = new Set(guide.related);
  for (const entry of footballGuides) {
    if (entry.related.includes(slug)) links.add(entry.slug);
  }

  return [...links].flatMap((relatedSlug) => {
    const entry = footballGuides.find((candidate) => candidate.slug === relatedSlug);
    return entry ? [entry] : [];
  });
}
