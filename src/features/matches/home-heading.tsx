import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { LocalTime } from '@/components/local-time';
import type { Match, Team } from '@/types/football';

export function HomeHeading({ fixture, teams }: { fixture?: Match; teams?: Team[] }) {
  const home = teams?.find((t) => t.id === fixture?.homeId);
  const away = teams?.find((t) => t.id === fixture?.awayId);
  return (
    <div className="scoreboard-intro">
      <h1>Matchs de football : scores, calendrier et analyses</h1>
      {fixture && home && away && (
        <Link prefetch={false} href={'/match/' + fixture.slug} className="kickoff-preview">
          <span>À venir au calendrier</span>
          <strong>
            {home.name} – {away.name}
          </strong>
          <span>
            <LocalTime iso={fixture.kickoff} date compactDate /> ·{' '}
            <LocalTime iso={fixture.kickoff} />
          </span>
          <ArrowUpRight size={17} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
