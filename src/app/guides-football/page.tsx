import Link from 'next/link';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { footballGuidePath, footballGuides, footballGuidesPath } from '@/lib/football-guides';
import { publicMetadata } from '@/lib/seo';

export const metadata = publicMetadata(footballGuidesPath);

export default function FootballGuidesPage() {
  return (
    <section className="page prose reading-guide">
      <Breadcrumbs items={[{ name: 'Articles de football', href: footballGuidesPath }]} real />
      <h1>Articles de football</h1>
      <p className="intro-text">
        Actualité des clubs et des compétitions, décisions d’arbitrage et analyse des matchs.
      </p>
      {[
        { topic: 'competitions', heading: 'Actualité des compétitions' },
        { topic: 'regles', heading: 'Règles et arbitrage' },
        { topic: 'statistiques', heading: 'Statistiques et analyse du jeu' },
      ]
        .filter(({ topic }) => footballGuides.some((guide) => guide.topic === topic))
        .map(({ topic, heading }) => (
          <section className="reading-term" key={topic}>
            <h2>{heading}</h2>
            {footballGuides
              .filter((guide) => guide.topic === topic)
              .map((guide) => (
                <div key={guide.slug}>
                  <h3>
                    <Link href={footballGuidePath(guide.slug)}>{guide.title}</Link>
                  </h3>
                  <p>{guide.description}</p>
                </div>
              ))}
          </section>
        ))}
      <p>
        <Link href="/lexique-football">Lexique des statistiques du football</Link>
      </p>
    </section>
  );
}
