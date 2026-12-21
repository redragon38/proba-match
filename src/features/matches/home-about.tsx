import Link from 'next/link';

export function HomeAbout() {
  return (
    <section className="home-explainer" aria-labelledby="about-proba">
      <div>
        <span className="eyebrow">COMPRENDRE PROBA MATCH</span>
        <h2 id="about-proba">Que propose Proba Match ?</h2>
        <p>
          Proba Match rassemble les scores, calendriers et statistiques de football disponibles.
          Lorsque l’historique le permet, son modèle Elo–Poisson estime les probabilités des issues
          et des scores avant le match. Ces estimations restent incertaines.
        </p>
      </div>
      <nav aria-label="Comprendre les données et le modèle">
        <Link href="/methodologie">
          Méthodologie <span aria-hidden="true">→</span>
        </Link>
        <Link href="/sources-donnees">
          Sources des données <span aria-hidden="true">→</span>
        </Link>
        <Link href="/bilan-predictions">
          Bilan des prédictions <span aria-hidden="true">→</span>
        </Link>
      </nav>
    </section>
  );
}
