import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { firestoreSdk, getDb, isDemoMode } from '../../lib/firebase';
import { useSiteConfig, saveSiteConfig } from '../../lib/siteConfig';
import {
  getPaymentSettings,
  savePaymentSettingsWithHistory,
  listMethodHistory,
  PAY_REGIONS,
  type PaymentMethodConfig,
  type PaymentMethodHistoryEntry,
} from '../../lib/payments';
import {
  loadFollowUpTiming,
  saveFollowUpTiming,
  FOLLOW_UP_TIMING_LIMITS,
  type FollowUpTiming,
} from '../../lib/followUpTiming';
import { imageFileToDataUrl } from '../../lib/files';
import { OWNER_EMAILS, logAudit } from '../../lib/admin';
import { cx } from '../../lib/format';

const ADMINS_LS_KEY = 'syncops_admins';

async function loadManagedOwners(): Promise<string[]> {
  const liveDb = await getDb();
  if (isDemoMode || !liveDb) {
    try {
      const raw = JSON.parse(localStorage.getItem(ADMINS_LS_KEY) ?? '[]') as unknown;
      return Array.isArray(raw) ? (raw as string[]) : [];
    } catch {
      return [];
    }
  }
  const { doc, getDoc } = await firestoreSdk();
  const snap = await getDoc(doc(liveDb, 'platformConfig', 'admins'));
  const data = snap.data() as { owners?: string[] } | undefined;
  return Array.isArray(data?.owners) ? data.owners : [];
}

async function saveManagedOwners(owners: string[]): Promise<void> {
  const liveDb = await getDb();
  if (isDemoMode || !liveDb) {
    localStorage.setItem(ADMINS_LS_KEY, JSON.stringify(owners));
    return;
  }
  const { doc, setDoc } = await firestoreSdk();
  await setDoc(doc(liveDb, 'platformConfig', 'admins'), { owners, updatedAt: Date.now() }, { merge: true });
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-md border border-slate-800 bg-slate-950/60 px-4 py-3 text-left transition-colors hover:border-slate-600"
    >
      <span>
        <span className="block text-sm font-semibold text-slate-200">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-slate-400">{hint}</span>}
      </span>
      <span
        className={cx(
          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors',
          checked ? 'bg-emerald-500' : 'bg-slate-700',
        )}
      >
        <span
          className={cx(
            'inline-block h-4 w-4 transform rounded-full bg-white transition-transform',
            checked ? 'translate-x-6' : 'translate-x-1',
          )}
        />
      </span>
    </button>
  );
}

function dayWord(n: number): string {
  return `${n} day${n === 1 ? '' : 's'}`;
}

