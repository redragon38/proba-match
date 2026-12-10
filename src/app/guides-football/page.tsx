import Link from 'next/link';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { footballGuidePath, footballGuides, footballGuidesPath } from '@/lib/football-guides';
import { publicMetadata } from '@/lib/seo';

export const metadata = publicMetadata(footballGuidesPath);
const latestFirstGuides = [...footballGuides].reverse();

function guideDateValue(guide: (typeof footballGuides)[number]) {
  const datedGuide = guide as { updatedAt?: unknown; publishedAt?: unknown };
  return typeof datedGuide.updatedAt === 'string'
    ? datedGuide.updatedAt
    : typeof datedGuide.publishedAt === 'string'
      ? datedGuide.publishedAt
      : undefined;
}

function guideDateLabel(guide: (typeof footballGuides)[number]) {
  const value = guideDateValue(guide);
  return value
    ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`))
    : undefined;
}

const topics = [
  { topic: 'competitions', heading: 'Actualité des compétitions' },
  { topic: 'regles', heading: 'Règles et arbitrage' },
  { topic: 'statistiques', heading: 'Statistiques et analyse du jeu' },
].filter(({ topic }) => footballGuides.some((guide) => guide.topic === topic));

export default function FootballGuidesPage() {
  return (
    <section className="page article-catalogue">
      <Breadcrumbs items={[{ name: 'Articles de football', href: footballGuidesPath }]} real />
      <h1>Articles de football</h1>
      <p className="intro-text">
        Actualité des clubs et des compétitions, décisions d’arbitrage et analyse des matchs.
      </p>
      <section className="card padded article-pillar-links" aria-labelledby="guides-thematiques">
        <h2 id="guides-thematiques">Guides thématiques football</h2>
        <p>
          Parcourez nos pages de référence pour retrouver rapidement les résultats, le calendrier,
          les compétitions et les statistiques disponibles.
        </p>
        <nav className="internal-link-list" aria-label="Guides thématiques football">
          <Link href="/resultats-football">Résultats de football</Link>
          <Link href="/calendrier-football">Calendrier football</Link>
          <Link href="/ligue-1">Ligue 1</Link>
          <Link href="/ligue-des-champions">Ligue des Champions</Link>
          <Link href="/statistiques-football">Statistiques football</Link>
          <Link href="/compositions-probables">Compositions probables</Link>
          <Link href="/mercato-football">Mercato football</Link>
        </nav>
      </section>
      <nav className="reading-toc article-topics" aria-label="Rubriques des articles">
        {topics.map(({ topic, heading }) => (
          <a key={topic} href={`#${topic}`}>
            {heading}
          </a>
        ))}
      </nav>
      {topics.map(({ topic, heading }) => (
        <section className="article-catalogue-section" key={topic} id={topic}>
          <h2>{heading}</h2>
          <div className="sport-card-grid">
            {latestFirstGuides
              .filter((guide) => guide.topic === topic)
              .map((guide) => (
                <Link
                  className="sport-match-card article-card"
                  href={footballGuidePath(guide.slug)}
                  key={guide.slug}
                  prefetch={false}
                >
                  <h3>{guide.title}</h3>
                  <p>{guide.description}</p>
                  {guideDateLabel(guide) && <time dateTime={guideDateValue(guide)} className="data-note">Mis à jour le {guideDateLabel(guide)}</time>}
                </Link>
              ))}
          </div>
        </section>
      ))}
      <p>
        <Link href="/lexique-football">Lexique des statistiques du football</Link>
      </p>
    </section>
  );
}
