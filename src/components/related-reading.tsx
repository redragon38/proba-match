import Link from 'next/link';
import { ArrowUpRight, BookOpen } from 'lucide-react';

const reading = {
  match: {
    title: 'Comment lire une estimation avant le match ?',
    text: 'Une probabilité décrit une issue possible selon le modèle. Le score le plus probable reste un scénario parmi de nombreux autres.',
    links: [
      ['/comprendre-probabilites', 'Guide des probabilités'],
      ['/methodologie', 'Calcul du modèle'],
    ],
  },
  team: {
    title: 'Comment lire la forme d’une équipe ?',
    text: 'La forme résume des résultats récents disponibles. Le nombre de rencontres documentées et la force des adversaires comptent dans leur interprétation.',
    links: [
      ['/lexique-football#forme', 'Définition de la forme'],
      ['/sources-donnees', 'Sources et couverture'],
    ],
  },
  competition: {
    title: 'Comment interpréter un classement ?',
    text: 'Le classement dépend de la saison et des rencontres disponibles. Des règles propres à une compétition ou des sanctions peuvent modifier le tableau officiel.',
    links: [
      ['/sources-donnees', 'Périmètre des données'],
      ['/lexique-football', 'Lexique du football'],
    ],
  },
  player: {
    title: 'Comment lire les statistiques individuelles ?',
    text: 'Les compteurs dépendent du périmètre et du fournisseur. Une valeur absente reste indisponible et ne signifie pas zéro.',
    links: [
      ['/lexique-football', 'Définitions des statistiques'],
      ['/sources-donnees', 'Sources et couverture'],
    ],
  },
} as const;

export function RelatedReading({ kind }: { kind: keyof typeof reading }) {
  const content = reading[kind];
  return (
    <aside className="related-reading" aria-label="Guides de lecture">
      <div>
        <span className="reading-kicker">
          <BookOpen size={15} aria-hidden="true" /> GUIDE DE LECTURE
        </span>
        <h2>{content.title}</h2>
        <p>{content.text}</p>
      </div>
      <nav aria-label="Guides associés">
        {content.links.map(([href, label]) => (
          <Link href={href} key={href}>
            {label} <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        ))}
      </nav>
    </aside>
  );
}