export default function SettingsTab() {
  const { config, loading: configLoading } = useSiteConfig();

  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [enableLabs, setEnableLabs] = useState(true);
  const [enableHireModal, setEnableHireModal] = useState(true);
  const [hydrated, setHydrated] = useState(false);

  const [owners, setOwners] = useState<string[]>([]);
  const [ownersLoading, setOwnersLoading] = useState(true);
  const [newOwner, setNewOwner] = useState('');
  const [ownerError, setOwnerError] = useState<string | null>(null);
  // Two-step owner removal (2026-12-12 safety batch): removing an
  // owner revokes console access — it was one click with no confirm
  // and no error surface if the write failed.
  const [armedRemoveOwner, setArmedRemoveOwner] = useState<string | null>(null);

  const [timingInputs, setTimingInputs] = useState({ firstTouch: '1', nudgeA: '3', nudgeB: '5' });
  const [timingEffective, setTimingEffective] = useState<FollowUpTiming | null>(null);
  const [timingSaving, setTimingSaving] = useState(false);
  const [timingNotice, setTimingNotice] = useState<string | null>(null);
  const [timingError, setTimingError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadFollowUpTiming()
      .then((t) => {
        if (cancelled) return;
        setTimingEffective(t);
        setTimingInputs({
          firstTouch: String(t.firstTouchDays),
          nudgeA: String(t.nudgeADays),
          nudgeB: String(t.nudgeBDays),
        });
      })
      .catch(() => {
        /* the shipped defaults stay in the form */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveTiming = async () => {
    const parsed = {
      firstTouchDays: Number(timingInputs.firstTouch),
      nudgeADays: Number(timingInputs.nudgeA),
      nudgeBDays: Number(timingInputs.nudgeB),
    };
    const inRange = (v: number, min: number, max: number) =>
      Number.isInteger(v) && v >= min && v <= max;
    if (
      !inRange(parsed.firstTouchDays, FOLLOW_UP_TIMING_LIMITS.firstTouchDays.min, FOLLOW_UP_TIMING_LIMITS.firstTouchDays.max) ||
      !inRange(parsed.nudgeADays, FOLLOW_UP_TIMING_LIMITS.nudgeADays.min, FOLLOW_UP_TIMING_LIMITS.nudgeADays.max) ||
      !inRange(parsed.nudgeBDays, FOLLOW_UP_TIMING_LIMITS.nudgeBDays.min, FOLLOW_UP_TIMING_LIMITS.nudgeBDays.max)
    ) {
      setTimingNotice(null);
      setTimingError(
        `Whole days only: first follow-up wait ${FOLLOW_UP_TIMING_LIMITS.firstTouchDays.min}–${FOLLOW_UP_TIMING_LIMITS.firstTouchDays.max}, each nudge wait ${FOLLOW_UP_TIMING_LIMITS.nudgeADays.min}–${FOLLOW_UP_TIMING_LIMITS.nudgeADays.max}.`,
      );
      return;
    }
    setTimingSaving(true);
    setTimingError(null);
    setTimingNotice(null);
    try {
      await saveFollowUpTiming(parsed);
      setTimingEffective(parsed);
      setTimingNotice('Saved — the brief uses these waits from its next run. No deploy needed.');
    } catch {
      setTimingError('Could not save. Please try again.');
    } finally {
      setTimingSaving(false);
    }
  };

  const [payMethods, setPayMethods] = useState<PaymentMethodConfig[]>([]);
  const [paySaving, setPaySaving] = useState(false);
  const [payNotice, setPayNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPaymentSettings()
      .then((ps) => {
        if (!cancelled) setPayMethods(ps.methods);
      })
      .catch(() => {
        /* settings simply start empty */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const updateMethod = (id: string, patch: Partial<PaymentMethodConfig>) =>
    setPayMethods((list) => list.map((m) => (m.id === id ? { ...m, ...patch } : m)));

  const [historyOpen, setHistoryOpen] = useState<string | null>(null);
  const [historyMap, setHistoryMap] = useState<Record<string, PaymentMethodHistoryEntry[]>>({});
  const [historyLoading, setHistoryLoading] = useState(false);

  const toggleHistory = async (methodId: string) => {
    if (historyOpen === methodId) {
      setHistoryOpen(null);
      return;
    }
    setHistoryOpen(methodId);
    if (!historyMap[methodId]) {
      setHistoryLoading(true);
      try {
        const list = await listMethodHistory(methodId);
        setHistoryMap((prev) => ({ ...prev, [methodId]: list }));
      } catch {
        setHistoryMap((prev) => ({ ...prev, [methodId]: [] }));
      } finally {
        setHistoryLoading(false);
      }
    }
  };

  const restoreFromHistory = (methodId: string, e: PaymentMethodHistoryEntry) => {
    const snap = e.snapshot;
    updateMethod(methodId, {
      label: snap.label,
      enabled: snap.enabled,
      number: snap.number,
      details: snap.details,
      link: snap.link,
      qrDataUrl: snap.qrDataUrl,
      instructions: snap.instructions,
    });
    setPayNotice(
      `Restored the ${new Date(e.at).toLocaleDateString()} version of ${snap.label} into the form — press "Save payment details" to make it live. The restore is recorded in history too.`,
    );
  };

  const handleSavePayments = async () => {
    setPaySaving(true);
    setPayNotice(null);
    try {
      await savePaymentSettingsWithHistory({
        bkashNumber: '',
        bkashQrDataUrl: '',
        wiseNote: '',
        payoneerNote: '',
        methods: payMethods,
      });
      setHistoryMap({});
      setPayNotice('Saved — clients now see their region’s methods in the portal when a balance is due.');
    } catch {
      setPayNotice('Could not save. Please try again.');
    } finally {
      setPaySaving(false);
    }
  };

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  useEffect(() => {
    if (configLoading || hydrated) return;
    setMaintenanceMode(!!config.maintenanceMode);
    setMaintenanceMessage(config.maintenanceMessage ?? '');
    setEnableLabs(config.enableLabs ?? true);
    setEnableHireModal(config.enableHireModal ?? true);
    setHydrated(true);
  }, [configLoading, hydrated, config]);

  const refreshOwners = useCallback(async () => {
    setOwnersLoading(true);
    try {
      setOwners(await loadManagedOwners());
    } finally {
      setOwnersLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshOwners();
  }, [refreshOwners]);

  const savePlatform = async (patch: Record<string, unknown>, auditAction: string, auditDetail?: string) => {
    setSaving(true);
    setNotice(null);
    try {
      await saveSiteConfig(patch);
      await logAudit(auditAction, auditDetail);
      setNotice({ ok: true, text: 'Saved.' });
    } catch (e) {
      setNotice({ ok: false, text: e instanceof Error ? e.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const addOwner = async () => {
    setOwnerError(null);
    const email = newOwner.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setOwnerError('Enter a valid email address.');
      return;
    }
    if (owners.includes(email) || OWNER_EMAILS.map((e) => e.toLowerCase()).includes(email)) {
      setOwnerError('This email already has owner access.');
      return;
    }
    const next = [...owners, email];
    try {
      await saveManagedOwners(next);
    } catch (e) {
      setOwnerError(e instanceof Error ? e.message : 'Could not save the owner list — nothing was changed.');
      return;
    }
    setOwners(next);
    setNewOwner('');
    await logAudit('settings.owner.add', email);
  };

  const removeOwner = async (email: string) => {
    const next = owners.filter((o) => o !== email);
    try {
      await saveManagedOwners(next);
    } catch (e) {
      setOwnerError(e instanceof Error ? e.message : 'Could not save the owner list — nothing was changed.');
      setArmedRemoveOwner(null);
      return;
    }
    setOwners(next);
    setArmedRemoveOwner(null);
    await logAudit('settings.owner.remove', email);
  };

  const resetDemoData = () => {
    const doomed = Object.keys(localStorage).filter((k) => k.startsWith('syncops_'));
    doomed.forEach((k) => localStorage.removeItem(k));
    setConfirmReset(false);
    setResetDone(true);
    void logAudit('settings.demo.reset', `${doomed.length} keys cleared`);
  };

  if (configLoading || !hydrated) {
    return (
      <div className="flex items-center justify-center py-16 text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span className="ml-2 text-sm">Loading platform settings…</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {notice && (
        <div
          className={cx(
            'flex items-center gap-2 rounded-lg border px-4 py-3 text-sm font-medium',
            notice.ok
              ? 'border-emerald-700/60 bg-emerald-950/60 text-emerald-300'
              : 'border-rose-800/60 bg-rose-950/60 text-rose-300',
          )}
        >
          {notice.ok && <CheckCircle2 className="h-4 w-4" />}
          {notice.text}
        </div>
      )}

      {/* Maintenance */}
      <section className="glass rounded-lg p-5 sm:p-6">
        <h3 className="h-display text-base">Maintenance mode</h3>
        <p className="mt-1 text-sm text-slate-400">
          When on, public routes show the maintenance message instead of the site.
        </p>
        <div className="mt-4 space-y-3">
          <Toggle
            checked={maintenanceMode}
            onChange={setMaintenanceMode}
            label="Maintenance mode"
            hint={maintenanceMode ? 'Site is showing the maintenance message.' : 'Site is live.'}
          />
          <label className="block">
            <span className="label-dark">Maintenance message</span>
            <textarea
              rows={2}
              className="input-dark"
              placeholder="SyncOps Studio is undergoing scheduled infrastructure maintenance. Back shortly."
              value={maintenanceMessage}
              onChange={(e) => setMaintenanceMessage(e.target.value)}
            />
          </label>
          <button
            className="btn-primary"
            disabled={saving}
            onClick={() =>
              void savePlatform(
                { maintenanceMode, maintenanceMessage: maintenanceMessage.trim() },
                'settings.maintenance',
                maintenanceMode ? 'enabled' : 'disabled',
              )
            }
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save maintenance settings
          </button>
        </div>
      </section>

      {/* Owner access */}
      <section className="glass rounded-lg p-5 sm:p-6">
        <h3 className="h-display text-base">Owner access</h3>
        <p className="mt-1 text-sm text-slate-400">
          Bootstrap: create the <span className="font-mono text-xs text-cyan-400">platformConfig/admins</span>{' '}
          document in the Firestore console once. Environment owners are read-only.
        </p>
        <div className="mt-4">
          <span className="label-dark">Environment owners</span>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {OWNER_EMAILS.length === 0 ? (
              <span className="telemetry">none configured</span>
            ) : (
              OWNER_EMAILS.map((e) => (
                <span key={e} className="rounded border border-slate-700 bg-slate-950/60 px-2.5 py-1 font-mono text-xs text-slate-300">
                  {e}
                </span>
              ))
            )}
          </div>
        </div>
        <div className="mt-4">
          <div className="flex items-center justify-between">
            <span className="label-dark">Firestore-managed owners</span>
            <button
              className="inline-flex items-center gap-1 text-xs text-slate-400 transition-colors hover:text-slate-200"
              onClick={() => void refreshOwners()}
            >
              <RefreshCw className={cx('h-3.5 w-3.5', ownersLoading && 'animate-spin')} /> Refresh
            </button>
          </div>
          {ownersLoading ? (
            <Loader2 className="mt-2 h-4 w-4 animate-spin text-slate-500" />
          ) : owners.length === 0 ? (
            <p className="telemetry mt-1.5">no managed owners yet</p>
          ) : (
            <ul className="mt-1.5 space-y-1.5">
              {owners.map((o) => (
                <li
                  key={o}
                  className="flex items-center justify-between rounded border border-slate-800 bg-slate-950/60 px-3 py-2"
                >
                  <span className="font-mono text-xs text-slate-300">{o}</span>
                  {armedRemoveOwner === o ? (
                    <span className="inline-flex items-center gap-2">
                      <span className="text-xs text-amber-200">Remove owner access?</span>
                      <button
                        className="text-xs font-semibold text-rose-300 transition-colors hover:text-rose-200"
                        onClick={() => void removeOwner(o)}
                      >
                        Yes — remove
                      </button>
                      <button
                        className="text-xs text-slate-400 transition-colors hover:text-slate-200"
                        onClick={() => setArmedRemoveOwner(null)}
                      >
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button
                      className="text-rose-400/80 transition-colors hover:text-rose-300"
                      onClick={() => setArmedRemoveOwner(o)}
                      aria-label={`Remove ${o}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex gap-2">
            <input
              type="email"
              className="input-dark"
              placeholder="owner@example.com"
              value={newOwner}
              onChange={(e) => setNewOwner(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void addOwner();
              }}
            />
            <button className="btn-ghost shrink-0" onClick={() => void addOwner()}>
              <Plus className="h-4 w-4" /> Add
            </button>
          </div>
          {ownerError && <p className="mt-2 text-sm text-rose-400">{ownerError}</p>}
        </div>
      </section>

      {/* Feature flags */}
      <section className="glass rounded-lg p-5 sm:p-6">
        <h3 className="h-display text-base">Feature flags</h3>
        <p className="mt-1 text-sm text-slate-400">
          Stored in <span className="font-mono text-xs text-cyan-400">platformConfig/public</span> and enforced
          live: Labs off sends /labs home; Hire Modal off replaces the order form with a
          paused-intake notice.
        </p>
        <div className="mt-4 space-y-3">
          <Toggle
            checked={enableLabs}
            onChange={(v) => {
              setEnableLabs(v);
              void savePlatform({ enableLabs: v }, 'settings.flag', `enableLabs=${v}`);
            }}
            label="SyncOps Labs"
            hint="Public engineering sandbox at /labs."
          />
          <Toggle
            checked={enableHireModal}
            onChange={(v) => {
              setEnableHireModal(v);
              void savePlatform({ enableHireModal: v }, 'settings.flag', `enableHireModal=${v}`);
            }}
            label="Hire Modal intake"
            hint="Architecture order flow across the site."
          />
        </div>
      </section>

      {/* Follow-up timing — the brief's lead delays, owner-controlled */}
      <section className="glass rounded-lg p-5 sm:p-6">
        <h3 className="h-display text-base">Follow-up timing</h3>
        <p className="mt-1 text-sm text-slate-400">
          How long the Studio Assistant's brief waits before it drafts each step of the
          lead follow-up sequence. Saved with the brief's own state; a change takes
          effect on the next brief run — no deploy, nothing to restart.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="label-dark">First follow-up wait (days)</span>
            <input
              type="number"
              min={FOLLOW_UP_TIMING_LIMITS.firstTouchDays.min}
              max={FOLLOW_UP_TIMING_LIMITS.firstTouchDays.max}
              step={1}
              className="input-dark"
              value={timingInputs.firstTouch}
              onChange={(e) => setTimingInputs((s) => ({ ...s, firstTouch: e.target.value }))}
            />
            <span className="mt-1 block text-xs text-slate-500">
              An unanswered lead waits this long before the brief drafts the first
              follow-up. 0 means the same day.
            </span>
          </label>
          <label className="block">
            <span className="label-dark">Report nudge wait (days)</span>
            <input
              type="number"
              min={FOLLOW_UP_TIMING_LIMITS.nudgeADays.min}
              max={FOLLOW_UP_TIMING_LIMITS.nudgeADays.max}
              step={1}
              className="input-dark"
              value={timingInputs.nudgeA}
              onChange={(e) => setTimingInputs((s) => ({ ...s, nudgeA: e.target.value }))}
            />
            <span className="mt-1 block text-xs text-slate-500">
              After the hand report goes out, this many quiet days before the brief
              drafts the check-in nudge.
            </span>
          </label>
          <label className="block">
            <span className="label-dark">Final nudge wait (days)</span>
            <input
              type="number"
              min={FOLLOW_UP_TIMING_LIMITS.nudgeBDays.min}
              max={FOLLOW_UP_TIMING_LIMITS.nudgeBDays.max}
              step={1}
              className="input-dark"
              value={timingInputs.nudgeB}
              onChange={(e) => setTimingInputs((s) => ({ ...s, nudgeB: e.target.value }))}
            />
            <span className="mt-1 block text-xs text-slate-500">
              After the first follow-up, this many quiet days before the brief drafts
              the final, loop-closing nudge.
            </span>
          </label>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Quote requests are always answered straight away — the visitor asked for a
          reply, so no wait applies to them. That rule is fixed; it is not one of
          these timings.
        </p>
        {timingEffective && (
          <p className="telemetry mt-3">
            In effect now: first follow-up{' '}
            {timingEffective.firstTouchDays === 0
              ? 'the same day'
              : `after ${dayWord(timingEffective.firstTouchDays)}`}{' '}
            · report nudge after {dayWord(timingEffective.nudgeADays)} · final nudge
            after {dayWord(timingEffective.nudgeBDays)}
          </p>
        )}
        {timingError && <p className="mt-2 text-sm text-rose-400">{timingError}</p>}
        {timingNotice && <p className="mt-2 text-sm text-emerald-300">{timingNotice}</p>}
        <button className="btn-primary mt-4" disabled={timingSaving} onClick={() => void handleSaveTiming()}>
          {timingSaving && <Loader2 className="h-4 w-4 animate-spin" />} Save follow-up timing
        </button>
      </section>

      {/* Payment receiving details — geo method system (Sanatani pattern) */}
      <section className="glass rounded-lg p-5 sm:p-6">
        <h3 className="h-display text-base">Payment receiving details</h3>
        <p className="mt-1 text-sm text-slate-400">
          The geo payment system, same as Sanatani Bandhan: methods are grouped by the
          client&rsquo;s region — the portal detects it automatically and shows that
          region&rsquo;s methods first. Shown only to signed-in clients with a balance due,
          never on the public site. Clients pay you directly (the studio never holds money),
          then submit a claim you verify.
        </p>

        {PAY_REGIONS.map((region) => (
          <div key={region.id} className="mt-6">
            <p className="label-dark">
              {region.flag} {region.name} · pays in {region.currency} ({region.currencySymbol})
            </p>
            <div className="mt-2.5 space-y-3">
              {payMethods
                .filter((m) => m.region === region.id)
                .map((m) => (
                  <div
                    key={m.id}
                    className="rounded-md border border-slate-800/80 bg-slate-950/60 px-4 py-3.5"
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="text-sm font-semibold text-slate-100">{m.label}</p>
                      <label className="ml-auto flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-300">
                        <input
                          type="checkbox"
                          checked={m.enabled}
                          onChange={(e) => updateMethod(m.id, { enabled: e.target.checked })}
                          className="h-4 w-4 accent-emerald-500"
                        />
                        Clients can use this
                      </label>
                    </div>
                    <p className="mt-2 text-xs">
                      {m.enabled && (m.number || m.details || m.link || m.qrDataUrl) ? (
                        <span className="font-semibold text-emerald-400">
                          ● Visible to clients in their portal
                        </span>
                      ) : (
                        <span className="text-slate-500">
                          ○ Hidden from clients —{' '}
                          {!m.enabled
                            ? 'turn on "Clients can use this"'
                            : 'add a number, QR, details or payment link first'}
                        </span>
                      )}
                    </p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {(m.type === 'mobile' || m.type === 'upi' || m.type === 'bangla_qr') && (
                        <label className="block">
                          <span className="label-dark">
                            {m.type === 'upi' ? 'UPI ID' : m.type === 'bangla_qr' ? 'Merchant number (optional)' : 'Number (Send Money)'}
                          </span>
                          <input
                            type="text"
                            value={m.number ?? ''}
                            onChange={(e) => updateMethod(m.id, { number: e.target.value })}
                            placeholder={m.type === 'upi' ? 'yourname@okbank' : '01XXXXXXXXX'}
                            className="input-dark mt-1.5 w-full"
                          />
                        </label>
                      )}
                      {(m.type === 'wise' || m.type === 'payoneer') && (
                        <label className="block">
                          <span className="label-dark">Account details clients should use</span>
                          <input
                            type="text"
                            value={m.details ?? ''}
                            onChange={(e) => updateMethod(m.id, { details: e.target.value })}
                            placeholder="e.g. email or account details"
                            className="input-dark mt-1.5 w-full"
                          />
                        </label>
                      )}
                      {(m.type === 'bangla_qr' || m.type === 'upi') && (
                        <label className="block">
                          <span className="label-dark">QR image</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f)
                                void imageFileToDataUrl(f)
                                  .then((url) => updateMethod(m.id, { qrDataUrl: url }))
                                  .catch(() => setPayNotice('That image could not be read.'));
                            }}
                            className="input-dark mt-1.5 w-full"
                          />
                        </label>
                      )}
                    </div>
                    <label className="mt-3 block">
                      <span className="label-dark">
                        Payment link (optional) — clients get a Pay button
                      </span>
                      <input
                        type="url"
                        value={m.link ?? ''}
                        onChange={(e) => updateMethod(m.id, { link: e.target.value })}
                        placeholder="https://wise.com/pay/… or any pay-here link"
                        className="input-dark mt-1.5 w-full"
                      />
                    </label>
                    {m.qrDataUrl && (
                      <img
                        src={m.qrDataUrl}
                        alt={`${m.label} QR preview`}
                        className="mt-3 w-full max-w-[180px] rounded-md border border-slate-700"
                      />
                    )}
                    <label className="mt-3 block">
                      <span className="label-dark">Instructions for the client (one step per line)</span>
                      <textarea
                        value={m.instructions.join('\n')}
                        onChange={(e) =>
                          updateMethod(m.id, {
                            instructions: e.target.value
                              .split('\n')
                              .map((x) => x.trim())
                              .filter(Boolean),
                          })
                        }
                        rows={3}
                        className="input-dark mt-1.5 w-full resize-none"
                      />
                    </label>
                    <div className="mt-3 border-t border-slate-800/70 pt-3">
                      <button
                        type="button"
                        onClick={() => void toggleHistory(m.id)}
                        className="text-xs font-semibold text-cyan-300 transition-colors hover:text-cyan-200"
                      >
                        {historyOpen === m.id
                          ? 'Hide history'
                          : 'History — every number, QR & link this method has used'}
                      </button>
                      {historyOpen === m.id && (
                        <div className="mt-2.5">
                          {historyLoading && !historyMap[m.id] ? (
                            <p className="text-xs text-slate-400">Loading history…</p>
                          ) : (historyMap[m.id] ?? []).length === 0 ? (
                            <p className="text-xs leading-relaxed text-slate-400">
                              No changes recorded yet. History starts with your next save —
                              from then on, every version of this method is kept here,
                              forever, and can be restored.
                            </p>
                          ) : (
                            <div className="space-y-2.5">
                              {(historyMap[m.id] ?? []).map((e) => (
                                <div
                                  key={e.id}
                                  className="rounded-md border border-slate-800/70 bg-slate-900/40 px-3 py-2.5"
                                >
                                  <p className="text-xs text-slate-400">
                                    <span className="font-semibold text-slate-100">
                                      {new Date(e.at).toLocaleString()}
                                    </span>{' '}
                                    · changed: {e.changedFields.join(', ')} · by {e.by}
                                  </p>
                                  <div className="mt-1.5 space-y-0.5 text-xs text-slate-400">
                                    {e.snapshot.number && (
                                      <p>
                                        Number:{' '}
                                        <span className="font-mono text-slate-200">
                                          {e.snapshot.number}
                                        </span>
                                      </p>
                                    )}
                                    {e.snapshot.details && <p>Details: {e.snapshot.details}</p>}
                                    {e.snapshot.link && (
                                      <p className="break-all">Link: {e.snapshot.link}</p>
                                    )}
                                    <p>
                                      {e.snapshot.enabled
                                        ? 'Clients could use this'
                                        : 'Was switched off'}
                                    </p>
                                    {!e.qrArchived && e.changedFields.includes('QR image') && (
                                      <p className="text-amber-300/90">
                                        The QR image changed in this version (that image was
                                        too large to archive).
                                      </p>
                                    )}
                                  </div>
                                  {e.snapshot.qrDataUrl && (
                                    <img
                                      src={e.snapshot.qrDataUrl}
                                      alt={`${m.label} QR from ${new Date(e.at).toLocaleDateString()}`}
                                      className="mt-2 w-full max-w-[110px] rounded border border-slate-700"
                                    />
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => restoreFromHistory(m.id, e)}
                                    className="mt-2 text-xs font-semibold text-emerald-300 transition-colors hover:text-emerald-200"
                                  >
                                    Restore this version
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        ))}

        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={() => void handleSavePayments()}
            disabled={paySaving}
            className="btn-primary px-4 py-2.5 text-sm disabled:opacity-50"
          >
            {paySaving ? 'Saving…' : 'Save payment details'}
          </button>
          {payNotice && <span className="text-sm text-slate-300">{payNotice}</span>}
        </div>
      </section>

      {/* Danger zone */}
      <section className="rounded-lg border border-rose-800/60 bg-rose-950/20 p-5 sm:p-6">
        <h3 className="flex items-center gap-2 text-base font-black tracking-tight text-rose-300">
          <ShieldAlert className="h-4 w-4" /> Danger zone
        </h3>
        <p className="mt-1 text-sm text-slate-400">
          Clears all <span className="font-mono text-xs">syncops_*</span> browser storage — demo user, demo orders,
          messages, keys, drafts. Works in demo mode.
        </p>
        {resetDone && (
          <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-emerald-400">
            <CheckCircle2 className="h-4 w-4" /> Demo data cleared.
          </p>
        )}
        <div className="mt-3">
          {confirmReset ? (
            <span className="inline-flex items-center gap-2">
              <button
                className="rounded-md bg-rose-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-rose-500"
                onClick={resetDemoData}
              >
                Confirm reset
              </button>
              <button className="btn-ghost" onClick={() => setConfirmReset(false)}>
                Cancel
              </button>
            </span>
          ) : (
            <button
              className="rounded-md border border-rose-700/70 bg-rose-950/40 px-4 py-2 text-sm font-bold text-rose-300 transition-colors hover:border-rose-500 hover:text-rose-200"
              onClick={() => {
                setResetDone(false);
                setConfirmReset(true);
              }}
            >
              Reset demo data
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
