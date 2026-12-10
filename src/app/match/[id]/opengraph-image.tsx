import { ImageResponse } from 'next/og';
import { getDataset } from '@/services/football';
import { getPredictions } from '@/services/predictions';
import { matchDateLabel } from '@/lib/match-facts';
import { validResult } from '@/prediction-engine/availability';
import { isUpcoming } from '@/services/football/match-selection';
import { probabilityPercentages } from '@/lib/probability-format';

export const alt = 'Fiche de match — Proba Match';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const revalidate = 300;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getDataset();
  const match = data.matches.find((row) => row.slug === id || row.id === id);
  if (!match)
    return new ImageResponse(<div style={{ display: 'flex', padding: 80 }}>Proba Match</div>, size);
  const home = data.teams.find((team) => team.id === match.homeId)!;
  const away = data.teams.find((team) => team.id === match.awayId)!;
  const competition = data.competitions.find((item) => item.id === match.competitionId);
  if (!home || !away)
    return new ImageResponse(<div style={{ display: 'flex', padding: 80 }}>Proba Match</div>, size);
  const prediction =
    data.source !== 'demo' && isUpcoming(match)
      ? (await getPredictions(data, new Set([match.id]), false))[match.id]
      : undefined;
  const score = validResult(match) ? `${match.homeScore} – ${match.awayScore}` : null;
  const date = matchDateLabel(match) ?? 'Date à confirmer';
  const status =
    match.status === 'finished'
      ? score
        ? 'Résultat final'
        : 'Score final indisponible'
      : match.status === 'live'
        ? 'Match en cours'
        : match.status === 'postponed'
          ? 'Match reporté'
          : match.status === 'cancelled'
            ? 'Match annulé'
            : match.status === 'abandoned'
              ? 'Match abandonné'
              : 'Fiche de la rencontre';
  const percentages = prediction
    ? probabilityPercentages(prediction.home, prediction.draw, prediction.away)
    : null;
  const badge = (team: typeof home) => (
    <div
      style={{
        display: 'flex',
        width: 150,
        height: 150,
        borderRadius: 75,
        alignItems: 'center',
        justifyContent: 'center',
        background: team.color || '#163b32',
        fontSize: 42,
        fontWeight: 800,
        overflow: 'hidden',
      }}
    >
      {team.short.slice(0, 3)}
    </div>
  );
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        padding: '54px 68px',
        color: '#f5faf8',
        background: '#0d1517',
        fontFamily: 'sans-serif',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          color: '#6fe0a8',
          fontSize: 26,
          fontWeight: 700,
        }}
      >
        <span>PROBA MATCH</span>
        <span>{competition?.name ?? 'Football'}</span>
      </div>
      <div
        style={{
          display: 'flex',
          flex: 1,
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 34,
        }}
      >
        <div
          style={{
            display: 'flex',
            width: 430,
            flexDirection: 'column',
            alignItems: 'center',
            gap: 18,
            textAlign: 'center',
          }}
        >
          {badge(home)}
          <span style={{ fontSize: home.name.length > 24 ? 38 : 48, fontWeight: 800 }}>
            {home.name}
          </span>
        </div>
        <span style={{ fontSize: 44, color: '#f5faf8', flexShrink: 0 }}>{score ?? '–'}</span>
        <div
          style={{
            display: 'flex',
            width: 430,
            flexDirection: 'column',
            alignItems: 'center',
            gap: 18,
            textAlign: 'center',
          }}
        >
          {badge(away)}
          <span style={{ fontSize: away.name.length > 24 ? 38 : 48, fontWeight: 800 }}>
            {away.name}
          </span>
        </div>
      </div>
      {percentages ? (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 42, fontSize: 27 }}>
          <span>
            {home.short} {percentages[0]} %
          </span>
          <span>Nul {percentages[1]} %</span>
          <span>
            {away.short} {percentages[2]} %
          </span>
        </div>
      ) : (
        <div style={{ display: 'flex', justifyContent: 'center', fontSize: 26 }}>{status}</div>
      )}
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          marginTop: 20,
          color: '#a8b7b5',
          fontSize: 22,
        }}
      >
        {percentages ? `Estimations avant-match · ${date}` : date}
      </div>
    </div>,
    size,
  );
}
