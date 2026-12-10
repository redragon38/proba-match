'use client';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  CircleDot,
  Download,
  Globe2,
  Menu,
  Mail,
  Moon,
  Newspaper,
  Search,
  Star,
  Sun,
  Trophy,
  X,
  Zap,
  Users,
  Shield,
} from 'lucide-react';
import { CompetitionBadge } from './ui';
import { QuickSearch } from './quick-search';
import { emitAnalytics } from '@/lib/analytics';
import { usePreference } from '@/lib/preferences';
const navigation = [
  { href: '/', label: 'Accueil', icon: Globe2 },
  { href: '/matchs', label: 'Tous les matchs', icon: CircleDot },
  { href: '/analyses', label: 'Analyses & prédictions', icon: Zap },
  { href: '/guides-football', label: 'Articles', icon: Newspaper },
  { href: '/live', label: 'En direct', icon: Activity },
  { href: '/competitions', label: 'Compétitions', icon: Trophy },
  { href: '/classements', label: 'Classements', icon: Trophy },
  { href: '/equipes', label: 'Équipes', icon: Shield },
  { href: '/joueurs', label: 'Joueurs', icon: Users },
  { href: '/comparateur/equipes', label: 'Comparateur', icon: ArrowLeftRight },
  { href: '/favoris', label: 'Mes favoris', icon: Star },
  { href: '/recherche', label: 'Recherche', icon: Search },
  { href: '/contact', label: 'Contact', icon: Mail },
];
type InstallPrompt = Event & {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export function Shell({
  children,
  year,
  leagues,
  liveCount = 0,
}: {
  children: React.ReactNode;
  year: number;
  leagues: { flag: string; name: string; slug: string; logo?: string }[];
  liveCount?: number;
}) {
  const pathname = usePathname();
  const [menu, setMenu] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const articlesActive =
    pathname === '/guides-football' || pathname.startsWith('/guides-football/');
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const [theme, setTheme] = usePreference('matchscore-theme', 'dark');
  const [density] = usePreference('matchscore-density', 'comfortable');
  const matchesActive = pathname === '/matchs' || pathname.startsWith('/match/');
  useEffect(() => {
    if (pathname.startsWith('/match/')) emitAnalytics('match_opened');
    else if (pathname.startsWith('/equipe/')) emitAnalytics('team_opened');
    else if (pathname.startsWith('/joueur/')) emitAnalytics('player_opened');
    else if (pathname === '/analyses') emitAnalytics('analysis_opened');
    else if (pathname === '/bilan-predictions') emitAnalytics('prediction_report_viewed');
  }, [pathname]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
      document.documentElement.dataset.density = density;
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme, density]);
  useEffect(() => {
    if (!menu) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sidebar.current?.querySelector<HTMLAnchorElement>('a')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenu(false);
        (menuTrigger.current ?? menuButton.current)?.focus();
        return;
      }
      if (event.key === 'Tab') {
        const focusable = sidebar.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled])',
        );
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);
  useEffect(() => {
    const mode = window.matchMedia('(display-mode: standalone)');
    const syncMode = () =>
      setInstalled(
        mode.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
      );
    const capture = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPrompt);
    };
    const finish = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setShowInstallHelp(false);
    };

    syncMode();
    mode.addEventListener('change', syncMode);
    window.addEventListener('beforeinstallprompt', capture);
    window.addEventListener('appinstalled', finish);
    return () => {
      mode.removeEventListener('change', syncMode);
      window.removeEventListener('beforeinstallprompt', capture);
      window.removeEventListener('appinstalled', finish);
    };
  }, []);

  async function installApp() {
    if (installPrompt) {
      setInstallPrompt(null);
      try {
        const choice = await installPrompt.prompt();
        if (choice.outcome === 'accepted') setShowInstallHelp(false);
        return;
      } catch {
        setShowInstallHelp(true);
      }
    } else {
      setShowInstallHelp((visible) => !visible);
    }
  }

  function toggleTheme() {
    const value = document.documentElement.dataset.theme !== 'dark';
    document.documentElement.dataset.theme = value ? 'dark' : 'light';
    setTheme(value ? 'dark' : 'light');
  }
  return (
    <>
      <a className="skip-link" href="#main">
        Aller au contenu
      </a>
      <header className="topbar">
        <Link href="/" className="brand" aria-label="Proba Match — Accueil">
          <Image
            className="brand-logo brand-dark"
            src="/brand/proba-match-logo-dark.webp"
            alt="Proba Match"
            width={676}
            height={128}
            sizes="(max-width: 600px) 1px, 236px"
            loading="eager"
          />
          <Image
            className="brand-logo brand-light"
            src="/brand/proba-match-logo-light.webp"
            alt="Proba Match"
            width={558}
            height={134}
            sizes="(max-width: 600px) 1px, 236px"
            loading="lazy"
          />
          <Image
            className="brand-icon"
            src="/brand/proba-match-icon-192.png"
            alt="Proba Match"
            width={48}
            height={48}
            sizes="48px"
            loading="eager"
          />
        </Link>
        <nav className="top-nav" aria-label="Navigation principale">
          <Link href="/matchs">Matchs</Link>
          <Link href="/competitions">Compétitions</Link>
          <Link href="/analyses">Analyses & prédictions</Link>
        </nav>
        <div className="header-actions">
          <QuickSearch />
          <button className="icon-button" onClick={toggleTheme} aria-label="Changer le thème">
            <Sun size={19} className="theme-sun" />
            <Moon size={19} className="theme-moon" />
          </button>
          <Link href="/favoris" className="icon-button" aria-label="Mes favoris">
            <Star size={19} />
          </Link>
          <button
            ref={menuButton}
            className="icon-button mobile-menu"
            onClick={(event) => {
              menuTrigger.current = event.currentTarget;
              setMenu(!menu);
            }}
            aria-label={menu ? 'Fermer le menu' : 'Ouvrir le menu'}
            aria-controls="site-sidebar"
            aria-expanded={menu}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </div>
      </header>
      <div className="app-layout">
        {menu && (
          <button
            className="menu-backdrop"
            aria-label="Fermer le menu"
            onClick={() => setMenu(false)}
          />
        )}
        <aside ref={sidebar} id="site-sidebar" className={`sidebar ${menu ? 'is-open' : ''}`}>
          <div className="sidebar-label">LE TERRAIN DE JEU</div>
          <nav aria-label="Navigation secondaire">
            {navigation.map((item) => (
              <Link
                key={item.href}
                onClick={() => setMenu(false)}
                className={`side-link ${pathname === item.href || (item.href === '/guides-football' && pathname.startsWith('/guides-football/')) ? 'active' : ''}`}
                aria-current={pathname === item.href ? 'page' : undefined}
                href={item.href}
              >
                <item.icon size={18} />
                {item.label}
                {item.href === '/live' && liveCount > 0 && (
                  <span className="count-pill">{liveCount}</span>
                )}
              </Link>
            ))}
          </nav>
          {!installed && (
            <div className="mobile-install">
              <button
                type="button"
                className="side-link"
                aria-expanded={showInstallHelp}
                aria-controls="mobile-install-help"
                onClick={() => void installApp()}
              >
                <Download size={18} />
                Installer Proba Match
              </button>
              <div id="mobile-install-help" hidden={!showInstallHelp}>
                <p>
                  <strong>iPhone</strong> · Dans Safari, ouvre Partager, puis Sur l’écran d’accueil.
                </p>
                <p>
                  <strong>Android</strong> · Dans Chrome, ouvre le menu ⋮, puis Ajouter à l’écran
                  d’accueil ou Installer l’application.
                </p>
              </div>
            </div>
          )}
          <div className="sidebar-label leagues-label">
            À EXPLORER{' '}
            <Link href="/competitions" aria-label="Voir toutes les compétitions">
              +
            </Link>
          </div>
          <nav aria-label="Compétitions">
            {leagues.map((league) => (
              <Link
                key={league.slug}
                className="league-link"
                href={`/competition/${league.slug}`}
                onClick={() => setMenu(false)}
              >
                <CompetitionBadge competition={league} size={24} />
                {league.name}
                <ChevronRight size={13} />
              </Link>
            ))}
          </nav>
          <div className="sidebar-label">LE LABORATOIRE</div>
          <Link className="side-link" href="/methodologie" onClick={() => setMenu(false)}>
            <CircleHelp size={18} />
            Notre méthodologie
          </Link>
          <Link className="side-link" href="/parametres" onClick={() => setMenu(false)}>
            <CircleHelp size={18} />
            Paramètres
          </Link>
          <div className="sidebar-promo">
            <Zap size={20} />
            <h3>
              Le football mérite
              <br />
              plus qu’un score.
            </h3>
            <p>
              Des données, du contexte.
              <br />
              Et un peu d’avance.
            </p>
            <Link href="/methodologie" onClick={() => setMenu(false)}>
              Découvrez notre approche <ArrowUpRight size={14} />
            </Link>
          </div>
          <div className="sidebar-bottom">Gratuit. Indépendant. Transparent.</div>
        </aside>
        <main id="main">
          {children}
          <footer>
            <span>© {year} Proba Match · Le football, éclairé par les données.</span>
            <nav>
              <Link href="/a-propos">À propos</Link>
              <Link href="/methodologie">Méthodologie</Link>
              <Link href="/analyses">Analyses</Link>
              <Link href="/bilan-predictions">Bilan des prédictions</Link>
              <Link href="/comprendre-probabilites">Comprendre les probabilités</Link>
              <Link href="/lexique-football">Lexique football</Link>
              <Link href="/guides-football">Guides du football</Link>
              <a href="/rss.xml">Flux RSS des articles</a>
              <Link href="/sources-donnees">Sources des données</Link>
              <Link href="/confidentialite">Confidentialité</Link>
              <Link href="/cookies">Cookies</Link>
              <Link href="/mentions-legales">Mentions légales</Link>
              <Link href="/contact">Contact</Link>
            </nav>
            <p>
              Les projections présentées sont des estimations statistiques et ne garantissent aucun
              résultat sportif.
            </p>
          </footer>
        </main>
      </div>
      <nav className="mobile-bottom" aria-label="Navigation mobile">
        <Link
          href="/"
          onClick={() => setMenu(false)}
          aria-current={pathname === '/' ? 'page' : undefined}
        >
          <Globe2 size={20} />
          Accueil
        </Link>
        <Link
          href="/matchs"
          onClick={() => setMenu(false)}
          aria-current={matchesActive ? 'page' : undefined}
        >
          <CircleDot size={20} />
          Matchs
        </Link>
        <Link
          href="/live"
          onClick={() => setMenu(false)}
          aria-current={pathname === '/live' ? 'page' : undefined}
        >
          <Activity size={20} />
          Direct {liveCount > 0 && <span className="mobile-live-count">{liveCount}</span>}
        </Link>
        <Link
          href="/guides-football"
          onClick={() => setMenu(false)}
          aria-current={articlesActive ? 'page' : undefined}
        >
          <Newspaper size={20} />
          Articles
        </Link>
        <button
          onClick={(event) => {
            menuTrigger.current = event.currentTarget;
            setMenu(!menu);
          }}
          aria-expanded={menu}
          aria-controls="site-sidebar"
          aria-label={menu ? 'Fermer le menu Plus' : 'Ouvrir le menu Plus'}
        >
          {menu ? <X size={20} /> : <Menu size={20} />}
          Plus
        </button>
      </nav>
    </>
  );
}
