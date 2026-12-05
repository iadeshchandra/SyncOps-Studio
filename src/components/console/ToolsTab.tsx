import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, RotateCcw } from 'lucide-react';
import { cx } from '../../lib/format';
import { saveSiteConfig, useSiteConfig } from '../../lib/siteConfig';
import { TOOLS, type ToolVisibility, type ToolVisibilityMap } from '../../data/tools';
import { cleanToolVisibilityMap, effectiveToolStatus } from '../../lib/toolVisibility';

/* ------------------------------------------------------------------ */
/* Tools CMS — hide a tool, show it again, or mark it coming soon,    */
/* with no code. Saved as one sparse map on `platformConfig/public`    */
/* via saveSiteConfig({ toolVisibility }): a saved entry wins for its  */
/* slug, an absent slug keeps its code default from data/tools.ts, and */
/* an empty map means "code defaults" everywhere. The public hub, the  */
/* header menus and each tool's own route read the same map through    */
/* usePublicTools() / ToolGate, so nothing can drift. No new           */
/* collection, no rules change.                                        */
/*                                                                     */
/* Static limitation, stated on the page: the sitemap, services.json   */
/* and llms.txt are built at push time from the code defaults, so a    */
/* hidden tool leaves those feeds until the next push — exactly like    */
/* console-born blog posts and extension records. The runtime hub,     */
/* menus and tool page filter live.                                    */
/* ------------------------------------------------------------------ */

const STATUS_OPTIONS: { value: ToolVisibility; label: string }[] = [
  { value: 'live', label: 'Live' },
  { value: 'soon', label: 'Coming soon' },
  { value: 'hidden', label: 'Hidden' },
];

const STATUS_CHIP: Record<ToolVisibility, string> = {
  live: 'bg-emerald-500/15 text-emerald-300',
  soon: 'bg-amber-500/15 text-amber-300',
  hidden: 'bg-rose-500/15 text-rose-300',
};

const STATUS_LABEL: Record<ToolVisibility, string> = {
  live: 'Live',
  soon: 'Coming soon',
  hidden: 'Hidden',
};

const STATUS_EFFECT: Record<ToolVisibility, string> = {
  live: 'Shown on the hub, in the menus and on its own page.',
  soon: 'Shown on the hub as coming soon — no link, and not in the menus.',
  hidden: 'Gone from the hub, the menus and its own page.',
};

export default function ToolsTab() {
  const { config, loading } = useSiteConfig();
  const [draft, setDraft] = useState<ToolVisibilityMap | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetArmed, setResetArmed] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!loading && !hydrated) {
      setDraft({ ...(config.toolVisibility ?? {}) });
      setHydrated(true);
    }
  }, [loading, hydrated, config]);

  const overridden = draft !== null && Object.keys(draft).length > 0;

  const setStatus = (slug: string, value: ToolVisibility, codeStatus: ToolVisibility) => {
    setDraft((d) => {
      if (d === null) return d;
      const next = { ...d };
      // An entry equal to the code default carries no information — drop
      // it so the saved map stays sparse and "empty = code defaults".
      if (value === codeStatus) delete next[slug];
      else next[slug] = value;
      return next;
    });
    setDirty(true);
    setResetArmed(false);
    setNotice(null);
  };

  const save = async () => {
    if (draft === null) return;
    const clean = cleanToolVisibilityMap(draft);
    setSaving(true);
    setNotice(null);
    try {
      await saveSiteConfig({ toolVisibility: clean });
      setDraft(clean);
      setDirty(false);
      setNotice({ ok: true, text: 'Saved — live on next load.' });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  // In-app two-step reset (window.confirm is banned).
  const reset = async () => {
    setResetting(true);
    setNotice(null);
    try {
      await saveSiteConfig({ toolVisibility: {} });
      setDraft({});
      setDirty(false);
      setNotice({ ok: true, text: 'Reset — built-in defaults are live on next load.' });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Reset failed.' });
    } finally {
      setResetting(false);
      setResetArmed(false);
    }
  };

  if (draft === null) {
    return (
      <div className="space-y-6">
        <p className="text-sm text-slate-400">Loading…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="glass-strong flex flex-col gap-3 rounded-lg p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="h-display text-lg">Tools</h2>
          <p className="mt-1 max-w-xl text-sm text-slate-400">
            Hide a tool, show it again, or mark it coming soon — no code. Saving publishes to
            the live site: the hub, the menus and the tool&apos;s own page follow the map on the
            next load. Search listings, the sitemap and the AI feeds still list a hidden tool
            until the next push.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={cx(
              'telemetry rounded px-1.5 py-0.5',
              overridden
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-slate-500/15 text-slate-400',
            )}
          >
            {overridden ? 'CONSOLE OVERRIDE' : 'BUILT-IN DEFAULTS'}
          </span>
          {dirty && <span className="telemetry text-amber-300">● UNSAVED CHANGES</span>}
          {notice && (
            <span
              className={cx(
                'inline-flex items-center gap-1.5 text-sm font-medium',
                notice.ok ? 'text-emerald-400' : 'text-rose-400',
              )}
            >
              {notice.ok && <CheckCircle2 className="h-4 w-4" />}
              {notice.text}
            </span>
          )}
          <button
            type="button"
            className="btn-ghost !px-3 !py-2 text-xs"
            onClick={() => (resetArmed ? void reset() : setResetArmed(true))}
            disabled={resetting || saving}
          >
            {resetting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5" />
            )}
            {resetArmed ? 'Click again to confirm reset' : 'Reset to code defaults'}
          </button>
          <button className="btn-primary" onClick={save} disabled={saving || resetting}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save tools
          </button>
        </div>
      </div>

      {/* One row per tool */}
      {TOOLS.map((tool) => {
        const effective = effectiveToolStatus(tool, draft);
        const hasOverride = draft[tool.slug] !== undefined;
        return (
          <section key={tool.slug} className="glass rounded-lg p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="h-display text-base">{tool.name}</h3>
                  <span
                    className={cx(
                      'telemetry rounded px-1.5 py-0.5',
                      STATUS_CHIP[effective],
                    )}
                  >
                    {STATUS_LABEL[effective].toUpperCase()}
                  </span>
                </div>
                <p className="mt-1 font-mono text-xs text-slate-500">/tools/{tool.slug}</p>
                <p className="mt-1 text-sm text-slate-400">{STATUS_EFFECT[effective]}</p>
                {hasOverride ? (
                  <p className="mt-1 text-xs text-amber-300">
                    Saved override — code default is {STATUS_LABEL[tool.status]}.
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    Code default is {STATUS_LABEL[tool.status]} — nothing saved for this tool.
                  </p>
                )}
              </div>
              <div
                role="group"
                aria-label={`Visibility for ${tool.name}`}
                className="flex shrink-0 overflow-hidden rounded-lg border border-slate-800"
              >
                {STATUS_OPTIONS.map((opt) => {
                  const selected = effective === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setStatus(tool.slug, opt.value, tool.status)}
                      className={cx(
                        'px-3 py-2 text-xs font-semibold transition-colors',
                        selected
                          ? STATUS_CHIP[opt.value]
                          : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
