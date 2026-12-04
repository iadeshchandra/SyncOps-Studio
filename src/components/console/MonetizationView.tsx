import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Download, Loader2, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { cx } from '../../lib/format';
import LicensesManager from './LicensesManager';
import {
  buildExtConfig,
  loadExtEvents,
  loadExtFeatures,
  loadExtPlans,
  logExtEvent,
  saveExtFeatures,
  saveExtPlans,
} from '../../lib/extMonetization';
import {
  displayStatus,
  licenseDocId,
  loadLicenses,
  type ExtensionLicense,
} from '../../lib/licenses';
import { loadPurchases, type ExtPurchase } from '../../lib/extCommerce';
import type {
  ExtFeaturesDoc,
  ExtPlan,
  ExtPlansDoc,
} from '../../data/extMonetization';
import type { ExtensionRecord } from '../../data/extensions';

/**
 * Monetization view (CONSOLE-SYSTEM-SPEC §2) — a top-level view inside
 * the Extensions area, next to Records. Everything is driven by the
 * extension picker: plans, the feature matrix, licenses, reports and
 * the public config for ANY extension record, with zero per-extension
 * code. A future extension plugs in with only its record + its
 * registry paste (Features tab).
 *
 * Sovereignty law (design v2): the owner defines everything here —
 * plan names, prices, currencies, periods, which features each plan
 * includes, the default plan, enforcement. Nothing is preset. While
 * enforcement is off, everything is free for everyone.
 *
 * This system is fully separate from services data (spec §0): it
 * reads/writes only ext_plans, ext_features, ext_licenses,
 * ext_devices and ext_events — never orders, leads, quotes or
 * clients.
 */

type TabId = 'plans' | 'features' | 'licenses' | 'reports' | 'config';

const TABS: { id: TabId; label: string }[] = [
  { id: 'plans', label: 'Plans' },
  { id: 'features', label: 'Features' },
  { id: 'licenses', label: 'Licenses' },
  { id: 'reports', label: 'Reports' },
  { id: 'config', label: 'Config' },
];

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('block', className)}>
      <span className="label-dark">{label}</span>
      {children}
    </label>
  );
}

function newPlanId(): string {
  try {
    return crypto.randomUUID().slice(0, 8);
  } catch {
    return Math.random().toString(36).slice(2, 10);
  }
}

