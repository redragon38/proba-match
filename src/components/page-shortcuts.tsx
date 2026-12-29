import Link from 'next/link';
export function PageShortcuts({
  page,
  pages,
  href,
}: {
  page: number;
  pages: number;
  href: (n: number) => string;
}) {
  if (pages < 5) return null;
  const steps = [
    ...new Set([1, Math.ceil(pages / 4), Math.ceil(pages / 2), Math.ceil((3 * pages) / 4), pages]),
  ].filter((n) => Math.abs(n - page) > 1);
  return (
    <nav
      aria-label="Accès rapide aux pages"
      style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 12 }}
    >
      {steps.map((n) => (
        <Link key={n} className="button secondary" prefetch={false} href={href(n)}>
          Page {n}
        </Link>
      ))}
    </nav>
  );
}
