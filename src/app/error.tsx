'use client';
import Link from 'next/link';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="page empty" role="alert">
      <h1>Chargement impossible</h1>
      <p>Nous n’avons pas pu charger ces informations.</p>
      <button className="button" onClick={reset}>
        Réessayer
      </button>
      <Link prefetch={false} className="text-link" href="/">
        Retour à l’accueil
      </Link>
    </div>
  );
}
