import { useEffect, useState, type ReactNode } from 'react';
import {
  Archive,
  ArchiveRestore,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Puzzle,
  Trash2,
  Upload,
} from 'lucide-react';
import { cx } from '../../lib/format';
import { imageFileToDataUrl } from '../../lib/files';
import {
  archiveExtension,
  deleteExtension,
  restoreExtension,
  saveExtension,
  useAllExtensions,
} from '../../lib/extensions';
import MonetizationView from './MonetizationView';
import ExtensionCard, { storeChipLabel, storeChipStyle } from '../ExtensionCard';
import {
  blankExtension,
  extensionStatus,
  slugifyExtension,
  type ExtensionRecord,
  type StoreStatus,
} from '../../data/extensions';

/* ------------------------------------------------------------------ */
/* Extensions CMS — one record per extension, five blocks + the       */
/* store-listing mirror, edited in one form and saved in ONE write:   */
/* a version publish (zip_url + version + changelog) and the store    */
/* flip (store_url + store_status) are each a single save here, and   */
/* every public surface (hub, page, mega menu, sitemap) reads the     */
/* same record, so nothing can drift. Delete means archive; hard      */
/* delete exists only on archived records, behind a typed             */
/* confirmation naming the slug — leads carry extension slugs as      */
/* their source, so a record is never hard-gone by accident.          */
/* ------------------------------------------------------------------ */

const STORE_STATUSES: { value: StoreStatus; label: string }[] = [
  { value: 'pre-store', label: 'Pre-store (direct download only)' },
  { value: 'in-review', label: 'In review (submitted to Google)' },
  { value: 'live', label: 'Live in the Chrome Web Store' },
];

const STATUS_STYLE: Record<string, string> = {
  live: 'bg-emerald-500/15 text-emerald-300',
  hidden: 'bg-rose-500/15 text-rose-300',
  archived: 'bg-slate-500/15 text-slate-400',
};

function Field({
  label,
  children,
  className,
  hint,
}: {
  label: string;
  children: ReactNode;
  className?: string;
  hint?: string;
}) {
  return (
    <label className={cx('block', className)}>
      <span className="label-dark">{label}</span>
      {children}
      {hint && <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{hint}</p>}
    </label>
  );
}

function Accordion({
  title,
  desc,
  open,
  onToggle,
  children,
}: {
  title: string;
  desc: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className="glass overflow-hidden rounded-lg">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-3 p-5 text-left transition-colors hover:bg-slate-800/30 sm:px-6"
      >
        <h3 className="h-display flex-1 text-base">{title}</h3>
        <ChevronDown
          className={cx('h-4 w-4 shrink-0 text-slate-500 transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div className="border-t border-slate-800/80 p-5 sm:px-6">
          <p className="mb-5 text-sm text-slate-400">{desc}</p>
          <div className="space-y-5">{children}</div>
        </div>
      )}
    </section>
  );
}

function ItemCard({
  index,
  label,
  onRemove,
  children,
}: {
  index: number;
  label: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <div className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
      <div className="flex items-start justify-between gap-3">
        <span className="telemetry text-cyan-400">
          {label} {index + 1}
        </span>
        <button
          type="button"
          className="inline-flex items-center gap-1 text-xs font-medium text-rose-400/80 transition-colors hover:text-rose-300"
          onClick={onRemove}
        >
          <Trash2 className="h-3.5 w-3.5" /> Remove
        </button>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>
    </div>
  );
}