export default function MonetizationView({ extensions }: { extensions: ExtensionRecord[] }) {
  const [slug, setSlug] = useState<string>('');
  const [tab, setTab] = useState<TabId>('plans');
  const [plansDoc, setPlansDoc] = useState<ExtPlansDoc | null>(null);
  const [featuresDoc, setFeaturesDoc] = useState<ExtFeaturesDoc | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [deviceAlerts, setDeviceAlerts] = useState(0);

  // Fraud-control anomaly badge: 'device-alert' audit entries (device
  // limits hit, activation-failure spikes — written by the activation
  // endpoints) across ALL extensions in the last 7 days. A security
  // signal is never scoped away by the picker; hidden at zero.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const events = await loadExtEvents(200);
        const since = Date.now() - 7 * 24 * 60 * 60 * 1000;
        const n = events.filter(
          (e) => e.type === 'device-alert' && Date.parse(e.at) >= since,
        ).length;
        if (!cancelled) setDeviceAlerts(n);
      } catch {
        /* the badge is best-effort — the view stands without it */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!slug && extensions.length > 0) setSlug(extensions[0].identity.slug);
  }, [extensions, slug]);

  const record = extensions.find((e) => e.identity.slug === slug) ?? null;

  const reload = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    try {
      const [p, f] = await Promise.all([loadExtPlans(slug), loadExtFeatures(slug)]);
      setPlansDoc(p);
      setFeaturesDoc(f);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    setPlansDoc(null);
    setFeaturesDoc(null);
    setNotice(null);
    void reload();
  }, [reload]);

  const savePlans = async (doc: ExtPlansDoc, what: string) => {
    setSaving(true);
    setNotice(null);
    try {
      await saveExtPlans(slug, doc);
      setPlansDoc(doc);
      await logExtEvent(
        'config',
        slug,
        `${what} saved — ${doc.plans.length} plan(s), plans ${doc.plansPublished ? 'published' : 'unpublished'}, enforcement ${doc.enforcement ? 'ON' : 'off'}.`,
      );
      setNotice({ ok: true, text: `${what} saved.` });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  if (extensions.length === 0) {
    return (
      <div className="glass rounded-lg p-6 text-sm text-slate-400">
        No extension records yet — create one in the Records view first. Monetization is
        driven entirely by the extension picker, so a record is all a new extension needs.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="glass-strong flex flex-col gap-3 rounded-lg p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="h-display text-lg">Monetization &amp; licensing</h2>
          <p className="mt-1 max-w-xl text-sm text-slate-400">
            Plans, feature control, license keys and reports for every extension — defined
            here, by you, never hardcoded. Fully separate from services data.
          </p>
          {deviceAlerts > 0 && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-red-400/10 px-2.5 py-1 text-xs font-medium text-red-300">
              <ShieldAlert className="h-3.5 w-3.5" />
              {deviceAlerts} device alert{deviceAlerts === 1 ? '' : 's'} in the last 7 days
              — review the device lists in the Licenses tab.
            </p>
          )}
        </div>
        <Field label="Extension">
          <select
            className="input-dark !w-auto"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
          >
            {extensions.map((e) => (
              <option key={e.identity.slug} value={e.identity.slug}>
                {e.identity.name} ({e.identity.slug})
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cx(
              'rounded-full px-4 py-1.5 text-sm font-medium transition-colors',
              tab === t.id
                ? 'bg-emerald-400/15 text-emerald-300'
                : 'bg-slate-800/60 text-slate-400 hover:text-slate-200',
            )}
          >
            {t.label}
          </button>
        ))}
        {loading && <Loader2 className="ml-2 h-4 w-4 animate-spin self-center text-slate-500" />}
        {notice && (
          <span
            className={cx(
              'self-center text-sm font-medium',
              notice.ok ? 'text-emerald-400' : 'text-rose-400',
            )}
          >
            {notice.text}
          </span>
        )}
      </div>

      {slug && plansDoc && featuresDoc && (
        <>
          {tab === 'plans' && (
            <PlansTab
              doc={plansDoc}
              onChange={setPlansDoc}
              saving={saving}
              onSave={() => void savePlans(plansDoc, 'Plans')}
            />
          )}
          {tab === 'features' && (
            <FeaturesTab
              slug={slug}
              plansDoc={plansDoc}
              featuresDoc={featuresDoc}
              onPlansChange={setPlansDoc}
              onFeaturesSaved={setFeaturesDoc}
              saving={saving}
              onSavePlans={() => void savePlans(plansDoc, 'Feature matrix')}
              setNotice={setNotice}
            />
          )}
          {tab === 'licenses' && <LicensesManager slug={slug} plans={plansDoc.plans} />}
          {tab === 'reports' && (
            <ReportsTab extensions={extensions} slug={slug} plansDoc={plansDoc} />
          )}
          {tab === 'config' && (
            <ConfigTab
              slug={slug}
              version={record?.distribution.current_version ?? ''}
              plansDoc={plansDoc}
              featuresDoc={featuresDoc}
            />
          )}
        </>
      )}
    </div>
  );
}

/* ---------------------------------- Plans ---------------------------------- */

