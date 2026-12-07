import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  Braces,
  ChevronDown,
  Coins,
  Droplets,
  Link2,
  Radar,
  ScanSearch,
  ShieldCheck,
  TrendingDown,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { usePublicTools, type PublicTool } from '../lib/tools';
import { cx } from '../lib/format';
import { usePublicExtensions } from '../lib/extensions';
import { extensionPath, type ExtensionRecord } from '../data/extensions';
import { ExtensionIcon } from './ExtensionCard';

/**
 * The header Tools mega menu — structural code on purpose: it is NOT part
 * of the console-editable nav links, so it can never be shadowed or
 * deleted from the console. It lists LIVE tools only, from the merged
 * list (console-saved visibility over code defaults): a hidden or
 * coming-soon tool never appears here, even as a row.
 */

const ICONS: Record<string, LucideIcon> = {
  'lost-conversions-calculator': TrendingDown,
  'utm-builder': Link2,
  'datalayer-validator': Braces,
  'tracking-checker': Radar,
  'consent-mode-checker': ShieldCheck,
  'sgtm-cost-estimator': Coins,
  'signal-leakage-estimator': Droplets,
  'pixel-auditor': ScanSearch,
};

function iconFor(tool: PublicTool): LucideIcon {
  return ICONS[tool.slug] ?? Wrench;
}

function ToolRow({ tool, onNavigate }: { tool: PublicTool; onNavigate?: () => void }) {
  const Icon = iconFor(tool);
  const inner = (
    <>
      <span className="icon-chip h-9 w-9 shrink-0">
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-slate-100">
          {tool.name}
          {tool.status !== 'live' && (
            <span className="rounded-full border border-slate-700 px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-slate-400">
              {tool.phase}
            </span>
          )}
        </span>
        <span className="mt-0.5 block truncate text-xs text-slate-400">{tool.benefit}</span>
      </span>
    </>
  );
  const cls = 'flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2.5';
  if (tool.status !== 'live') {
    return <div className={cx(cls, 'cursor-default opacity-70')} aria-disabled="true">{inner}</div>;
  }
  return (
    <Link
      to={`/tools/${tool.slug}`}
      onClick={onNavigate}
      className={cx(cls, 'transition-colors hover:bg-slate-900 hover:text-white')}
    >
      {inner}
    </Link>
  );
}

/**
 * Extensions section — generated from the live extension records via
 * usePublicExtensions() (console records over code defaults, hidden and
 * archived filtered out). Nothing here is hard-coded per extension: a
 * record shown in the console appears here with its own name + tagline,
 * and hiding or archiving it removes it from this menu in the same move.
 */
function ExtensionRow({
  rec,
  onNavigate,
}: {
  rec: ExtensionRecord;
  onNavigate?: () => void;
}) {
  return (
    <Link
      to={extensionPath(rec)}
      onClick={onNavigate}
      className="flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-slate-900 hover:text-white"
    >
      <ExtensionIcon rec={rec} className="h-9 w-9 shrink-0" />
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-semibold text-slate-100">
          {rec.identity.name}
        </span>
        <span className="mt-0.5 block truncate text-xs text-slate-400">
          {rec.identity.tagline}
        </span>
      </span>
    </Link>
  );
}

function HeroCard({ tool, onNavigate }: { tool: PublicTool; onNavigate?: () => void }) {
  const Icon = iconFor(tool);
  return (
    <Link
      to={`/tools/${tool.slug}`}
      onClick={onNavigate}
      className="group rounded-lg border border-emerald-400/25 bg-emerald-400/[0.06] p-4 transition-colors hover:border-emerald-400/50 hover:bg-emerald-400/[0.1]"
    >
      <span className="flex items-center justify-between">
        <span className="icon-chip h-10 w-10">
          <Icon className="h-5 w-5" />
        </span>
        <ArrowRight className="h-4 w-4 text-emerald-300 opacity-0 transition-opacity group-hover:opacity-100" />
      </span>
      <span className="mt-3 block text-sm font-bold text-slate-50">{tool.name}</span>
      <span className="mt-1 block text-[13px] leading-relaxed text-slate-300">{tool.benefit}</span>
      <span className="mt-2 block font-mono text-[10px] uppercase tracking-[0.14em] text-emerald-300">
        Free · No sign-up
      </span>
    </Link>
  );
}