function updateAt<T>(arr: T[], i: number, patch: Partial<T>): T[] {
  return arr.map((item, idx) => (idx === i ? { ...item, ...patch } : item));
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** One-per-line textarea editor for plain string lists. */
function LinesField({
  label,
  value,
  onChange,
  rows = 4,
  placeholder,
}: {
  label: string;
  value: string[];
  onChange: (lines: string[]) => void;
  rows?: number;
  placeholder?: string;
}) {
  return (
    <Field label={label} className="sm:col-span-2">
      <textarea
        rows={rows}
        className="input-dark"
        placeholder={placeholder}
        value={value.join('\n')}
        onChange={(e) => onChange(e.target.value.split('\n'))}
      />
    </Field>
  );
}

export default function ExtensionsTab() {
  const { extensions, loading } = useAllExtensions();
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [originalSlug, setOriginalSlug] = useState<string | null>(null);
  const [draft, setDraft] = useState<ExtensionRecord | null>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({ identity: true });
  const [view, setView] = useState<'records' | 'monetization'>('records');
  const [archiveArmed, setArchiveArmed] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [shotBusy, setShotBusy] = useState<number | null>(null);
  const [shotError, setShotError] = useState<{ i: number; text: string } | null>(null);
  const [discardArmed, setDiscardArmed] = useState(false);

  // Seed the editor with the first record once the shelf loads.
  useEffect(() => {
    if (draft === null && !loading && extensions.length > 0 && selectedSlug === null) {
      const first = extensions[0];
      setSelectedSlug(first.identity.slug);
      setOriginalSlug(first.identity.slug);
      setDraft(clone(first));
      setSlugTouched(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, extensions]);

  const toggleSection = (id: string) =>
    setOpen((prev) => ({ ...prev, [id]: !prev[id] }));

  const patch = (p: Partial<ExtensionRecord>) => {
    setDraft((d) => (d ? { ...d, ...p } : d));
    setDirty(true);
    setDiscardArmed(false);
    setArchiveArmed(false);
  };
  const patchBlock = <K extends keyof ExtensionRecord>(
    block: K,
    p: Partial<ExtensionRecord[K]>,
  ) => {
    setDraft((d) => (d ? { ...d, [block]: { ...(d[block] as object), ...p } } : d));
    setDirty(true);
    setDiscardArmed(false);
    setArchiveArmed(false);
  };

  // Two-step unsaved-changes guard (in-app pattern; window.confirm is banned).
  const guardUnsaved = (): boolean => {
    if (!dirty) return true;
    if (discardArmed) {
      setDiscardArmed(false);
      return true;
    }
    setDiscardArmed(true);
    setNotice({
      ok: false,
      text: 'Unsaved changes — Save first, or repeat the action to discard them.',
    });
    return false;
  };

  const select = (slug: string) => {
    if (!guardUnsaved()) return;
    const rec = extensions.find((e) => e.identity.slug === slug);
    if (!rec) return;
    setSelectedSlug(slug);
    setOriginalSlug(slug);
    setDraft(clone(rec));
    setSlugTouched(true);
    setDirty(false);
    setNotice(null);
    setDeleteText('');
    setArchiveArmed(false);
    setOpen({ identity: true });
  };

  const startNew = () => {
    if (!guardUnsaved()) return;
    setSelectedSlug(null);
    setOriginalSlug(null);
    setDraft(blankExtension(extensions.length + 1));
    setSlugTouched(false);
    setDirty(false);
    setNotice(null);
    setDeleteText('');
    setArchiveArmed(false);
    setOpen({ identity: true });
  };

  const startDuplicate = (slug: string) => {
    if (!guardUnsaved()) return;
    const rec = extensions.find((e) => e.identity.slug === slug);
    if (!rec) return;
    const copy = clone(rec);
    copy.identity.slug = `${rec.identity.slug}-copy`;
    copy.identity.name = `${rec.identity.name} (copy)`;
    copy.visibility = { ...copy.visibility, visible: false, archived: false, order: extensions.length + 1 };
    copy.seo = { ...copy.seo, canonical: `/extensions/${copy.identity.slug}` };
    setSelectedSlug(null);
    setOriginalSlug(null);
    setDraft(copy);
    setSlugTouched(true);
    setDirty(true);
    setNotice({
      ok: true,
      text: `Duplicated "${rec.identity.name}" as a hidden draft — rename it, then Save to create the record.`,
    });
    setOpen({ identity: true });
  };

  const handleNameChange = (name: string) => {
    setDraft((d) => {
      if (!d) return d;
      const next = clone(d);
      next.identity.name = name;
      if (selectedSlug === null && !slugTouched) {
        next.identity.slug = slugifyExtension(name);
        next.seo.canonical = `/extensions/${next.identity.slug}`;
      }
      return next;
    });
    setDirty(true);
  };

  const save = async () => {
    if (!draft) return;
    const clean = clone(draft);
    clean.identity.slug = slugifyExtension(clean.identity.slug || clean.identity.name);
    if (!clean.identity.slug) {
      setNotice({ ok: false, text: 'Slug is required — it drives /extensions/<slug>.' });
      return;
    }
    if (!clean.identity.name.trim()) {
      setNotice({ ok: false, text: 'Extension name is required.' });
      return;
    }
    if (
      clean.distribution.store_status === 'live' &&
      !clean.distribution.store_url
    ) {
      setNotice({
        ok: false,
        text: 'Store status is "live" but no store URL is set — paste the live listing URL in the same save (the flip is one save, both fields).',
      });
      return;
    }
    // Trim list-editing residue: blank lines the owner left in textareas.
    clean.pageContent.honesty = {
      limits: clean.pageContent.honesty.limits.map((s) => s.trim()).filter(Boolean),
      privacy: clean.pageContent.honesty.privacy.map((s) => s.trim()).filter(Boolean),
    };
    clean.identity.browsers = clean.identity.browsers.map((s) => s.trim()).filter(Boolean);
    setSaving(true);
    setNotice(null);
    try {
      await saveExtension(clean);
      // A slug rename moves the record: write the new doc, then remove
      // the old one so no orphan keeps a public page alive.
      if (originalSlug && originalSlug !== clean.identity.slug) {
        await deleteExtension(originalSlug);
      }
      setSelectedSlug(clean.identity.slug);
      setOriginalSlug(clean.identity.slug);
      setDraft(clean);
      setSlugTouched(true);
      setDirty(false);
      setNotice({ ok: true, text: 'Saved — live on next load.' });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const doArchive = async () => {
    if (!draft || !originalSlug) return;
    setBusy(true);
    try {
      await archiveExtension(originalSlug);
      const next = { ...draft, visibility: { ...draft.visibility, archived: true } };
      setDraft(next);
      setDirty(false);
      setArchiveArmed(false);
      setNotice({ ok: true, text: 'Archived — gone from hub, page, menu and sitemap. Restorable any time.' });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Archive failed.' });
    } finally {
      setBusy(false);
    }
  };

  const doRestore = async () => {
    if (!originalSlug) return;
    setBusy(true);
    try {
      await restoreExtension(originalSlug);
      if (draft) {
        setDraft({ ...draft, visibility: { ...draft.visibility, archived: false } });
      }
      setDirty(false);
      setNotice({ ok: true, text: 'Restored from the archive (still hidden until you show it).' });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Restore failed.' });
    } finally {
      setBusy(false);
    }
  };

  const doHardDelete = async () => {
    if (!originalSlug || deleteText !== originalSlug) return;
    setBusy(true);
    try {
      await deleteExtension(originalSlug);
      setSelectedSlug(null);
      setOriginalSlug(null);
      setDraft(null);
      setDirty(false);
      setDeleteText('');
      setNotice({
        ok: true,
        text: 'Record hard-deleted. Leads captured under this slug keep their source label — they are untouched.',
      });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  if (loading && draft === null) {
    return (
      <div className="flex items-center justify-center py-16 text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span className="ml-2 text-sm">Loading extensions…</span>
      </div>
    );
  }

  const status = draft ? extensionStatus(draft) : null;

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="glass-strong flex flex-col gap-3 rounded-lg p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="h-display text-lg">Extensions</h2>
          <p className="mt-1 max-w-xl text-sm text-slate-400">
            Every extension, managed here — add, edit, hide, archive, publish versions
            and flip the store switch, zero code. The hub, the pages, the header menu
            and the sitemap all render from these records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {dirty && <span className="telemetry text-amber-300">● UNSAVED CHANGES</span>}
          {notice && (
            <span
              className={cx(
                'inline-flex max-w-md items-center gap-1.5 text-sm font-medium',
                notice.ok ? 'text-emerald-400' : 'text-rose-400',
              )}
            >
              {notice.ok && <CheckCircle2 className="h-4 w-4 shrink-0" />}
              {notice.text}
            </span>
          )}
          {draft && originalSlug && status !== 'archived' && (
            <a
              href={`/extensions/${originalSlug}`}
              target="_blank"
              rel="noreferrer"
              className="btn-ghost !px-3 !py-2 text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" /> View page
            </a>
          )}
          <button className="btn-primary" onClick={save} disabled={saving || !draft}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save extension
          </button>
        </div>
      </div>

      {/* View toggle — Records (the CMS) | Monetization (spec §2) */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'records', label: 'Records' },
            { id: 'monetization', label: 'Monetization' },
          ] as const
        ).map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => setView(v.id)}
            className={cx(
              'rounded-full px-4 py-1.5 text-sm font-medium transition-colors',
              view === v.id
                ? 'bg-emerald-400/15 text-emerald-300'
                : 'bg-slate-800/60 text-slate-400 hover:text-slate-200',
            )}
          >
            {v.label}
          </button>
        ))}
      </div>

      {view === 'monetization' ? (
        <MonetizationView extensions={extensions} />
      ) : (
        <>
      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        {/* Record list */}
        <aside className="glass h-fit rounded-lg p-4">
          <button type="button" className="btn-primary w-full" onClick={startNew}>
            <Plus className="h-4 w-4" /> New extension
          </button>
          <div className="mt-3 space-y-2">
            {extensions.map((rec) => {
              const st = extensionStatus(rec);
              const selected = rec.identity.slug === selectedSlug;
              return (
                <div
                  key={rec.identity.slug}
                  className={cx(
                    'rounded-md border p-3 transition-colors',
                    selected
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : 'border-slate-800/80 bg-slate-950/60 hover:border-slate-700',
                  )}
                >
                  <button
                    type="button"
                    onClick={() => select(rec.identity.slug)}
                    className="w-full text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-slate-200">
                        {rec.identity.name || rec.identity.slug}
                      </span>
                      {st === 'live' ? (
                        <Eye className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className={cx('telemetry rounded px-1.5 py-0.5', STATUS_STYLE[st])}>
                        {st === 'hidden' ? 'HIDDEN' : st.toUpperCase()}
                      </span>
                      <span className={cx('telemetry rounded px-1.5 py-0.5', storeChipStyle(rec))}>
                        {storeChipLabel(rec).toUpperCase()}
                      </span>
                      <span className="telemetry text-slate-600">
                        v{rec.distribution.current_version} · #{rec.visibility.order}
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => startDuplicate(rec.identity.slug)}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-slate-400 transition-colors hover:text-slate-200"
                  >
                    <Copy className="h-3.5 w-3.5" /> Duplicate as template
                  </button>
                </div>
              );
            })}
            {extensions.length === 0 && (
              <p className="p-3 text-sm text-slate-400">
                No extensions yet. Create the first one — it appears on /extensions once
                shown.
              </p>
            )}
          </div>
        </aside>

        {/* Editor */}
        <div className="min-w-0">
          {!draft ? (
            <div className="glass flex flex-col items-center rounded-lg px-6 py-16 text-center">
              <Puzzle className="h-8 w-8 text-slate-600" />
              <p className="h-display mt-4 text-base text-slate-300">No extension selected</p>
              <p className="mt-2 max-w-sm text-sm text-slate-400">
                Pick a record from the list, duplicate one as a template, or create a new
                one — a future extension starts here, never in code.
              </p>
              <button type="button" className="btn-ghost mt-5" onClick={startNew}>
                <Plus className="h-4 w-4" /> New extension
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Live preview */}
              <section className="glass overflow-hidden rounded-lg">
                <div className="flex items-center justify-between gap-3 p-5 sm:px-6">
                  <h3 className="h-display text-base">Live preview — hub card</h3>
                  <span className={cx('telemetry rounded px-1.5 py-0.5', STATUS_STYLE[status ?? 'hidden'])}>
                    {(status ?? 'hidden').toUpperCase()}
                  </span>
                </div>
                <div className="border-t border-slate-800/80 p-5 sm:px-6">
                  <div className="max-w-md">
                    <ExtensionCard rec={draft} />
                  </div>
                  <p className="mt-4 text-xs leading-relaxed text-slate-500">
                    Install state right now:{' '}
                    {draft.distribution.store_status === 'live' && draft.distribution.store_url
                      ? 'Add to Chrome is the primary action (store live).'
                      : draft.distribution.zip_url
                        ? 'ZIP download is the primary action; the store route shows the honest chip.'
                        : 'No download button renders — zip_url is empty, so the page shows the chip and the steps only. Set the verified Release asset URL to open the download.'}
                  </p>
                </div>
              </section>

              {/* Identity */}
              <Accordion
                title="Identity"
                desc="Name, slug, tagline, icon and category. The slug drives /extensions/<slug> — it is auto-generated from the name until you edit it by hand."
                open={!!open.identity}
                onToggle={() => toggleSection('identity')}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Name">
                    <input
                      className="input-dark"
                      placeholder="SyncOps Pixel Auditor"
                      value={draft.identity.name}
                      onChange={(e) => handleNameChange(e.target.value)}
                    />
                  </Field>
                  <Field label="Slug (URL)">
                    <input
                      className="input-dark font-mono text-sm"
                      placeholder="pixel-auditor"
                      value={draft.identity.slug}
                      onChange={(e) => {
                        setSlugTouched(true);
                        patchBlock('identity', { slug: e.target.value });
                      }}
                      onBlur={() =>
                        patchBlock('identity', { slug: slugifyExtension(draft.identity.slug) })
                      }
                    />
                  </Field>
                  <Field label="Tagline" className="sm:col-span-2">
                    <input
                      className="input-dark"
                      placeholder="One line — what it does, in the visitor's words"
                      value={draft.identity.tagline}
                      onChange={(e) => patchBlock('identity', { tagline: e.target.value })}
                    />
                  </Field>
                  <Field label="Short description (hub card)" className="sm:col-span-2">
                    <textarea
                      rows={2}
                      className="input-dark"
                      value={draft.identity.shortDescription}
                      onChange={(e) =>
                        patchBlock('identity', { shortDescription: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Icon URL / site path">
                    <input
                      className="input-dark font-mono text-sm"
                      placeholder="/images/extensions/icon128.png"
                      value={draft.identity.icon}
                      onChange={(e) => patchBlock('identity', { icon: e.target.value })}
                    />
                  </Field>
                  <Field label="Category">
                    <input
                      className="input-dark"
                      placeholder="Developer Tools"
                      value={draft.identity.category}
                      onChange={(e) => patchBlock('identity', { category: e.target.value })}
                    />
                  </Field>
                  <Field label="Version (identity — keep equal to Distribution version)">
                    <input
                      className="input-dark font-mono"
                      value={draft.identity.version}
                      onChange={(e) => patchBlock('identity', { version: e.target.value })}
                    />
                  </Field>
                  <Field label="Price label">
                    <input
                      className="input-dark"
                      value={draft.identity.priceLabel}
                      onChange={(e) => patchBlock('identity', { priceLabel: e.target.value })}
                    />
                  </Field>
                  <Field label="Browsers (one per line)" className="sm:col-span-2">
                    <textarea
                      rows={2}
                      className="input-dark"
                      value={draft.identity.browsers.join('\n')}
                      onChange={(e) =>
                        patchBlock('identity', { browsers: e.target.value.split('\n') })
                      }
                    />
                  </Field>
                </div>
              </Accordion>

              {/* Visibility */}
              <Accordion
                title="Visibility"
                desc="Shown / hidden / archived, plus the hub sort order. Hidden removes the extension from the hub, its page, the header menu and the sitemap in one move; the console always keeps the record."
                open={!!open.visibility}
                onToggle={() => toggleSection('visibility')}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/40 px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-200">Visibility on the public site</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {status === 'archived'
                        ? 'Archived: gone from every public surface, restorable below.'
                        : status === 'hidden'
                          ? 'Hidden: no hub card, no page, no menu entry, not in the sitemap.'
                          : 'Live: hub card, page, header menu entry and sitemap all render from this record.'}
                    </p>
                  </div>
                  {status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() =>
                        patchBlock('visibility', { visible: !draft.visibility.visible })
                      }
                      className={
                        draft.visibility.visible
                          ? 'rounded-md border border-emerald-400/40 px-3 py-1.5 text-sm font-semibold text-emerald-200 transition hover:bg-emerald-400/10'
                          : 'rounded-md border border-rose-400/40 px-3 py-1.5 text-sm font-semibold text-rose-200 transition hover:bg-rose-400/10'
                      }
                    >
                      {draft.visibility.visible ? 'Shown — click to hide' : 'Hidden — click to show'}
                    </button>
                  )}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Hub sort order (lower first)">
                    <input
                      type="number"
                      className="input-dark"
                      value={draft.visibility.order}
                      onChange={(e) =>
                        patchBlock('visibility', { order: Number(e.target.value) })
                      }
                    />
                  </Field>
                  <div className="flex items-end pb-1">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-300">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded accent-emerald-500"
                        checked={draft.visibility.featured}
                        onChange={(e) =>
                          patchBlock('visibility', { featured: e.target.checked })
                        }
                      />
                      Featured
                    </label>
                  </div>
                </div>

                {/* Archive / restore / hard delete */}
                {originalSlug && (
                  <div className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
                    <span className="telemetry text-amber-300">ARCHIVE & DELETE</span>
                    {status !== 'archived' ? (
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <p className="flex-1 text-sm text-slate-400">
                          Delete here means <strong className="text-slate-200">archive</strong>:
                          gone from every public surface, restorable in one click. Accidents
                          should be reversible.
                        </p>
                        <button
                          type="button"
                          className="btn-ghost !px-3 !py-2 text-xs !text-amber-300 hover:!text-amber-200"
                          onClick={() => (archiveArmed ? void doArchive() : setArchiveArmed(true))}
                          disabled={busy}
                        >
                          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <Archive className="h-3.5 w-3.5" />
                          {archiveArmed ? 'Click again to confirm archive' : 'Archive this extension'}
                        </button>
                      </div>
                    ) : (
                      <div className="mt-3 space-y-4">
                        <div className="flex flex-wrap items-center gap-3">
                          <p className="flex-1 text-sm text-slate-400">
                            This record is archived. Restore it, or hard-delete it below.
                          </p>
                          <button
                            type="button"
                            className="btn-ghost !px-3 !py-2 text-xs"
                            onClick={() => void doRestore()}
                            disabled={busy}
                          >
                            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            <ArchiveRestore className="h-3.5 w-3.5" /> Restore
                          </button>
                        </div>
                        <div className="rounded-md border border-rose-500/30 bg-rose-500/[0.05] p-4">
                          <p className="text-sm font-medium text-rose-200">Hard delete — permanent</p>
                          <p className="mt-1 text-xs leading-relaxed text-slate-400">
                            Only possible from the archive, and only by typing the slug.
                            Leads captured under this slug keep their source label either
                            way — but the record itself will be gone for good.
                          </p>
                          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                            <input
                              className="input-dark flex-1 font-mono text-sm"
                              placeholder={`Type ${originalSlug} to confirm`}
                              value={deleteText}
                              onChange={(e) => setDeleteText(e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn-ghost !px-3 !py-2 text-xs !text-rose-300 hover:!text-rose-200 disabled:opacity-40"
                              onClick={() => void doHardDelete()}
                              disabled={busy || deleteText !== originalSlug}
                            >
                              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              <Trash2 className="h-3.5 w-3.5" /> Hard delete forever
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </Accordion>

              {/* Distribution */}
              <Accordion
                title="Distribution — the install switch"
                desc="Store status, URLs, version and changelog. A version publish is one save: new zip_url + version + a changelog entry. The store flip is one save: store_url + status 'live' — Add to Chrome becomes primary everywhere at once."
                open={!!open.distribution}
                onToggle={() => toggleSection('distribution')}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Store status">
                    <select
                      className="input-dark"
                      value={draft.distribution.store_status}
                      onChange={(e) =>
                        patchBlock('distribution', {
                          store_status: e.target.value as StoreStatus,
                        })
                      }
                    >
                      {STORE_STATUSES.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field
                    label="Current version"
                    hint="Must match the ZIP's manifest version, and every store upload must increase it — that is Google's rule, surfaced where the mistake would happen."
                  >
                    <input
                      className="input-dark font-mono"
                      value={draft.distribution.current_version}
                      onChange={(e) => {
                        const v = e.target.value;
                        setDraft((d) =>
                          d
                            ? {
                                ...d,
                                distribution: { ...d.distribution, current_version: v },
                                identity: { ...d.identity, version: v },
                              }
                            : d,
                        );
                        setDirty(true);
                      }}
                    />
                  </Field>
                  <Field
                    label="Store URL (Chrome Web Store listing)"
                    hint="Null until the listing is actually public. Set it in the same save that flips the status to 'live'."
                  >
                    <input
                      className="input-dark font-mono text-sm"
                      placeholder="https://chromewebstore.google.com/detail/…"
                      value={draft.distribution.store_url ?? ''}
                      onChange={(e) =>
                        patchBlock('distribution', {
                          store_url: e.target.value.trim() ? e.target.value : null,
                        })
                      }
                    />
                  </Field>
                  <Field
                    label="ZIP URL (canonical download)"
                    hint="The verified GitHub Release asset URL, verbatim — the same file the Release serves. Empty = no download button renders anywhere."
                  >
                    <input
                      className="input-dark font-mono text-sm"
                      placeholder="https://github.com/…/releases/download/vX.Y.Z/….zip"
                      value={draft.distribution.zip_url ?? ''}
                      onChange={(e) =>
                        patchBlock('distribution', {
                          zip_url: e.target.value.trim() ? e.target.value : null,
                        })
                      }
                    />
                  </Field>
                  <Field label="GitHub repo URL">
                    <input
                      className="input-dark font-mono text-sm"
                      placeholder="https://github.com/…"
                      value={draft.distribution.github_repo_url ?? ''}
                      onChange={(e) =>
                        patchBlock('distribution', {
                          github_repo_url: e.target.value.trim() ? e.target.value : null,
                        })
                      }
                    />
                  </Field>
                  <Field label="Download button label">
                    <input
                      className="input-dark"
                      value={draft.distribution.download_label}
                      onChange={(e) =>
                        patchBlock('distribution', { download_label: e.target.value })
                      }
                    />
                  </Field>
                  <Field
                    label="Store chip text (pre-store)"
                    hint="The honest, non-clickable chip shown while there is no listing. Never styled as a button."
                  >
                    <input
                      className="input-dark"
                      value={draft.distribution.store_chip_text}
                      onChange={(e) =>
                        patchBlock('distribution', { store_chip_text: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Store status last changed (auto-stamped on status change)">
                    <input
                      className="input-dark font-mono text-sm opacity-60"
                      value={draft.distribution.store_status_changed_at ?? '—'}
                      readOnly
                      disabled
                    />
                  </Field>
                </div>

                {/* Changelog */}
                <div className="space-y-4">
                  <p className="label-dark !mb-0">Changelog</p>
                  {draft.distribution.changelog.map((entry, i) => (
                    <ItemCard
                      key={i}
                      index={i}
                      label="RELEASE"
                      onRemove={() =>
                        patchBlock('distribution', {
                          changelog: draft.distribution.changelog.filter((_, idx) => idx !== i),
                        })
                      }
                    >
                      <Field label="Version">
                        <input
                          className="input-dark font-mono"
                          value={entry.version}
                          onChange={(e) =>
                            patchBlock('distribution', {
                              changelog: updateAt(draft.distribution.changelog, i, {
                                version: e.target.value,
                              }),
                            })
                          }
                        />
                      </Field>
                      <Field label="Date (YYYY-MM-DD, empty until shipped)">
                        <input
                          className="input-dark font-mono text-sm"
                          placeholder="2026-12-04"
                          value={entry.date ?? ''}
                          onChange={(e) =>
                            patchBlock('distribution', {
                              changelog: updateAt(draft.distribution.changelog, i, {
                                date: e.target.value.trim() ? e.target.value : null,
                              }),
                            })
                          }
                        />
                      </Field>
                      <Field label="Notes" className="sm:col-span-2">
                        <textarea
                          rows={3}
                          className="input-dark"
                          value={entry.notes}
                          onChange={(e) =>
                            patchBlock('distribution', {
                              changelog: updateAt(draft.distribution.changelog, i, {
                                notes: e.target.value,
                              }),
                            })
                          }
                        />
                      </Field>
                    </ItemCard>
                  ))}
                  <button
                    type="button"
                    className="btn-ghost w-full"
                    onClick={() =>
                      patchBlock('distribution', {
                        changelog: [
                          { version: draft.distribution.current_version, date: null, notes: '' },
                          ...draft.distribution.changelog,
                        ],
                      })
                    }
                  >
                    <Plus className="h-4 w-4" /> Add changelog entry
                  </button>
                </div>
              </Accordion>

              {/* Page content */}
              <Accordion
                title="Page content"
                desc="Everything /extensions/<slug> renders: hero, install steps, use steps, funnel walk, update and remove lines, troubleshooting, honesty, the order door, and screenshots (a shot renders only once its real capture URL is set — no placeholders)."
                open={!!open.page}
                onToggle={() => toggleSection('page')}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Hero headline" className="sm:col-span-2">
                    <input
                      className="input-dark"
                      value={draft.pageContent.hero.headline}
                      onChange={(e) =>
                        patch({
                          pageContent: {
                            ...draft.pageContent,
                            hero: { ...draft.pageContent.hero, headline: e.target.value },
                          },
                        })
                      }
                    />
                  </Field>
                  <Field label="Hero subline" className="sm:col-span-2">
                    <textarea
                      rows={3}
                      className="input-dark"
                      value={draft.pageContent.hero.subline}
                      onChange={(e) =>
                        patch({
                          pageContent: {
                            ...draft.pageContent,
                            hero: { ...draft.pageContent.hero, subline: e.target.value },
                          },
                        })
                      }
                    />
                  </Field>
                  <Field label="Coverage / summary line" className="sm:col-span-2">
                    <textarea
                      rows={3}
                      className="input-dark"
                      value={draft.pageContent.hero.coverageSummary}
                      onChange={(e) =>
                        patch({
                          pageContent: {
                            ...draft.pageContent,
                            hero: {
                              ...draft.pageContent.hero,
                              coverageSummary: e.target.value,
                            },
                          },
                        })
                      }
                    />
                  </Field>
                </div>

                {/* Install steps */}
                <div className="space-y-4">
                  <p className="label-dark !mb-0">Install steps</p>
                  {draft.pageContent.installSteps.map((step, i) => (
                    <ItemCard
                      key={i}
                      index={i}
                      label="STEP"
                      onRemove={() =>
                        patch({
                          pageContent: {
                            ...draft.pageContent,
                            installSteps: draft.pageContent.installSteps.filter(
                              (_, idx) => idx !== i,
                            ),
                          },
                        })
                      }
                    >
                      <Field label="Title" className="sm:col-span-2">
                        <input
                          className="input-dark"
                          value={step.title}
                          onChange={(e) =>
                            patch({
                              pageContent: {
                                ...draft.pageContent,
                                installSteps: updateAt(draft.pageContent.installSteps, i, {
                                  title: e.target.value,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                      <Field label="Body" className="sm:col-span-2">
                        <textarea
                          rows={2}
                          className="input-dark"
                          value={step.body}
                          onChange={(e) =>
                            patch({
                              pageContent: {
                                ...draft.pageContent,
                                installSteps: updateAt(draft.pageContent.installSteps, i, {
                                  body: e.target.value,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                      <Field label="Screenshot ref (e.g. I-1)">
                        <input
                          className="input-dark font-mono text-sm"
                          value={step.screenshotRef ?? ''}
                          onChange={(e) =>
                            patch({
                              pageContent: {
                                ...draft.pageContent,
                                installSteps: updateAt(draft.pageContent.installSteps, i, {
                                  screenshotRef: e.target.value || undefined,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                    </ItemCard>
                  ))}
                  <button
                    type="button"
                    className="btn-ghost w-full"
                    onClick={() =>
                      patch({
                        pageContent: {
                          ...draft.pageContent,
                          installSteps: [
                            ...draft.pageContent.installSteps,
                            {
                              n: draft.pageContent.installSteps.length + 1,
                              title: '',
                              body: '',
                            },
                          ],
                        },
                      })
                    }
                  >
                    <Plus className="h-4 w-4" /> Add install step
                  </button>
                </div>

                {/* Use steps */}
                <div className="space-y-4">
                  <p className="label-dark !mb-0">Use steps</p>
                  {draft.pageContent.useSteps.map((step, i) => (
                    <ItemCard
                      key={i}
                      index={i}
                      label="STEP"
                      onRemove={() =>
                        patch({
                          pageContent: {
                            ...draft.pageContent,
                            useSteps: draft.pageContent.useSteps.filter((_, idx) => idx !== i),
                          },
                        })
                      }
                    >
                      <Field label="Title" className="sm:col-span-2">
                        <input
                          className="input-dark"
                          value={step.title}
                          onChange={(e) =>
                            patch({
                              pageContent: {
                                ...draft.pageContent,
                                useSteps: updateAt(draft.pageContent.useSteps, i, {
                                  title: e.target.value,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                      <Field label="Body" className="sm:col-span-2">
                        <textarea
                          rows={2}
                          className="input-dark"
                          value={step.body}
                          onChange={(e) =>
                            patch({
                              pageContent: {
                                ...draft.pageContent,
                                useSteps: updateAt(draft.pageContent.useSteps, i, {
                                  body: e.target.value,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                    </ItemCard>
                  ))}
                  <button
                    type="button"
                    className="btn-ghost w-full"
                    onClick={() =>
                      patch({
                        pageContent: {
                          ...draft.pageContent,
                          useSteps: [
                            ...draft.pageContent.useSteps,
                            { n: draft.pageContent.useSteps.length + 1, title: '', body: '' },
                          ],
                        },
                      })
                    }
                  >
                    <Plus className="h-4 w-4" /> Add use step
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Funnel walk (or signature feature) text" className="sm:col-span-2">
                    <textarea
                      rows={4}
                      className="input-dark"
                      value={draft.pageContent.funnelWalk}
                      onChange={(e) =>
                        patch({
                          pageContent: { ...draft.pageContent, funnelWalk: e.target.value },
                        })
                      }
                    />
                  </Field>
                  <Field label="Update note" className="sm:col-span-2">
                    <textarea
                      rows={4}
                      className="input-dark"
                      value={draft.pageContent.updateNote}
                      onChange={(e) =>
                        patch({
                          pageContent: { ...draft.pageContent, updateNote: e.target.value },
                        })
                      }
                    />
                  </Field>
                  <Field label="Remove line" className="sm:col-span-2">
                    <textarea
                      rows={2}
                      className="input-dark"
                      value={draft.pageContent.removeLine}
                      onChange={(e) =>
                        patch({
                          pageContent: { ...draft.pageContent, removeLine: e.target.value },
                        })
                      }
                    />
                  </Field>
                  <LinesField
                    label="Honesty — limits (one per line)"
                    value={draft.pageContent.honesty.limits}
                    onChange={(lines) =>
                      patch({
                        pageContent: {
                          ...draft.pageContent,
                          honesty: { ...draft.pageContent.honesty, limits: lines },
                        },
                      })
                    }
                  />
                  <LinesField
                    label="Honesty — privacy (one per line)"
                    value={draft.pageContent.honesty.privacy}
                    onChange={(lines) =>
                      patch({
                        pageContent: {
                          ...draft.pageContent,
                          honesty: { ...draft.pageContent.honesty, privacy: lines },
                        },
                      })
                    }
                  />
                </div>

                {/* Troubleshooting */}
                <div className="space-y-4">
                  <p className="label-dark !mb-0">Troubleshooting</p>
                  {draft.pageContent.troubleshooting.map((t, i) => (
                    <ItemCard
                      key={i}
                      index={i}
                      label="ISSUE"
                      onRemove={() =>
                        patch({
                          pageContent: {
                            ...draft.pageContent,
                            troubleshooting: draft.pageContent.troubleshooting.filter(
                              (_, idx) => idx !== i,
                            ),
                          },
                        })
                      }
                    >
                      <Field label="Problem" className="sm:col-span-2">
                        <input
                          className="input-dark"
                          value={t.problem}
                          onChange={(e) =>
                            patch({
                              pageContent: {
                                ...draft.pageContent,
                                troubleshooting: updateAt(draft.pageContent.troubleshooting, i, {
                                  problem: e.target.value,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                      <Field label="Fix" className="sm:col-span-2">
                        <textarea
                          rows={3}
                          className="input-dark"
                          value={t.fix}
                          onChange={(e) =>
                            patch({
                              pageContent: {
                                ...draft.pageContent,
                                troubleshooting: updateAt(draft.pageContent.troubleshooting, i, {
                                  fix: e.target.value,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                    </ItemCard>
                  ))}
                  <button
                    type="button"
                    className="btn-ghost w-full"
                    onClick={() =>
                      patch({
                        pageContent: {
                          ...draft.pageContent,
                          troubleshooting: [
                            ...draft.pageContent.troubleshooting,
                            { problem: '', fix: '' },
                          ],
                        },
                      })
                    }
                  >
                    <Plus className="h-4 w-4" /> Add troubleshooting entry
                  </button>
                </div>

                {/* Order door */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Order door — headline" className="sm:col-span-2">
                    <input
                      className="input-dark"
                      value={draft.pageContent.orderDoor.headline}
                      onChange={(e) =>
                        patch({
                          pageContent: {
                            ...draft.pageContent,
                            orderDoor: { ...draft.pageContent.orderDoor, headline: e.target.value },
                          },
                        })
                      }
                    />
                  </Field>
                  <Field label="Order door — body" className="sm:col-span-2">
                    <textarea
                      rows={3}
                      className="input-dark"
                      value={draft.pageContent.orderDoor.body}
                      onChange={(e) =>
                        patch({
                          pageContent: {
                            ...draft.pageContent,
                            orderDoor: { ...draft.pageContent.orderDoor, body: e.target.value },
                          },
                        })
                      }
                    />
                  </Field>
                  <Field label="Order door — CTA label">
                    <input
                      className="input-dark"
                      value={draft.pageContent.orderDoor.ctaLabel}
                      onChange={(e) =>
                        patch({
                          pageContent: {
                            ...draft.pageContent,
                            orderDoor: { ...draft.pageContent.orderDoor, ctaLabel: e.target.value },
                          },
                        })
                      }
                    />
                  </Field>
                  <Field label="Order door — target URL">
                    <input
                      className="input-dark font-mono text-sm"
                      value={draft.pageContent.orderDoor.url}
                      onChange={(e) =>
                        patch({
                          pageContent: {
                            ...draft.pageContent,
                            orderDoor: { ...draft.pageContent.orderDoor, url: e.target.value },
                          },
                        })
                      }
                    />
                  </Field>
                </div>

                {/* Screenshots */}
                <div className="space-y-4">
                  <p className="label-dark !mb-0">
                    Screenshots — a shot renders only when its URL is set (real captures only)
                  </p>
                  {draft.pageContent.screenshots.map((s, i) => (
                    <ItemCard
                      key={i}
                      index={i}
                      label={s.ref || 'SHOT'}
                      onRemove={() =>
                        patch({
                          pageContent: {
                            ...draft.pageContent,
                            screenshots: draft.pageContent.screenshots.filter(
                              (_, idx) => idx !== i,
                            ),
                          },
                        })
                      }
                    >
                      <Field label="Ref">
                        <input
                          className="input-dark font-mono text-sm"
                          value={s.ref}
                          onChange={(e) =>
                            patch({
                              pageContent: {
                                ...draft.pageContent,
                                screenshots: updateAt(draft.pageContent.screenshots, i, {
                                  ref: e.target.value,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                      <Field label="Status">
                        <input
                          className="input-dark font-mono text-sm"
                          value={s.status}
                          onChange={(e) =>
                            patch({
                              pageContent: {
                                ...draft.pageContent,
                                screenshots: updateAt(draft.pageContent.screenshots, i, {
                                  status: e.target.value,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                      <Field label="Image URL (empty = not rendered)" className="sm:col-span-2">
                        <input
                          className="input-dark font-mono text-sm"
                          placeholder="/images/extensions/…"
                          value={s.url ?? ''}
                          onChange={(e) =>
                            patch({
                              pageContent: {
                                ...draft.pageContent,
                                screenshots: updateAt(draft.pageContent.screenshots, i, {
                                  url: e.target.value || undefined,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                      <div className="sm:col-span-2">
                        {s.url ? (
                          <div className="flex items-start gap-3">
                            <img
                              src={s.url}
                              alt={s.alt || s.ref}
                              className="h-20 w-auto max-w-[220px] rounded-lg border border-white/10 object-cover"
                            />
                            <button
                              type="button"
                              className="btn-ghost !px-3 !py-1.5 text-xs"
                              onClick={() =>
                                patch({
                                  pageContent: {
                                    ...draft.pageContent,
                                    screenshots: updateAt(draft.pageContent.screenshots, i, {
                                      url: undefined,
                                      status: 'pending-owner-chrome-capture',
                                    }),
                                  },
                                })
                              }
                            >
                              Remove image
                            </button>
                          </div>
                        ) : (
                          <label className="btn-ghost inline-flex cursor-pointer items-center gap-2 !px-3 !py-2 text-xs">
                            {shotBusy === i ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Upload className="h-4 w-4" />
                            )}
                            {shotBusy === i ? 'Preparing image…' : 'Upload screenshot image'}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (!file) return;
                                setShotBusy(i);
                                setShotError(null);
                                try {
                                  const dataUrl = await imageFileToDataUrl(file);
                                  patch({
                                    pageContent: {
                                      ...draft.pageContent,
                                      screenshots: updateAt(draft.pageContent.screenshots, i, {
                                        url: dataUrl,
                                        status: 'ready',
                                      }),
                                    },
                                  });
                                } catch {
                                  setShotError({
                                    i,
                                    text: 'That image could not be prepared — try a smaller PNG or JPG screenshot.',
                                  });
                                } finally {
                                  setShotBusy(null);
                                }
                              }}
                            />
                          </label>
                        )}
                        {shotError && shotError.i === i && (
                          <p className="mt-2 text-xs text-red-300">{shotError.text}</p>
                        )}
                        <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                          Same uploader as the Field Notes proof images: the picture is resized and
                          stored inside the record itself — no hosting, no URL to manage. It appears
                          on the page the moment you save.
                        </p>
                      </div>
                      <Field label="Alt text" className="sm:col-span-2">
                        <input
                          className="input-dark"
                          value={s.alt}
                          onChange={(e) =>
                            patch({
                              pageContent: {
                                ...draft.pageContent,
                                screenshots: updateAt(draft.pageContent.screenshots, i, {
                                  alt: e.target.value,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                      <Field label="Caption" className="sm:col-span-2">
                        <input
                          className="input-dark"
                          value={s.caption}
                          onChange={(e) =>
                            patch({
                              pageContent: {
                                ...draft.pageContent,
                                screenshots: updateAt(draft.pageContent.screenshots, i, {
                                  caption: e.target.value,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                    </ItemCard>
                  ))}
                  <button
                    type="button"
                    className="btn-ghost w-full"
                    onClick={() =>
                      patch({
                        pageContent: {
                          ...draft.pageContent,
                          screenshots: [
                            ...draft.pageContent.screenshots,
                            {
                              ref: '',
                              filename: '',
                              subject: '',
                              alt: '',
                              caption: '',
                              status: 'pending-owner-chrome-capture',
                            },
                          ],
                        },
                      })
                    }
                  >
                    <Plus className="h-4 w-4" /> Add screenshot entry
                  </button>
                </div>
              </Accordion>

              {/* SEO */}
              <Accordion
                title="SEO"
                desc="Meta title and description for the extension page, its canonical path, and the FAQ (mirrored into FAQPage structured data with identical wording)."
                open={!!open.seo}
                onToggle={() => toggleSection('seo')}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Meta title" className="sm:col-span-2">
                    <input
                      className="input-dark"
                      value={draft.seo.title}
                      onChange={(e) => patchBlock('seo', { title: e.target.value })}
                    />
                  </Field>
                  <Field label="Meta description" className="sm:col-span-2">
                    <textarea
                      rows={2}
                      className="input-dark"
                      value={draft.seo.metaDescription}
                      onChange={(e) => patchBlock('seo', { metaDescription: e.target.value })}
                    />
                  </Field>
                  <Field label="Canonical path">
                    <input
                      className="input-dark font-mono text-sm"
                      value={draft.seo.canonical}
                      onChange={(e) => patchBlock('seo', { canonical: e.target.value })}
                    />
                  </Field>
                </div>
                <div className="space-y-4">
                  <p className="label-dark !mb-0">FAQ</p>
                  {draft.seo.faq.map((f, i) => (
                    <ItemCard
                      key={i}
                      index={i}
                      label="FAQ"
                      onRemove={() =>
                        patchBlock('seo', {
                          faq: draft.seo.faq.filter((_, idx) => idx !== i),
                        })
                      }
                    >
                      <Field label="Question" className="sm:col-span-2">
                        <input
                          className="input-dark"
                          value={f.q}
                          onChange={(e) =>
                            patchBlock('seo', {
                              faq: updateAt(draft.seo.faq, i, { q: e.target.value }),
                            })
                          }
                        />
                      </Field>
                      <Field label="Answer" className="sm:col-span-2">
                        <textarea
                          rows={3}
                          className="input-dark"
                          value={f.a}
                          onChange={(e) =>
                            patchBlock('seo', {
                              faq: updateAt(draft.seo.faq, i, { a: e.target.value }),
                            })
                          }
                        />
                      </Field>
                    </ItemCard>
                  ))}
                  <button
                    type="button"
                    className="btn-ghost w-full"
                    onClick={() =>
                      patchBlock('seo', { faq: [...draft.seo.faq, { q: '', a: '' }] })
                    }
                  >
                    <Plus className="h-4 w-4" /> Add FAQ
                  </button>
                </div>
              </Accordion>

              {/* Privacy policy */}
              <Accordion
                title="Privacy policy"
                desc="This extension's own policy page at /privacy/<slug> — composed here, section by section. The page exists publicly only while the policy is enabled. The Limited Use sentence is a verbatim Chrome Web Store requirement: never edit its words."
                open={!!open.privacy}
                onToggle={() => toggleSection('privacy')}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Policy enabled (the page is public)">
                    <label className="flex items-center gap-2.5 pt-2 text-sm text-slate-200">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-emerald-400"
                        checked={draft.privacyPolicy.enabled}
                        onChange={(e) =>
                          patchBlock('privacyPolicy', { enabled: e.target.checked })
                        }
                      />
                      Enabled — /privacy/{draft.identity.slug || '<slug>'} is live
                    </label>
                  </Field>
                  <Field label="Last updated (e.g. 2026-12-04)">
                    <input
                      className="input-dark font-mono text-sm"
                      value={draft.privacyPolicy.updatedAt}
                      onChange={(e) =>
                        patchBlock('privacyPolicy', { updatedAt: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Plain-English summary (the box at the top of the page)" className="sm:col-span-2">
                    <textarea
                      className="input-dark"
                      rows={3}
                      value={draft.privacyPolicy.summary}
                      onChange={(e) =>
                        patchBlock('privacyPolicy', { summary: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Introduction paragraph" className="sm:col-span-2">
                    <textarea
                      className="input-dark"
                      rows={3}
                      value={draft.privacyPolicy.intro}
                      onChange={(e) => patchBlock('privacyPolicy', { intro: e.target.value })}
                    />
                  </Field>
                  <Field
                    label="Limited Use statement (verbatim — do not edit the sentence)"
                    className="sm:col-span-2"
                  >
                    <textarea
                      className="input-dark font-mono text-sm"
                      rows={3}
                      value={draft.privacyPolicy.limitedUse}
                      onChange={(e) =>
                        patchBlock('privacyPolicy', { limitedUse: e.target.value })
                      }
                    />
                  </Field>
                </div>

                <div className="mt-5 space-y-4">
                  <p className="label-dark !mb-0">
                    Sections — body format: blank line = new paragraph · lines starting
                    &quot;- &quot; are bullets · **bold** and `code` are honoured
                  </p>
                  {draft.privacyPolicy.sections.map((s, i) => (
                    <ItemCard
                      key={i}
                      index={i}
                      label={s.heading || 'SECTION'}
                      onRemove={() =>
                        patch({
                          privacyPolicy: {
                            ...draft.privacyPolicy,
                            sections: draft.privacyPolicy.sections.filter(
                              (_, idx) => idx !== i,
                            ),
                          },
                        })
                      }
                    >
                      <Field label="Heading" className="sm:col-span-2">
                        <input
                          className="input-dark"
                          value={s.heading}
                          onChange={(e) =>
                            patch({
                              privacyPolicy: {
                                ...draft.privacyPolicy,
                                sections: updateAt(draft.privacyPolicy.sections, i, {
                                  heading: e.target.value,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                      <Field label="Body" className="sm:col-span-2">
                        <textarea
                          className="input-dark"
                          rows={7}
                          value={s.body}
                          onChange={(e) =>
                            patch({
                              privacyPolicy: {
                                ...draft.privacyPolicy,
                                sections: updateAt(draft.privacyPolicy.sections, i, {
                                  body: e.target.value,
                                }),
                              },
                            })
                          }
                        />
                      </Field>
                    </ItemCard>
                  ))}
                  <button
                    type="button"
                    className="btn-ghost w-full"
                    onClick={() =>
                      patch({
                        privacyPolicy: {
                          ...draft.privacyPolicy,
                          sections: [
                            ...draft.privacyPolicy.sections,
                            { heading: '', body: '' },
                          ],
                        },
                      })
                    }
                  >
                    <Plus className="h-4 w-4" /> Add section
                  </button>
                  {draft.privacyPolicy.enabled && draft.identity.slug && (
                    <p className="text-xs text-slate-400">
                      Live page:{' '}
                      <a
                        href={`/privacy/${draft.identity.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-cyan-300 underline"
                      >
                        /privacy/{draft.identity.slug}
                      </a>{' '}
                      — it renders from this record the moment you save.
                    </p>
                  )}
                </div>
              </Accordion>

              {/* Store-listing mirror */}
              <Accordion
                title="Store-listing mirror"
                desc="The listing copy exactly as submitted to Google's dashboard — edited from the same text, so the console record and the Web Store submission never drift. The dashboard itself stays Google's; this is our side of it."
                open={!!open.mirror}
                onToggle={() => toggleSection('mirror')}
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Listing name">
                    <input
                      className="input-dark"
                      value={draft.storeListingMirror.name}
                      onChange={(e) => patchBlock('storeListingMirror', { name: e.target.value })}
                    />
                  </Field>
                  <Field label="Privacy policy URL">
                    <input
                      className="input-dark font-mono text-sm"
                      value={draft.storeListingMirror.privacyPolicyUrl}
                      onChange={(e) =>
                        patchBlock('storeListingMirror', { privacyPolicyUrl: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Short description" className="sm:col-span-2">
                    <textarea
                      rows={2}
                      className="input-dark"
                      value={draft.storeListingMirror.shortDescription}
                      onChange={(e) =>
                        patchBlock('storeListingMirror', { shortDescription: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Long description" className="sm:col-span-2">
                    <textarea
                      rows={10}
                      className="input-dark"
                      value={draft.storeListingMirror.longDescription}
                      onChange={(e) =>
                        patchBlock('storeListingMirror', { longDescription: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Category">
                    <input
                      className="input-dark"
                      value={draft.storeListingMirror.category}
                      onChange={(e) =>
                        patchBlock('storeListingMirror', { category: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Category fallback">
                    <input
                      className="input-dark"
                      value={draft.storeListingMirror.categoryFallback}
                      onChange={(e) =>
                        patchBlock('storeListingMirror', { categoryFallback: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Audience" className="sm:col-span-2">
                    <textarea
                      rows={2}
                      className="input-dark"
                      value={draft.storeListingMirror.audience}
                      onChange={(e) =>
                        patchBlock('storeListingMirror', { audience: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Privacy declarations — summary" className="sm:col-span-2">
                    <textarea
                      rows={3}
                      className="input-dark"
                      value={draft.storeListingMirror.privacyDeclarations.summary}
                      onChange={(e) =>
                        patch({
                          storeListingMirror: {
                            ...draft.storeListingMirror,
                            privacyDeclarations: {
                              ...draft.storeListingMirror.privacyDeclarations,
                              summary: e.target.value,
                            },
                          },
                        })
                      }
                    />
                  </Field>
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-2">
                  {(
                    [
                      ['collectsUserData', 'Collects user data'],
                      ['dataSoldToThirdParties', 'Data sold to third parties'],
                      ['dataTransferredToThirdParties', 'Data transferred to third parties'],
                      ['dataUsedForUnrelatedPurposes', 'Data used for unrelated purposes'],
                      ['dataUsedForCreditworthinessOrLending', 'Data used for creditworthiness / lending'],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-300"
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded accent-emerald-500"
                        checked={draft.storeListingMirror.privacyDeclarations[key]}
                        onChange={(e) =>
                          patch({
                            storeListingMirror: {
                              ...draft.storeListingMirror,
                              privacyDeclarations: {
                                ...draft.storeListingMirror.privacyDeclarations,
                                [key]: e.target.checked,
                              },
                            },
                          })
                        }
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <div className="space-y-4">
                  <p className="label-dark !mb-0">Permission justifications (rendered on the page)</p>
                  {draft.storeListingMirror.permissionJustifications.map((p, i) => (
                    <ItemCard
                      key={i}
                      index={i}
                      label="PERMISSION"
                      onRemove={() =>
                        patchBlock('storeListingMirror', {
                          permissionJustifications:
                            draft.storeListingMirror.permissionJustifications.filter(
                              (_, idx) => idx !== i,
                            ),
                        })
                      }
                    >
                      <Field label="Permission" className="sm:col-span-2">
                        <input
                          className="input-dark font-mono text-sm"
                          value={p.permission}
                          onChange={(e) =>
                            patchBlock('storeListingMirror', {
                              permissionJustifications: updateAt(
                                draft.storeListingMirror.permissionJustifications,
                                i,
                                { permission: e.target.value },
                              ),
                            })
                          }
                        />
                      </Field>
                      <Field label="Justification" className="sm:col-span-2">
                        <textarea
                          rows={3}
                          className="input-dark"
                          value={p.justification}
                          onChange={(e) =>
                            patchBlock('storeListingMirror', {
                              permissionJustifications: updateAt(
                                draft.storeListingMirror.permissionJustifications,
                                i,
                                { justification: e.target.value },
                              ),
                            })
                          }
                        />
                      </Field>
                    </ItemCard>
                  ))}
                  <button
                    type="button"
                    className="btn-ghost w-full"
                    onClick={() =>
                      patchBlock('storeListingMirror', {
                        permissionJustifications: [
                          ...draft.storeListingMirror.permissionJustifications,
                          { permission: '', justification: '' },
                        ],
                      })
                    }
                  >
                    <Plus className="h-4 w-4" /> Add permission
                  </button>
                </div>
              </Accordion>
            </div>
          )}
         </div>
      </div>
        </>
      )}
    </div>
  );
}
