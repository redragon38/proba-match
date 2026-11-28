import footballGuides from '../../content/guides-football.json';

export const footballGuidesPath = '/guides-football';
export { footballGuides };

export function footballGuidePath(slug: string) {
  return `${footballGuidesPath}/${slug}`;
}