export function ToolsMenuDesktop() {
  // Open = hover OR pinned. A plain toggle fights the hover: the mouse
  // enters (panel opens), the click then toggles it shut. Pinning on
  // click keeps it open until Esc / outside click / navigation, and
  // still toggles correctly for touch and keyboard users (no hover).
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hover || pinned;
  const wrapRef = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();

  const closeAll = () => {
    setPinned(false);
    setHover(false);
  };

  useEffect(() => closeAll(), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAll();
    };
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) closeAll();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open ]);

  // Live tools only, from the merged list (console visibility over code
  // defaults): hidden and coming-soon tools never appear in the menu.
  const { tools } = usePublicTools();
  const live = tools.filter((t) => t.status === 'live');
  const heroes = live.slice(0, 2);
  const rest = live.filter((t) => !heroes.includes(t));
  const { extensions } = usePublicExtensions();

  return (
    <div
      ref={wrapRef}
      className="relative"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setPinned((v) => !v)}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-1 text-[13px] font-semibold text-slate-100 transition-colors hover:text-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/70"
      >
        <Wrench className="h-3.5 w-3.5 text-emerald-400" />
        Tools
        <ChevronDown className={cx('h-3.5 w-3.5 text-slate-400 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute left-1/2 top-full z-50 w-[min(92vw,660px)] -translate-x-1/2 pt-2">
          <div
            role="menu"
            aria-label="Free tools"
            className="max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/95 shadow-2xl shadow-black/60 backdrop-blur-xl"
          >
            <div className="grid grid-cols-2 gap-3 p-4">
              {heroes.map((t) => (
                <HeroCard key={t.slug} tool={t} onNavigate={closeAll} />
              ))}
            </div>
            <div className="grid grid-cols-1 gap-1 px-2 pb-2 sm:grid-cols-2">
              {rest.map((t) => (
                <ToolRow key={t.slug} tool={t} onNavigate={closeAll} />
              ))}
            </div>
            {extensions.length > 0 && (
              <div className="border-t border-slate-800/80 px-2 py-2">
                <p className="px-3 pb-1 pt-1 font-mono text-[10px] uppercase tracking-[0.16em] text-emerald-300">
                  Chrome extensions
                </p>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {extensions.map((rec) => (
                    <ExtensionRow key={rec.identity.slug} rec={rec} onNavigate={closeAll} />
                  ))}
                </div>
                <Link
                  to="/extensions"
                  onClick={closeAll}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-md px-3 py-2 text-[13px] font-semibold text-emerald-300 transition-colors hover:bg-slate-900 hover:text-emerald-200"
                >
                  All extensions <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-slate-800/80 px-5 py-3">
              <Link
                to="/tools"
                onClick={closeAll}
                className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-emerald-300 transition-colors hover:text-emerald-200"
              >
                See all free tools <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400">
                Free forever · No sign-up
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function ToolsMenuMobile({ onNavigate }: { onNavigate?: () => void }) {
  const { extensions } = usePublicExtensions();
  // Live tools only — same merged list as the desktop menu.
  const { tools } = usePublicTools();
  const live = tools.filter((t) => t.status === 'live');
  return (
    <div className="pt-3">
      <p className="flex items-center gap-2 px-3 pb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-emerald-300">
        <Wrench className="h-3.5 w-3.5" /> Free tools
      </p>
      <div className="space-y-1">
        {live.map((t) => (
          <ToolRow key={t.slug} tool={t} onNavigate={onNavigate} />
        ))}
      </div>
      <Link
        to="/tools"
        onClick={onNavigate}
        className="mt-1 flex min-h-[44px] items-center gap-1.5 rounded-md px-3 py-2.5 text-sm font-semibold text-emerald-300 hover:bg-slate-900"
      >
        See all free tools <ArrowRight className="h-4 w-4" />
      </Link>
      {extensions.length > 0 && (
        <div className="pt-3">
          <p className="flex items-center gap-2 px-3 pb-1 font-mono text-[10px] uppercase tracking-[0.16em] text-emerald-300">
            Chrome extensions
          </p>
          <div className="space-y-1">
            {extensions.map((rec) => (
              <ExtensionRow key={rec.identity.slug} rec={rec} onNavigate={onNavigate} />
            ))}
          </div>
          <Link
            to="/extensions"
            onClick={onNavigate}
            className="mt-1 flex min-h-[44px] items-center gap-1.5 rounded-md px-3 py-2.5 text-sm font-semibold text-emerald-300 hover:bg-slate-900"
          >
            All extensions <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}
    </div>
  );
}
