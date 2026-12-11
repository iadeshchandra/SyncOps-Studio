import { lazy, Suspense, useEffect, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, Menu, Wrench, X } from 'lucide-react';
import { useSiteConfig, waitForPaintWindow } from '../lib/siteConfig';
import { NAV_LINKS } from '../data/content';
import { useHireModal } from './HireModal';

/**
 * The Tools mega menu is lazy: it drags the full tools + extensions
 * datasets (~135 KB of source) behind it, and none of that may gate the
 * hero's first paint. The chunk preloads in the paint window (idle), so
 * it is resident long before a visitor reaches for the menu; until then
 * the desktop trigger renders identically, just inert.
 */
const loadToolsMenu = () => import('./ToolsMenu');
const ToolsMenuDesktop = lazy(() =>
  loadToolsMenu().then((m) => ({ default: m.ToolsMenuDesktop })),
);
const ToolsMenuMobile = lazy(() =>
  loadToolsMenu().then((m) => ({ default: m.ToolsMenuMobile })),
);

function ToolsMenuTriggerFallback() {
  return (
    <button
      type="button"
      aria-haspopup="true"
      aria-expanded={false}
      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-1 text-[13px] font-semibold text-slate-100 transition-colors hover:text-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
    >
      <Wrench className="h-3.5 w-3.5 text-emerald-400" />
      Tools
      <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
    </button>
  );
}

const JUMPS = [
  { label: 'Auditor', to: '#auditor' },
  { label: 'Calculator', to: '#calculator' },
  { label: 'Pipeline', to: '#pipeline' },
  { label: 'Proof', to: '#cases' },
  { label: 'Pricing', to: '#pricing' },
];

/** Anchor jump that works from any route: scrolls in place on `/`,
 *  otherwise navigates home first, then scrolls. */
function JumpLink({
  to,
  className,
  onNavigate,
  children,
}: {
  to: string;
  className?: string;
  onNavigate?: () => void;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    onNavigate?.();
    if (pathname !== '/') {
      navigate(`/${to}`);
      let tries = 0;
      const t = window.setInterval(() => {
        const el = document.querySelector(to);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          window.clearInterval(t);
        }
        tries += 1;
        if (tries > 40) window.clearInterval(t);
      }, 100);
    } else {
      // Same-page: poll briefly (~2s) like the cross-route path — the
      // target may sit on a DeferredSection placeholder that swaps for
      // the mounted section a beat after the first scroll lands.
      let tries = 0;
      const t = window.setInterval(() => {
        const el = document.querySelector(to);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          window.clearInterval(t);
        }
        tries += 1;
        if (tries > 20) window.clearInterval(t);
      }, 100);
    }
  };

  return (
    <a href={to} onClick={handle} className={className}>
      {children}
    </a>
  );
}

function LogoMark() {
  return (
    <svg viewBox="0 0 40 40" className="h-9 w-9 shrink-0" aria-hidden="true">
      <rect x="1.5" y="1.5" width="37" height="37" rx="9" className="fill-slate-900" stroke="#334155" strokeWidth="1.5" />
      <path
        d="M6 22h6l3-8 4 14 3-10 2 4h10"
        fill="none"
        stroke="#34d399"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function Header() {
  const [open, setOpen] = useState(false);
  const { openHireModal } = useHireModal();
  const { config } = useSiteConfig();
  const navLinks = config.navLinks ?? NAV_LINKS;
  const close = () => setOpen(false);

  // Preload the lazy Tools menu chunk once the first paint is done.
  useEffect(() => {
    let cancelled = false;
    void waitForPaintWindow().then(() => {
      if (!cancelled) void loadToolsMenu();
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const navLinkCls =
    'text-[13px] font-medium text-slate-400 transition-colors hover:text-slate-100';

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-emerald-500 focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-slate-950"
      >
        Skip to content
      </a>
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5" aria-label="SyncOps Studio home">
          <LogoMark />
          <span className="text-[15px] font-black tracking-tight text-slate-50">
            SyncOps <span className="text-emerald-400">Studio</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-6 lg:flex" aria-label="Primary">
          <Suspense fallback={<ToolsMenuTriggerFallback />}>
            <ToolsMenuDesktop />
          </Suspense>
          {navLinks.map((l) => (
            <Link key={l.to} to={l.to} className={navLinkCls}>
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-3 lg:flex">
          <button
            type="button"
            onClick={() => openHireModal()}
            title="Start a project"
            className="flex items-center gap-2 rounded-md border border-slate-800/80 bg-slate-900/60 px-3 py-1.5 transition-colors hover:border-emerald-700/60"
          >
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse-dot" />
            <span className="font-mono text-[10px] tracking-[0.14em] text-emerald-300 hidden xl:inline">
              ACCEPTING NEW PROJECTS
            </span>
            <span className="font-mono text-[10px] tracking-[0.14em] text-emerald-300 xl:hidden">
              LIVE
            </span>
          </button>
          <JumpLink
            to="#auditor"
            className="inline-flex items-center justify-center rounded-md bg-emerald-500 px-4 py-2 text-[13px] font-bold text-slate-950 transition-all hover:bg-emerald-400 hover:shadow-[0_0_24px_rgba(52,211,153,0.35)]"
          >
            Audit My Tracking
          </JumpLink>
          <Link
            to="/client/login"
            className="inline-flex items-center justify-center rounded-md border border-slate-700 bg-slate-900/60 px-4 py-2 text-[13px] font-semibold text-slate-200 transition-all hover:border-slate-500 hover:bg-slate-800/70"
          >
            Client Portal
          </Link>
        </div>

        <button
          type="button"
          className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-slate-800 text-slate-300 lg:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <div className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-slate-800/80 bg-slate-950/95 backdrop-blur-xl lg:hidden">
          <nav className="space-y-1 px-4 py-4" aria-label="Mobile">
            {JUMPS.map((j) => (
              <JumpLink
                key={j.to}
                to={j.to}
                onNavigate={close}
                className="block rounded-md px-3 py-3 text-sm font-medium text-slate-300 hover:bg-slate-900 hover:text-white"
              >
                {j.label}
              </JumpLink>
            ))}
            <Suspense fallback={null}>
              <ToolsMenuMobile onNavigate={close} />
            </Suspense>
            {navLinks.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                onClick={close}
                className="block rounded-md px-3 py-3 text-sm font-medium text-slate-300 hover:bg-slate-900 hover:text-white"
              >
                {l.label}
              </Link>
            ))}
            <button
              type="button"
              onClick={() => { close(); openHireModal(); }}
              className="flex w-full items-center gap-2 rounded-md px-3 py-3 text-left font-mono text-xs tracking-[0.14em] text-emerald-300 hover:bg-slate-900"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse-dot" />
              ACCEPTING NEW PROJECTS — START ONE
            </button>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => { close(); openHireModal(); }}
                className="flex-1 rounded-md bg-emerald-500 px-4 py-3 text-center text-sm font-bold text-slate-950"
              >
                Start a project
              </button>
              <JumpLink
                to="#auditor"
                onNavigate={close}
                className="flex-1 rounded-md border border-slate-700 bg-slate-900/60 px-4 py-3 text-center text-sm font-semibold text-slate-200"
              >
                Audit My Tracking
              </JumpLink>
            </div>
            <Link
              to="/client/login"
              onClick={close}
              className="block rounded-md px-3 py-3 text-center text-sm font-medium text-slate-400 hover:bg-slate-900 hover:text-white"
            >
              Client Portal
            </Link>
          </nav>
        </div>
      )}
    </header>
    </>
  );
}
