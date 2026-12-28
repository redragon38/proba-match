import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { JsonLd } from '@/components/json-ld';
import {
  footballGuidePath,
  footballGuides,
  footballGuidesPath,
  relatedFootballGuides,
} from '@/lib/football-guides';
import { absoluteUrl, seoMetadata } from '@/lib/seo';

type Props = { params: Promise<{ slug: string }> };
type GuideTable = {
  caption: string;
  columns: string[];
  rows: string[][];
};

function formatGuideDate(value: string | undefined) {
  if (!value) return undefined;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'UTC' }).format(date);
}

async function readGuide({ params }: Props) {
  const { slug } = await params;
  const guide = footballGuides.find((entry) => entry.slug === slug);
  if (!guide) notFound();
  return guide;
}

export async function generateMetadata(props: Props) {
  const guide = await readGuide(props);
  const metadata = seoMetadata(footballGuidePath(guide.slug), guide.title, guide.description, true);
  const publishedAt =
    'publishedAt' in guide && typeof guide.publishedAt === 'string' ? guide.publishedAt : undefined;
  const updatedAt =
    'updatedAt' in guide && typeof guide.updatedAt === 'string' ? guide.updatedAt : publishedAt;
  return {
    ...metadata,
    openGraph: {
      ...metadata.openGraph,
      type: 'article' as const,
      ...(publishedAt ? { publishedTime: publishedAt } : {}),
      ...(updatedAt ? { modifiedTime: updatedAt } : {}),
    },
  };
}

export default async function FootballGuidePage(props: Props) {
  const guide = await readGuide(props);
  const href = footballGuidePath(guide.slug);
  const related = relatedFootballGuides(guide.slug);
  const sources = [guide.source, ...(guide.additionalSources ?? [])];
  const faq = 'faq' in guide && Array.isArray(guide.faq) ? guide.faq : [];
  const table: GuideTable | undefined = 'table' in guide ? (guide.table as GuideTable) : undefined;
  const publishedAt = 'publishedAt' in guide ? guide.publishedAt : undefined;
  const updatedAt = 'updatedAt' in guide ? guide.updatedAt : publishedAt;
  const displayUpdatedAt = formatGuideDate(typeof updatedAt === 'string' ? updatedAt : undefined);
  const publisher = {
    '@type': 'Organization',
    name: 'Proba Match',
    url: absoluteUrl('/a-propos'),
  };
  return (
    <article className="page prose reading-guide football-article">
      <Breadcrumbs
        items={[
          { name: 'Articles de football', href: footballGuidesPath },
          { name: guide.title, href },
        ]}
        real
      />
      <JsonLd
        value={{
          '@context': 'https://schema.org',
          '@type': publishedAt ? 'NewsArticle' : 'Article',
          headline: guide.title,
          description: guide.description,
          inLanguage: 'fr',
          mainEntityOfPage: absoluteUrl(href),
          image: [absoluteUrl('/opengraph-image')],
          articleSection: guide.topic,
          citation: sources.map((source) => source.url),
          author: publisher,
          publisher,
          ...(publishedAt ? { datePublished: publishedAt } : {}),
          ...(updatedAt ? { dateModified: updatedAt } : {}),
        }}
      />
      {faq.length > 0 && (
        <JsonLd
          value={{
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: faq.map((item) => ({
              '@type': 'Question',
              name: item.question,
              acceptedAnswer: { '@type': 'Answer', text: item.answer },
            })),
          }}
        />
      )}
      <header>
        <h1>{guide.title}</h1>
        <p>
          Par <Link href="/a-propos">Proba Match</Link>
        </p>
        <p className="intro-text">{guide.intro}</p>
        {displayUpdatedAt && (
          <p className="data-note">
            Mis à jour le {displayUpdatedAt} · Sources indiquées sur cette page.
          </p>
        )}
      </header>
      {table && (
        <section className="reading-term" id="dates-cles">
          <h2>{table.caption}</h2>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {table.columns.map((column) => (
                    <th key={column}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row) => (
                  <tr key={row[0]}>
                    {row.map((cell) => (
                      <td key={cell}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {guide.sections.length >= 3 && (
        <nav className="article-contents" aria-label="Sommaire de l’article">
          <ul>
            {guide.sections.map((section, index) => (
              <li key={section.heading}>
                <a href={`#section-${index + 1}`}>{section.heading}</a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {guide.sections.map((section, index) => (
        <section
          className="reading-term"
          id={
            'id' in section && typeof section.id === 'string' ? section.id : `section-${index + 1}`
          }
          key={section.heading}
        >
          <h2>{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>
      ))}
      {faq.length > 0 && (
        <section className="reading-term" id="questions">
          <h2>Questions fréquentes sur cet article</h2>
          {faq.map((item) => (
            <div key={item.question}>
              <h3>{item.question}</h3>
              <p>{item.answer}</p>
            </div>
          ))}
        </section>
      )}
      <div className="article-source">
        <strong>{sources.length === 1 ? 'Source' : 'Sources'}</strong>
        <ul>
          {sources.map((source) => (
            <li key={source.url}>
              <a href={source.url}>{source.label}</a>
            </li>
          ))}
        </ul>
      </div>
      {related.length > 0 && (
        <section className="reading-term">
          <h2>À lire aussi</h2>
          <ul>
            {related.map((entry) => (
              <li key={entry.slug}>
                <Link href={footballGuidePath(entry.slug)}>{entry.title}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p>
        {guide.topic === 'statistiques' ? (
          <Link href="/joueurs">Voir les fiches et statistiques des joueurs</Link>
        ) : (
          <Link href="/matchs">Voir le calendrier des matchs</Link>
        )}
      </p>
      <Link className="button secondary" href={footballGuidesPath}>
        Tous les articles
      </Link>
    </article>
  );
}
