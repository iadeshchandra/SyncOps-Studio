import { Link } from 'react-router-dom';
import { ArrowUpRight, Download, Puzzle } from 'lucide-react';
import { extensionPath, type ExtensionRecord } from '../data/extensions';
import { cx } from '../lib/format';

/**
 * Shared rendering for one extension record — the hub card, used by
 * the /extensions hub and by the console tab's live preview, so the
 * owner sees exactly what the public sees. Every value comes from the
 * record; nothing about any specific extension is written here.
 */

/** The honest store-state chip label for a record. While the store
 *  status is not 'live', the chip is a status label — never a button,
 *  never a link. Its pre-store wording is the record's own
 *  store_chip_text (owner-editable in the console). */
export function storeChipLabel(rec: ExtensionRecord): string {
  const d = rec.distribution;
  if (d.store_status === 'live') return 'In the Chrome Web Store';
  if (d.store_status === 'in-review') return 'Store listing in review';
  return d.store_chip_text || 'Store listing in preparation';
}

export function storeChipStyle(rec: ExtensionRecord): string {
  const s = rec.distribution.store_status;
  if (s === 'live') return 'bg-emerald-500/15 text-emerald-300';
  if (s === 'in-review') return 'bg-cyan-500/15 text-cyan-300';
  return 'bg-amber-500/15 text-amber-300';
}

/** The record's icon: an <img> when the icon field is a usable site
 *  path or URL, otherwise a branded fallback tile (never a broken
 *  image, never a fabricated asset). */
export function ExtensionIcon({
  rec,
  className,
}: {
  rec: ExtensionRecord;
  className?: string;
}) {
  const icon = rec.identity.icon;
  const usable = icon.startsWith('/') || icon.startsWith('http://') || icon.startsWith('https://') || icon.startsWith('data:image/');
  if (usable) {
    return (
      <img
        src={icon}
        alt={`${rec.identity.name} icon`}
        className={cx('rounded-lg object-cover', className)}
        loading="lazy"
      />
    );
  }
  return (
    <span
      className={cx(
        'flex items-center justify-center rounded-lg border border-slate-700/80 bg-slate-950',
        className,
      )}
      aria-hidden="true"
    >
      <Puzzle className="h-1/2 w-1/2 text-emerald-300" />
    </span>
  );
}

/** The primary install action for a record, per its distribution
 *  state: Add to Chrome when the store listing is live, the ZIP
 *  download while a verified zip_url exists, otherwise no button at
 *  all (the honest state is the chip + the details page). */
export function primaryAction(rec: ExtensionRecord): {
  label: string;
  href: string;
  download: boolean;
} | null {
  const d = rec.distribution;
  if (d.store_status === 'live' && d.store_url) {
    return { label: 'Add to Chrome', href: d.store_url, download: false };
  }
  if (d.zip_url) {
    return { label: d.download_label || 'Download the extension (.zip)', href: d.zip_url, download: true };
  }
  return null;
}

export default function ExtensionCard({ rec }: { rec: ExtensionRecord }) {
  const action = primaryAction(rec);
  const privacyUrl = rec.storeListingMirror.privacyPolicyUrl;
  return (
    <article className="glass card-hover flex flex-col rounded-lg p-6">
      <div className="flex items-start justify-between gap-3">
        <ExtensionIcon rec={rec} className="h-16 w-16 shrink-0" />
        <span className="telemetry text-slate-500">v{rec.distribution.current_version}</span>
      </div>
      <h3 className="h-display mt-4 text-xl text-slate-50">{rec.identity.name}</h3>
      <p className="mt-1 text-sm font-medium text-slate-300">{rec.identity.tagline}</p>
      <div className="mt-3">
        <span className={cx('telemetry rounded px-1.5 py-0.5', storeChipStyle(rec))}>
          {storeChipLabel(rec)}
        </span>
      </div>
      <p className="mt-3 flex-1 text-sm leading-relaxed text-slate-400">
        {rec.identity.shortDescription}
      </p>
      <p className="telemetry mt-4 text-slate-500">
        {rec.identity.priceLabel} · {rec.identity.browsers.join(' · ')}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-slate-800/80 pt-4">
        {action &&
          (action.download ? (
            <a href={action.href} className="btn-primary !px-4 !py-2.5 text-sm" download>
              <Download className="h-4 w-4" /> {action.label}
            </a>
          ) : (
            <a
              href={action.href}
              target="_blank"
              rel="noreferrer"
              className="btn-primary !px-4 !py-2.5 text-sm"
            >
              {action.label}
            </a>
          ))}
        <Link
          to={extensionPath(rec)}
          className="inline-flex items-center gap-1 py-1 text-sm font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
        >
          Details
          <ArrowUpRight className="h-4 w-4" />
        </Link>
        {privacyUrl && (
          <Link
            to={privacyUrl}
            className="py-1 text-sm font-medium text-slate-400 transition-colors hover:text-slate-200"
          >
            Privacy
          </Link>
        )}
      </div>
    </article>
  );
}
