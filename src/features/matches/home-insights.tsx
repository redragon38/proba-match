import { upcomingSelection } from '@/services/football/match-selection';
import Link from 'next/link';
import type { Dataset, Prediction } from '@/types/football';
import { SectionTitle, TeamBadge, Form } from '@/components/ui';
import { homeFormLeaders } from '@/services/statistics';
import { MatchCard } from './match-card';
export async function HomeInsights({
  data,
  predictions,
}: {
  data: Dataset;
  predictions: Record<string, Prediction>;
}) {
  const forms = homeFormLeaders(data);
  const featured = upcomingSelection(data, undefined, data.matches.length)
    .filter((m) => predictions[m.id])
    .sort((a, b) => predictions[b.id].confidence - predictions[a.id].confidence)
    .slice(0, 3);
  return (
    <div className="page home-insights">
      <SectionTitle
        title="Les équipes en forme"
        eyebrow="LES CINQ DERNIERS MATCHS DISPONIBLES"
        href="/equipes"
      />
      <div className="insights-grid">
        {forms.map(({ team, form, points, goals }) => (
          <Link key={team.id} href={`/equipe/${team.slug}`} className="card form-club">
            <TeamBadge team={team} size={42} />
            <div>
              <h3>{team.name}</h3>
              <p>
                {goals} buts · {points} points / 15
              </p>
              <Form values={form} />
            </div>
            <b>{points}</b>
          </Link>
        ))}
      </div>
      {!forms.length && (
        <p className="data-note">
          Au moins cinq résultats par équipe sont nécessaires pour comparer leur forme.
        </p>
      )}
      <SectionTitle
        title="L’analyse avant le coup d’envoi"
        eyebrow="RENCONTRES AVEC HISTORIQUE SUFFISANT"
      />
      <div className="sport-card-grid">
        {featured.map((m) => (
          <MatchCard
            key={m.id}
            match={m}
            teams={data.teams}
            competition={data.competitions.find((c) => c.id === m.competitionId)}
            prediction={predictions[m.id]}
          />
        ))}
      </div>
      <section className="card reading-entry" aria-labelledby="reading-entry-title">
        <div>
          <h2 id="reading-entry-title">Les probabilités, en clair</h2>
          <p>
            Une équipe favorite peut perdre. Découvrez comment lire les scores possibles, les buts
            attendus et la qualité des données.
          </p>
        </div>
        <Link href="/comprendre-probabilites" className="button">
          Lire le guide →
        </Link>
      </section>
      <section className="card reading-entry" aria-labelledby="winter-break-title">
        <div>
          <h2 id="winter-break-title">Trêve hivernale : dates de reprise</h2>
          <p>Les dates de pause et de reprise de la Ligue 1, de la Bundesliga et de la Premier League.</p>
        </div>
        <Link href="/guides-football/treve-hivernale-football-2026-2027-dates-reprise-ligue-1-europe" className="button">
          Voir les dates →
        </Link>
      </section>
    </div>
  );
}
