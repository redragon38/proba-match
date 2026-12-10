import Link from 'next/link';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { getDataset } from '@/services/football';

export const pillarDefinitions = {
  '/resultats-football': {
    title: 'Résultats de football',
    intro: 'Retrouvez les résultats de football disponibles dans le catalogue Proba Match, avec le contexte de la compétition et les informations publiées pour chaque rencontre.',
    sections: [
      ['Résultats vérifiés et contexte', 'Un résultat n’est présenté comme confirmé que lorsque les données disponibles permettent de l’établir. Les détails et la fraîcheur varient selon la compétition et la source.'],
      ['Lire une fiche de match', 'Chaque rencontre peut réunir score, événements, compositions, statistiques, forme récente et liens vers les équipes concernées.'],
    ],
    links: [['/matchs', 'Tous les matchs'], ['/classements', 'Classements de football'], ['/guides-football', 'Analyses et articles']],
  },
  '/calendrier-football': {
    title: 'Calendrier football',
    intro: 'Consultez le calendrier des rencontres suivies par Proba Match et retrouvez les matchs à venir par équipe, compétition et période.',
    sections: [
      ['Une date annoncée n’est pas un coup d’envoi confirmé', 'Les heures et statuts dépendent des données reçues. Les rencontres reportées ou annulées sont distinguées lorsqu’une source les signale.'],
      ['Préparer une rencontre', 'Avant un match, la fiche rassemble les informations disponibles sur les équipes, la compétition, les confrontations et les probabilités documentées.'],
    ],
    links: [['/matchs', 'Calendrier et résultats'], ['/equipes', 'Équipes suivies'], ['/competitions', 'Compétitions']],
  },
  '/ligue-1': {
    title: 'Ligue 1 : résultats, calendrier et classement',
    intro: 'Suivez la Ligue 1 avec les résultats, le calendrier, les classements et les fiches de matchs disponibles dans le catalogue Proba Match.',
    sections: [
      ['Un suivi fondé sur les données disponibles', 'La couverture peut varier selon la saison et la disponibilité des fournisseurs. Les informations absentes ne sont pas remplacées par des estimations présentées comme des faits.'],
      ['Explorer les clubs et les matchs', 'Les pages de compétition, d’équipe et de match permettent de passer du classement au calendrier puis aux statistiques détaillées lorsqu’elles existent.'],
    ],
    links: [['/competition/ligue-1', 'Page de la compétition'], ['/classements', 'Classements'], ['/guides-football', 'Articles de football']],
  },
  '/ligue-des-champions': {
    title: 'Ligue des Champions : résultats et calendrier',
    intro: 'Retrouvez les rencontres de Ligue des Champions disponibles, leur calendrier, leurs résultats et les analyses publiées par Proba Match.',
    sections: [
      ['Phase de championnat et phases finales', 'La compétition peut comporter plusieurs phases. La fiche de chaque rencontre précise le contexte lorsqu’il est disponible dans les données synchronisées.'],
      ['Des statistiques avec leur périmètre', 'Les statistiques avancées ne sont affichées que lorsqu’une source les transmet et que leur périmètre est identifiable.'],
    ],
    links: [['/competition/ligue-des-champions', 'Page de la compétition'], ['/matchs', 'Matchs disponibles'], ['/guides-football', 'Actualité européenne']],
  },
  '/statistiques-football': {
    title: 'Statistiques football',
    intro: 'Comprenez et comparez les statistiques football disponibles : buts, tirs, possession, xG, passes, duels et performances individuelles.',
    sections: [
      ['Des chiffres accompagnés de leur périmètre', 'Une statistique n’a de sens qu’avec sa source, sa période et son niveau de couverture. Proba Match conserve les valeurs absentes comme indisponibles.'],
      ['Des comparaisons lisibles', 'Les fiches de matchs et les profils de joueurs regroupent les indicateurs disponibles sans transformer une estimation en certitude.'],
    ],
    links: [['/lexique-football', 'Lexique des statistiques'], ['/matchs', 'Fiches de matchs'], ['/joueurs', 'Profils des joueurs'], ['/methodologie', 'Méthodologie']],
  },
  '/compositions-probables': {
    title: 'Compositions probables et compositions officielles',
    intro: 'Consultez les compositions disponibles avant et pendant les matchs, en distinguant les informations probables des compositions officiellement publiées.',
    sections: [
      ['Probable ne veut pas dire officiel', 'Une composition annoncée avant la rencontre est identifiée comme probable. Elle ne devient officielle qu’après confirmation par une source disponible.'],
      ['Une information susceptible d’évoluer', 'Blessures, suspensions, choix tactiques et changements de dernière minute peuvent modifier une composition avant le coup d’envoi.'],
    ],
    links: [['/matchs', 'Matchs avec compositions'], ['/equipes', 'Pages équipes'], ['/sources-donnees', 'Sources et limites']],
  },
  '/mercato-football': {
    title: 'Mercato football',
    intro: 'Retrouvez les articles et analyses consacrés aux transferts, avec une distinction claire entre information confirmée, intérêt rapporté et rumeur.',
    sections: [
      ['Prudence sur les transferts', 'Une rumeur ne constitue pas une confirmation. Les articles doivent préciser leur niveau de certitude et s’appuyer sur une source identifiable.'],
      ['Relier l’actualité aux profils', 'Lorsque les données sont disponibles, les articles renvoient vers les pages des clubs, des joueurs et des compétitions concernés.'],
    ],
    links: [['/guides-football', 'Articles de football'], ['/equipes', 'Clubs du catalogue'], ['/joueurs', 'Profils joueurs'], ['/sources-donnees', 'Sources des données']],
  },
} as const;

export type PillarPath = keyof typeof pillarDefinitions;

export async function SeoPillarPage({ path }: { path: PillarPath }) {
  const definition = pillarDefinitions[path];
  const data = await getDataset();
  const recentMatches = [...data.matches]
    .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff))
    .slice(0, 5);
  const teamById = new Map(data.teams.map((team) => [team.id, team]));

  return (
    <section className="page reading-page">
      <Breadcrumbs items={[{ name: definition.title, href: path }]} real={data.source !== 'demo'} />
      <h1>{definition.title}</h1>
      <p className="intro-text">{definition.intro}</p>
      <div className="reading-content">
        {definition.sections.map(([heading, body]) => (
          <section className="card padded" key={heading}>
            <h2>{heading}</h2>
            <p>{body}</p>
          </section>
        ))}
        <section className="card padded">
          <h2>Accès rapides</h2>
          <nav className="internal-link-list" aria-label={`Liens liés à ${definition.title}`}>
            {definition.links.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}
          </nav>
        </section>
        {recentMatches.length > 0 && (
          <section className="card padded">
            <h2>Rencontres récemment disponibles</h2>
            <ul>
              {recentMatches.map((match) => {
                const home = teamById.get(match.homeId)?.name ?? 'Équipe à domicile';
                const away = teamById.get(match.awayId)?.name ?? 'Équipe à l’extérieur';
                return <li key={match.id}><Link href={`/match/${match.slug}`}>{home} – {away}</Link></li>;
              })}
            </ul>
          </section>
        )}
      </div>
    </section>
  );
}
