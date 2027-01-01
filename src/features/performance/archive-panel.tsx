import type { archiveReport } from '@/services/archive-report';
import type { Dataset } from '@/types/football';
import { reportProps } from './report';
import { Performance } from './performance';

export function ArchivePanel({
  data,
  report,
  publicReport = false,
}: {
  data: Dataset;
  report: Awaited<ReturnType<typeof archiveReport>>;
  publicReport?: boolean;
}) {
  if (report.state !== 'available')
    return (
      <div className="page">
        <h1>Bilan des prédictions indisponible</h1>
        <p role="status">
          {report.state === 'catalogue'
            ? 'Catalogue de rencontres indisponible. Impossible de rapprocher les résultats.'
            : report.state === 'unconfigured'
              ? 'Les archives ne sont pas accessibles dans cet environnement.'
              : 'Lecture temporairement impossible. Le nombre de prédictions évaluées est inconnu.'}
        </p>
      </div>
    );
  const { counts: c, rows } = report;
  return (
    <Performance
      {...reportProps(data, rows)}
      publicReport={publicReport}
      demo={false}
      archiveNote={
        c.total === 0
          ? 'Aucune prédiction initiale enregistrée dans les archives consultées.'
          : `Sur ${c.total} archives initiales, exclusions par premier motif : justificatifs insuffisants ${c.missingEvidence}, entrées reconstruites ${c.reconstructed}, identité ou saison incertaine ${c.identity}, chronologie ou horaire incompatible ${c.invalidTime}, résultat réglementaire non confirmé ${c.unconfirmed}, résultat non relié ${c.unlinked}.`
      }
    />
  );
}
