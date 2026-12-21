export function HomeHeading() {
  return (
    <div className="page-heading home-heading">
      <div>
        <span className="eyebrow">LE FOOTBALL, ÉCLAIRÉ PAR LES DONNÉES</span>
        <h1>Matchs de football : scores, calendrier et analyses</h1>
        <p>Explorez les rencontres et leurs statistiques sur Proba Match.</p>
      </div>
      <svg className="pitch-mark" viewBox="0 0 220 140" aria-hidden="true" focusable="false">
        <g fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="12" y="12" width="196" height="116" rx="3" />
          <path d="M110 12v116 M12 39h30v62H12 M208 39h-30v62h30 M12 53h12v34H12 M208 53h-12v34h12" />
          <circle cx="110" cy="70" r="20" />
          <path d="M42 54a19 19 0 0 1 0 32 M178 54a19 19 0 0 0 0 32" />
        </g>
        <g fill="currentColor">
          <circle cx="110" cy="70" r="2.5" />
          <circle cx="34" cy="70" r="2" />
          <circle cx="186" cy="70" r="2" />
        </g>
      </svg>
    </div>
  );
}
