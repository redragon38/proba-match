import { Activity, BarChart3, GitCompareArrows, ListOrdered } from 'lucide-react';

const icons = {
  live: Activity,
  standings: ListOrdered,
  compare: GitCompareArrows,
  analysis: BarChart3,
};

export function SportPageIntro({
  kind,
  eyebrow,
  title,
  description,
}: {
  kind: keyof typeof icons;
  eyebrow: string;
  title: string;
  description: string;
}) {
  const Icon = icons[kind];
  return (
    <header className="catalog-intro">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <Icon className="catalog-intro-icon" size={76} strokeWidth={1} aria-hidden="true" />
    </header>
  );
}