function PlansTab({
  doc,
  onChange,
  saving,
  onSave,
}: {
  doc: ExtPlansDoc;
  onChange: (d: ExtPlansDoc) => void;
  saving: boolean;
  onSave: () => void;
}) {
  const updatePlan = (i: number, patch: Partial<ExtPlan>) =>
    onChange({ ...doc, plans: doc.plans.map((p, idx) => (idx === i ? { ...p, ...patch } : p)) });

  const removePlan = (i: number) => {
    const plan = doc.plans[i];
    const featureMatrix = { ...doc.featureMatrix };
    delete featureMatrix[plan.id];
    onChange({
      ...doc,
      plans: doc.plans.filter((_, idx) => idx !== i),
      featureMatrix,
      defaultPlanId: doc.defaultPlanId === plan.id ? null : doc.defaultPlanId,
    });
  };

  const addPlan = () =>
    onChange({
      ...doc,
      plans: [
        ...doc.plans,
        {
          id: newPlanId(),
          name: '',
          price: 0,
          currency: 'USD',
          period: 'monthly',
          checkoutUrl: '',
          active: true,
          deviceLimit: 3,
          graceDays: 7,
        },
      ],
    });

  return (
    <section className="glass rounded-lg p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h3 className="h-display text-base">Plans — your words, your prices</h3>
          <p className="mt-1 text-sm text-slate-400">
            Nothing here is preset. Create the plans you want, name them as you like, and
            set the checkout link a buyer lands on. Checkout itself is v1-manual: after a
            payment notification, you issue the key from the Licenses tab.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={onSave} disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save plans
        </button>
      </div>

      <label className="mt-5 flex items-start gap-3 rounded-md border border-slate-800 bg-slate-950/60 p-4">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-400"
          checked={doc.plansPublished}
          onChange={(e) => onChange({ ...doc, plansPublished: e.target.checked })}
        />
        <span>
          <span className="text-sm font-medium text-slate-100">
            Publish plans on the extension&apos;s site page
          </span>
          <span className="mt-0.5 block text-sm text-slate-400">
            When on (and at least one plan is active), /extensions/&lt;slug&gt; renders a
            Pricing section from these plans — names, prices and the feature lists from
            the Features tab. Prices appear ONLY there and at checkout; the public
            config JSON never carries them.
          </span>
        </span>
      </label>

      <div className="mt-5 space-y-4">
        {doc.plans.length === 0 && (
          <p className="text-sm text-slate-500">
            No plans yet. The extension is free for everyone — exactly the shipped state.
          </p>
        )}
        {doc.plans.map((plan, i) => (
          <div key={plan.id} className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex items-start justify-between gap-3">
              <span className="telemetry text-cyan-400">PLAN {i + 1}</span>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-400/80 transition-colors hover:text-rose-300"
                onClick={() => removePlan(i)}
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Plan name (your words)">
                <input
                  className="input-dark"
                  value={plan.name}
                  onChange={(e) => updatePlan(i, { name: e.target.value })}
                />
              </Field>
              <Field label="Price">
                <input
                  className="input-dark"
                  type="number"
                  min="0"
                  step="0.01"
                  value={plan.price}
                  onChange={(e) => updatePlan(i, { price: Number(e.target.value) || 0 })}
                />
              </Field>
              <Field label="Currency (e.g. USD)">
                <input
                  className="input-dark font-mono text-sm"
                  value={plan.currency}
                  onChange={(e) => updatePlan(i, { currency: e.target.value })}
                />
              </Field>
              <Field label="Period">
                <select
                  className="input-dark"
                  value={plan.period}
                  onChange={(e) =>
                    updatePlan(i, { period: e.target.value as ExtPlan['period'] })
                  }
                >
                  <option value="once">One-time</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </Field>
              <Field label="Checkout link" className="sm:col-span-2">
                <input
                  className="input-dark font-mono text-sm"
                  placeholder="https://…"
                  value={plan.checkoutUrl}
                  onChange={(e) => updatePlan(i, { checkoutUrl: e.target.value })}
                />
              </Field>
              <Field label="Device limit — one device = one browser profile">
                <input
                  className="input-dark"
                  type="number"
                  min="0"
                  step="1"
                  value={plan.deviceLimit}
                  onChange={(e) =>
                    updatePlan(i, { deviceLimit: Math.max(0, Math.floor(Number(e.target.value) || 0)) })
                  }
                />
              </Field>
              <Field label="Grace days — offline leeway after expiry of a validation">
                <input
                  className="input-dark"
                  type="number"
                  min="0"
                  step="1"
                  value={plan.graceDays}
                  onChange={(e) =>
                    updatePlan(i, { graceDays: Math.max(0, Math.floor(Number(e.target.value) || 0)) })
                  }
                />
              </Field>
              <Field label="Active">
                <label className="flex items-center gap-2.5 pt-2 text-sm text-slate-200">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-emerald-400"
                    checked={plan.active}
                    onChange={(e) => updatePlan(i, { active: e.target.checked })}
                  />
                  Plan is active (offered on the page and issuable)
                </label>
              </Field>
            </div>
          </div>
        ))}
        <button type="button" className="btn-ghost w-full" onClick={addPlan}>
          <Plus className="h-4 w-4" /> Add plan
        </button>
      </div>
    </section>
  );
}

/* --------------------------------- Features --------------------------------- */

function FeaturesTab({
  slug,
  plansDoc,
  featuresDoc,
  onPlansChange,
  onFeaturesSaved,
  saving,
  onSavePlans,
  setNotice,
}: {
  slug: string;
  plansDoc: ExtPlansDoc;
  featuresDoc: ExtFeaturesDoc;
  onPlansChange: (d: ExtPlansDoc) => void;
  onFeaturesSaved: (d: ExtFeaturesDoc) => void;
  saving: boolean;
  onSavePlans: () => void;
  setNotice: (n: { ok: boolean; text: string } | null) => void;
}) {
  const [paste, setPaste] = useState('');
  const [pasteVersion, setPasteVersion] = useState(featuresDoc.registryVersion);
  const [pasteError, setPasteError] = useState('');
  const [savingRegistry, setSavingRegistry] = useState(false);

  useEffect(() => {
    setPasteVersion(featuresDoc.registryVersion);
    setPaste('');
    setPasteError('');
  }, [featuresDoc, slug]);

  const applyPaste = async () => {
    setPasteError('');
    let parsed: unknown;
    try {
      parsed = JSON.parse(paste);
    } catch {
      setPasteError('That is not valid JSON. Paste the registry array (or an object with a "features" array) exactly as shipped.');
      return;
    }
    const list = Array.isArray(parsed)
      ? parsed
      : (parsed as { features?: unknown })?.features;
    if (!Array.isArray(list)) {
      setPasteError('No feature array found — expected [{ "id": "…", "label": "…" }, …].');
      return;
    }
    const features: { id: string; label: string }[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      const f = item as { id?: unknown; label?: unknown };
      if (typeof f?.id !== 'string' || !f.id.trim()) {
        setPasteError('Every registry entry needs a string "id". Nothing was saved.');
        return;
      }
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      features.push({ id: f.id, label: typeof f.label === 'string' ? f.label : f.id });
    }
    const doc: ExtFeaturesDoc = { features, registryVersion: pasteVersion.trim() };
    setSavingRegistry(true);
    try {
      await saveExtFeatures(slug, doc);
      onFeaturesSaved(doc);
      await logExtEvent(
        'config',
        slug,
        `Feature registry updated — ${features.length} feature(s), registry version "${doc.registryVersion || '—'}".`,
      );
      setNotice({ ok: true, text: `Registry saved — ${features.length} features.` });
    } catch (e) {
      setPasteError(e instanceof Error ? e.message : 'Registry save failed.');
    } finally {
      setSavingRegistry(false);
    }
  };

  const toggleMatrix = (planId: string, featureId: string, on: boolean) => {
    const current = plansDoc.featureMatrix[planId] ?? [];
    const next = on
      ? [...new Set([...current, featureId])]
      : current.filter((id) => id !== featureId);
    onPlansChange({
      ...plansDoc,
      featureMatrix: { ...plansDoc.featureMatrix, [planId]: next },
    });
  };

  return (
    <section className="glass rounded-lg p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h3 className="h-display text-base">Features — the registry × your plans</h3>
          <p className="mt-1 text-sm text-slate-400">
            Feature IDs come only from the extension&apos;s shipped registry — the console
            never invents them. When you ship a new extension version, paste its registry
            here. Which plan includes which feature is your decision, in the matrix.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={onSavePlans} disabled={saving}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save matrix &amp; switches
        </button>
      </div>

      <div className="mt-5 rounded-md border border-slate-800 bg-slate-950/60 p-4">
        <p className="text-sm font-medium text-slate-100">Registry paste</p>
        <p className="mt-0.5 text-sm text-slate-400">
          Paste the registry JSON from the extension package (the FEATURES array from its
          features.js, as JSON) — or an object shaped {'{ "features": [ … ] }'}.
        </p>
        <textarea
          rows={5}
          className="input-dark mt-3 font-mono text-xs"
          placeholder='[{ "id": "audit", "label": "Single-page tag audit" }, …]'
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
        />
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Field label="Registry version (the extension version it shipped in)">
            <input
              className="input-dark font-mono text-sm"
              placeholder="e.g. 3.2.0"
              value={pasteVersion}
              onChange={(e) => setPasteVersion(e.target.value)}
            />
          </Field>
          <button
            type="button"
            className="btn-ghost"
            disabled={savingRegistry || !paste.trim()}
            onClick={() => void applyPaste()}
          >
            {savingRegistry && <Loader2 className="h-4 w-4 animate-spin" />} Save registry
          </button>
        </div>
        {pasteError && <p className="mt-2 text-sm text-red-300">{pasteError}</p>}
        <p className="mt-3 text-xs text-slate-500">
          Current registry: {featuresDoc.features.length} feature(s)
          {featuresDoc.registryVersion ? ` · from extension v${featuresDoc.registryVersion}` : ''}
          {featuresDoc.features.length === 0 &&
            ' — the code default for this slug (if any) is what you see; paste to override.'}
        </p>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <Field label="Default plan">
          <select
            className="input-dark"
            value={plansDoc.defaultPlanId ?? ''}
            onChange={(e) =>
              onPlansChange({ ...plansDoc, defaultPlanId: e.target.value || null })
            }
          >
            <option value="">No default</option>
            {plansDoc.plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name || '(unnamed plan)'}
              </option>
            ))}
          </select>
        </Field>
        <div>
          <span className="label-dark">Enforcement</span>
          <label className="flex items-start gap-2.5 pt-1 text-sm text-slate-200">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-emerald-400"
              checked={plansDoc.enforcement}
              onChange={(e) => onPlansChange({ ...plansDoc, enforcement: e.target.checked })}
            />
            <span>
              Enforcement ON — the matrix rules.
              <span className="mt-0.5 block text-slate-400">
                While off, everything is free for everyone — the extension fails open,
                whatever the matrix says.
              </span>
            </span>
          </label>
        </div>
      </div>

      <div className="mt-6">
        <p className="label-dark !mb-0">Feature matrix</p>
        {plansDoc.plans.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            Add a plan in the Plans tab first — the matrix needs at least one plan column.
          </p>
        ) : featuresDoc.features.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            No registry features yet — paste the registry above.
          </p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-700 text-slate-300">
                  <th className="py-2 pr-3 font-semibold">Feature</th>
                  {plansDoc.plans.map((p) => (
                    <th key={p.id} className="px-2 py-2 text-center font-semibold">
                      {p.name || '(unnamed)'}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {featuresDoc.features.map((f) => (
                  <tr key={f.id} className="border-b border-slate-800/60 align-middle">
                    <td className="py-2 pr-3">
                      <span className="font-mono text-xs text-slate-200">{f.id}</span>
                      <span className="block text-xs text-slate-500">{f.label}</span>
                    </td>
                    {plansDoc.plans.map((p) => (
                      <td key={p.id} className="px-2 py-2 text-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-emerald-400"
                          checked={(plansDoc.featureMatrix[p.id] ?? []).includes(f.id)}
                          onChange={(e) => toggleMatrix(p.id, f.id, e.target.checked)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

/* --------------------------------- Reports --------------------------------- */

function ReportsTab({
  extensions,
  slug,
  plansDoc,
}: {
  extensions: ExtensionRecord[];
  slug: string;
  plansDoc: ExtPlansDoc;
}) {
  const [scope, setScope] = useState<'current' | 'all'>('current');
  const [rows, setRows] = useState<ExtensionLicense[]>([]);
  const [purchases, setPurchases] = useState<ExtPurchase[]>([]);
  const [plansBySlug, setPlansBySlug] = useState<Record<string, ExtPlansDoc>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [licenses, purchaseRows, plansMap] = await Promise.all([
        loadLicenses(scope === 'current' ? slug : undefined),
        loadPurchases(scope === 'current' ? slug : undefined),
        (async () => {
          if (scope === 'current') return { [slug]: plansDoc };
          const entries = await Promise.all(
            extensions.map(
              async (e) => [e.identity.slug, await loadExtPlans(e.identity.slug)] as const,
            ),
          );
          return Object.fromEntries(entries) as Record<string, ExtPlansDoc>;
        })(),
      ]);
      setRows(licenses);
      setPurchases(purchaseRows);
      setPlansBySlug(plansMap);
    } catch {
      setError('Reports could not be loaded. Check the connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [scope, slug, plansDoc, extensions]);

  const funnel = useMemo(() => {
    const counts: Record<ExtPurchase['status'], number> = {
      'awaiting-payment': 0,
      'claim-submitted': 0,
      approved: 0,
      rejected: 0,
    };
    for (const p of purchases) counts[p.status] += 1;
    return counts;
  }, [purchases]);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const now = Date.now();
    const in30d = now - 30 * 24 * 60 * 60 * 1000;
    const counts = { active: 0, expired: 0, revoked: 0 };
    let issued30 = 0;
    let verifyTotal = 0;
    for (const r of rows) {
      counts[displayStatus(r)] += 1;
      if (new Date(r.issuedAt).getTime() >= in30d) issued30 += 1;
      verifyTotal += r.verifyCount || 0;
    }
    const today = new Date().toISOString().slice(0, 10);
    const inThirtyDays = new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const expiring = rows
      .filter(
        (r) =>
          displayStatus(r) === 'active' &&
          r.expiresAt !== null &&
          r.expiresAt >= today &&
          r.expiresAt <= inThirtyDays,
      )
      .sort((a, b) => (a.expiresAt! < b.expiresAt! ? -1 : 1));
    const recentVerifications = rows
      .filter((r) => r.lastVerifiedAt)
      .sort((a, b) => (a.lastVerifiedAt! < b.lastVerifiedAt! ? 1 : -1))
      .slice(0, 5);
    return { counts, issued30, verifyTotal, expiring, recentVerifications };
  }, [rows]);

  const revenueRows = useMemo(() => {
    const groups = new Map<
      string,
      { slug: string; planId: string; planName: string; count: number; unit: number | null; currency: string }
    >();
    for (const r of rows) {
      const key = `${r.extensionSlug}::${r.planId}`;
      const plan = plansBySlug[r.extensionSlug]?.plans.find((p) => p.id === r.planId);
      const g =
        groups.get(key) ??
        {
          slug: r.extensionSlug,
          planId: r.planId,
          planName: plan?.name ?? r.planName,
          count: 0,
          unit: plan ? plan.price : null,
          currency: plan?.currency ?? '',
        };
      g.count += 1;
      groups.set(key, g);
    }
    return [...groups.values()].sort((a, b) => b.count - a.count);
  }, [rows, plansBySlug]);

  const exportCsv = () => {
    const head = [
      'keyPrefix', 'extension', 'buyerEmail', 'plan', 'status', 'source',
      'issuedAt', 'expiresAt', 'lastVerifiedAt', 'verifyCount',
    ];
    const esc = (v: string | number | null) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = rows.map((r) =>
      [
        r.keyPrefix ? `SOPA-${r.keyPrefix}` : '(no key yet)',
        r.extensionSlug,
        r.buyerEmail,
        r.planName,
        displayStatus(r),
        r.source,
        r.issuedAt,
        r.expiresAt ?? '',
        r.lastVerifiedAt ?? '',
        r.verifyCount,
      ]
        .map(esc)
        .join(','),
    );
    const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ext-licenses-${scope === 'current' ? slug : 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const statCard = (label: string, value: string | number, sub?: string) => (
    <div className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
      <p className="text-2xl font-bold text-white">{value}</p>
      <p className="mt-0.5 text-sm text-slate-300">{label}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </div>
  );

  return (
    <section className="glass rounded-lg p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h3 className="h-display text-base">Reports — licenses only, never services data</h3>
          <p className="mt-1 text-sm text-slate-400">
            Everything below is computed from the ext universe alone — ext_licenses,
            ext_plans and ext_purchases. No orders, leads, quotes or clients appear here,
            ever.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="input-dark !w-auto"
            value={scope}
            onChange={(e) => setScope(e.target.value as 'current' | 'all')}
          >
            <option value="current">This extension</option>
            <option value="all">All extensions (combined)</option>
          </select>
          <button type="button" className="btn-ghost" onClick={exportCsv} disabled={rows.length === 0}>
            <Download className="h-4 w-4" /> Export CSV
          </button>
        </div>
      </div>

      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      {loading ? (
        <p className="mt-5 flex items-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading reports…
        </p>
      ) : (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {statCard('Licenses issued', rows.length, `${stats.issued30} in the last 30 days`)}
            {statCard('Active', stats.counts.active)}
            {statCard('Expired', stats.counts.expired)}
            {statCard('Revoked', stats.counts.revoked)}
          </div>

          <div className="mt-6">
            <p className="text-sm font-semibold text-slate-100">
              Purchase funnel — built-in checkout
            </p>
            <p className="text-xs text-slate-500">
              From ext_purchases in this scope. Plans sold through an external checkout link
              never enter this funnel — their sales live with the external provider.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {statCard('Awaiting payment', funnel['awaiting-payment'], 'purchase started, no claim yet')}
              {statCard('Claim submitted', funnel['claim-submitted'], 'waiting on your verification')}
              {statCard('Approved', funnel.approved, 'license issued')}
              {statCard('Rejected', funnel.rejected, 'claim could not be verified')}
            </div>
          </div>

          <div className="mt-6">
            <p className="text-sm font-semibold text-slate-100">Estimated revenue by plan</p>
            <p className="text-xs text-slate-500">
              Estimated revenue (plan price × licenses; no payment webhook yet) — v1 keys are
              issued by hand after a sale, so this values every license at its plan&apos;s
              current price. It is an estimate, not a payment record.
            </p>
            {revenueRows.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">No licenses yet in this scope.</p>
            ) : (
              <table className="mt-2 w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700 text-slate-300">
                    <th className="py-2 pr-3 font-semibold">Plan</th>
                    {scope === 'all' && <th className="py-2 pr-3 font-semibold">Extension</th>}
                    <th className="py-2 pr-3 font-semibold">Licenses</th>
                    <th className="py-2 pr-3 font-semibold">Est. revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {revenueRows.map((g) => (
                    <tr key={`${g.slug}::${g.planId}`} className="border-b border-slate-800/60">
                      <td className="py-2 pr-3 text-slate-200">{g.planName}</td>
                      {scope === 'all' && <td className="py-2 pr-3 text-slate-400">{g.slug}</td>}
                      <td className="py-2 pr-3 text-slate-300">{g.count}</td>
                      <td className="py-2 pr-3 text-slate-300">
                        {g.unit === null
                          ? 'Plan removed — price unknown'
                          : `${g.currency} ${(g.unit * g.count).toFixed(2)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <div>
              <p className="text-sm font-semibold text-slate-100">Expiring in the next 30 days</p>
              {stats.expiring.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">Nothing expires in the next 30 days.</p>
              ) : (
                <ul className="mt-2 space-y-1.5 text-sm text-slate-300">
                  {stats.expiring.map((r) => (
                    <li key={licenseDocId(r)} className="flex flex-wrap justify-between gap-2">
                      <span>
                        {r.buyerEmail} · {r.planName}
                        {scope === 'all' && <span className="text-slate-500"> · {r.extensionSlug}</span>}
                      </span>
                      <span className="text-amber-300">{r.expiresAt}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-100">Verification activity</p>
              <p className="mt-2 text-sm text-slate-300">
                {stats.verifyTotal} successful verification(s) recorded across this scope.
              </p>
              {stats.recentVerifications.length > 0 && (
                <ul className="mt-2 space-y-1.5 text-sm text-slate-300">
                  {stats.recentVerifications.map((r) => (
                    <li key={licenseDocId(r)} className="flex flex-wrap justify-between gap-2">
                      <span>
                        SOPA-{r.keyPrefix}… · {r.buyerEmail}
                      </span>
                      <span className="text-slate-500">{r.lastVerifiedAt?.slice(0, 10)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/* ---------------------------------- Config ---------------------------------- */

function ConfigTab({
  slug,
  version,
  plansDoc,
  featuresDoc,
}: {
  slug: string;
  version: string;
  plansDoc: ExtPlansDoc;
  featuresDoc: ExtFeaturesDoc;
}) {
  const config = buildExtConfig(plansDoc, featuresDoc, version);
  const url = `https://syncopsstudio.web.app/api/ext-config/${slug}.json`;
  return (
    <section className="glass rounded-lg p-5 sm:p-6">
      <h3 className="h-display text-base">Public config — what the extension reads</h3>
      <p className="mt-1 max-w-2xl text-sm text-slate-400">
        This JSON is generated from the saved ext_plans + ext_features docs. It carries plan
        names and feature IDs only — <strong className="text-slate-200">no prices, ever</strong>{' '}
        (prices live on the site page and at checkout). The extension fetches it only when a
        gated feature is used or a key is activated, and fails open if it cannot.
      </p>
      <p className="mt-3 text-sm text-slate-300">
        URL: <code className="rounded bg-slate-900 px-2 py-1 font-mono text-xs text-emerald-200">{url}</code>
      </p>
      <pre className="mt-4 max-h-[420px] overflow-auto rounded-md border border-slate-800 bg-slate-950/80 p-4 font-mono text-xs leading-relaxed text-slate-200">
        {JSON.stringify(config, null, 2)}
      </pre>
      <div className="mt-4 rounded-md border border-amber-500/30 bg-amber-500/[0.06] p-4 text-sm leading-relaxed text-slate-400">
        <strong className="text-slate-200">How this URL is served today:</strong> the live
        site serves a build-time snapshot at this URL, generated from the code defaults —
        correct for the shipped state (no plans, enforcement off). The Cloudflare Worker
        delivered with this system (ext-api-worker.js, pasted by the owner into the relay
        account when ready) serves the same JSON <em>live</em> from Firestore on every
        console save, and adds the POST /api/ext-verify endpoint. Until the Worker is
        pasted, console saves update Firestore immediately but the public snapshot only
        refreshes on the next site build.
      </div>
    </section>
  );
}
