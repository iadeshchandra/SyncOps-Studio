import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { KeyRound, MonitorSmartphone, Search } from 'lucide-react';
import SalesQueue from './SalesQueue';
import {
  displayStatus,
  extendLicense,
  issueLicense,
  licenseDocId,
  loadLicenses,
  moveLicensePlan,
  setLicenseStatus,
  type ExtensionLicense,
} from '../../lib/licenses';
import { logExtEvent } from '../../lib/extMonetization';
import {
  activeDeviceCount,
  deactivateDevice,
  loadDevicesForLicense,
  loadDevicesForLicenses,
  resetDevicesForLicense,
  type ExtDevice,
} from '../../lib/devices';
import type { ExtPlan } from '../../data/extMonetization';

/**
 * The Licenses tab of the Monetization view (CONSOLE-SYSTEM-SPEC §2.4)
 * for ONE extension: table + search, manual issue (the raw key is
 * shown exactly once — only its SHA-256 hash is stored), revoke /
 * restore, extend (+30 days / +1 year / lifetime) and move-plan.
 *
 * Buyer emails live only in ext_licenses (spec §0/§5) — this component
 * never touches leads, orders or clients.
 */
export default function LicensesManager({
  slug,
  plans,
}: {
  slug: string;
  plans: ExtPlan[];
}) {
  const [rows, setRows] = useState<ExtensionLicense[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [email, setEmail] = useState('');
  const [planId, setPlanId] = useState('');
  const [expiryMode, setExpiryMode] = useState<'lifetime' | 'date'>('lifetime');
  const [expiryDate, setExpiryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [issuedKey, setIssuedKey] = useState('');
  const [copied, setCopied] = useState(false);
  const [busyHash, setBusyHash] = useState('');
  const [devicesByLicense, setDevicesByLicense] = useState<Record<string, ExtDevice[]>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [deviceBusy, setDeviceBusy] = useState('');
  const [resetArmed, setResetArmed] = useState<string | null>(null);
  // Two-step revoke (2026-12-12 safety batch): revoking cuts a
  // paying buyer's extension off — it was one click. Restore stays
  // one click; only the destructive direction arms.
  const [revokeArmed, setRevokeArmed] = useState<string | null>(null);
  const [deactivateArmed, setDeactivateArmed] = useState<string | null>(null);

  const refreshDevices = useCallback(
    async (licenses: ExtensionLicense[]) => {
      try {
        const all = await loadDevicesForLicenses(licenses.map((l) => licenseDocId(l)));
        const grouped: Record<string, ExtDevice[]> = {};
        for (const d of all) {
          (grouped[d.licenseRef] ??= []).push(d);
        }
        setDevicesByLicense(grouped);
      } catch {
        /* device lists are best-effort — the license table stands alone */
      }
    },
    [],
  );

  const refresh = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError('');
    try {
      const licenses = await loadLicenses(slug);
      setRows(licenses);
      void refreshDevices(licenses);
    } catch {
      setError('The license list could not be loaded. Check the connection and reopen this tab.');
    } finally {
      setLoading(false);
    }
  }, [slug, refreshDevices]);

  const reloadDevicesFor = async (licenseRef: string) => {
    const devices = await loadDevicesForLicense(licenseRef);
    setDevicesByLicense((prev) => ({ ...prev, [licenseRef]: devices }));
    return devices;
  };

  const onDeactivateDevice = async (r: ExtensionLicense, device: ExtDevice) => {
    const docId = device.id ?? device.installIdHash;
    setDeviceBusy(docId);
    setError('');
    try {
      await deactivateDevice(docId);
      const devices = await reloadDevicesFor(licenseDocId(r));
      await logExtEvent(
        'device',
        slug,
        `Device deactivated from the Licenses tab — ${activeDeviceCount(devices)} active device(s) remain on that license.`,
      );
    } catch {
      setError('That device could not be deactivated — try again.');
    } finally {
      setDeviceBusy('');
    }
  };

  const onResetDevices = async (r: ExtensionLicense) => {
    const ref = licenseDocId(r);
    setDeviceBusy(`reset:${ref}`);
    setError('');
    try {
      const n = await resetDevicesForLicense(ref);
      await reloadDevicesFor(ref);
      setResetArmed(null);
      await logExtEvent(
        'device',
        slug,
        `All devices reset from the Licenses tab — ${n} device(s) deactivated; 0 active device(s) remain on that license.`,
      );
    } catch {
      setError('The device reset could not be completed — try again.');
    } finally {
      setDeviceBusy('');
    }
  };

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!planId && plans.length > 0) setPlanId(plans[0].id);
  }, [plans, planId]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.buyerEmail.toLowerCase().includes(q) ||
        r.keyPrefix.toLowerCase().includes(q) ||
        r.planName.toLowerCase().includes(q),
    );
  }, [rows, search]);

  const planNameFor = (id: string, fallback: string) =>
    plans.find((p) => p.id === id)?.name ?? fallback;

  const onIssue = async () => {
    setError('');
    if (!email.trim() || !email.includes('@')) {
      setError('Enter the buyer’s email first — the key is listed under it.');
      return;
    }
    const plan = plans.find((p) => p.id === planId);
    if (!plan) {
      setError('Pick a plan for this key — create one in the Plans tab first if none exists yet.');
      return;
    }
    if (expiryMode === 'date' && !expiryDate) {
      setError('Pick an expiry date, or choose Lifetime.');
      return;
    }
    setIssuing(true);
    try {
      const { key, license } = await issueLicense({
        slug,
        planId: plan.id,
        planName: plan.name,
        buyerEmail: email,
        expiresAt: expiryMode === 'lifetime' ? null : expiryDate,
        notes,
      });
      setIssuedKey(key);
      setCopied(false);
      setRows((prev) => [license, ...prev]);
      setEmail('');
      setNotes('');
    } catch {
      setError('The key could not be issued. Nothing was saved — try again.');
    } finally {
      setIssuing(false);
    }
  };

  const ext = async (r: ExtensionLicense, days: number | 'lifetime') => {
    await extendLicense(r, days);
  };

  const act = async (hash: string, fn: () => Promise<void>) => {
    setBusyHash(hash);
    setError('');
    try {
      await fn();
      await refresh();
    } catch {
      setError('That change could not be saved — try again.');
    } finally {
      setBusyHash('');
    }
  };

  const statusStyle = (s: string) =>
    s === 'active'
      ? 'bg-emerald-400/10 text-emerald-300'
      : s === 'expired'
        ? 'bg-amber-400/10 text-amber-300'
        : 'bg-red-400/10 text-red-300';

  return (
    <div>
      <SalesQueue slug={slug} plans={plans} />
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-100">
        <KeyRound className="h-4 w-4 text-emerald-300" /> Licenses — issue, revoke, extend
      </p>
      <p className="mt-1.5 text-sm leading-relaxed text-slate-400">
        Issue a key by hand after a sale, then send it to the buyer. A key is shown{' '}
        <strong className="text-slate-200">exactly once</strong> — only its fingerprint
        (a SHA-256 hash) is stored, and that hash is what the verify endpoint looks up.
        Revoking takes effect at the buyer&apos;s next validation. Every action is
        written to the ext_events audit log.
      </p>

      {issuedKey && (
        <div className="mt-4 rounded-lg border border-emerald-400/40 bg-emerald-400/[0.07] p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
            New key — copy it now, it will not be shown again
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <code className="rounded bg-slate-900 px-3 py-2 font-mono text-sm text-emerald-200">
              {issuedKey}
            </code>
            <button
              type="button"
              className="btn-ghost !px-3 !py-1.5 text-xs"
              onClick={() => {
                void navigator.clipboard?.writeText(issuedKey);
                setCopied(true);
              }}
            >
              {copied ? 'Copied' : 'Copy key'}
            </button>
            <button
              type="button"
              className="btn-ghost !px-3 !py-1.5 text-xs"
              onClick={() => setIssuedKey('')}
            >
              Done — hide it
            </button>
          </div>
        </div>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label-dark">Buyer email</label>
          <input
            className="input-dark"
            type="email"
            placeholder="buyer@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div>
          <label className="label-dark">Plan</label>
          {plans.length > 0 ? (
            <select className="input-dark" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          ) : (
            <p className="input-dark flex items-center text-slate-500">
              No plans yet — create one in the Plans tab.
            </p>
          )}
        </div>
        <div>
          <label className="label-dark">Expiry</label>
          <select
            className="input-dark"
            value={expiryMode}
            onChange={(e) => setExpiryMode(e.target.value as 'lifetime' | 'date')}
          >
            <option value="lifetime">Lifetime (no expiry)</option>
            <option value="date">Ends on a date…</option>
          </select>
        </div>
        <div>
          <label className="label-dark">Expiry date</label>
          <input
            className="input-dark"
            type="date"
            disabled={expiryMode === 'lifetime'}
            value={expiryDate}
            onChange={(e) => setExpiryDate(e.target.value)}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label-dark">Notes (optional — order reference, where they bought, …)</label>
          <input
            className="input-dark"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </div>
      <button
        type="button"
        className="btn-primary mt-4"
        disabled={issuing || !slug || plans.length === 0}
        onClick={() => void onIssue()}
      >
        {issuing ? 'Issuing…' : 'Issue key'}
      </button>

      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}

      <div className="mt-7">
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            className="input-dark !pl-9"
            placeholder="Search by email, key prefix or plan…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {loading ? (
          <p className="mt-4 text-sm text-slate-400">Loading keys…</p>
        ) : visible.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">
            {rows.length === 0
              ? 'No keys issued yet for this extension.'
              : 'No keys match that search.'}
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-700 text-slate-300">
                  <th className="py-2 pr-3 font-semibold">Key</th>
                  <th className="py-2 pr-3 font-semibold">Buyer</th>
                  <th className="py-2 pr-3 font-semibold">Plan</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold">Issued</th>
                  <th className="py-2 pr-3 font-semibold">Expires</th>
                  <th className="py-2 pr-3 font-semibold">Last verified</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const status = displayStatus(r);
                  const busy = busyHash === licenseDocId(r);
                  const ref = licenseDocId(r);
                  const devices = devicesByLicense[ref] ?? [];
                  const activeCount = activeDeviceCount(devices);
                  const planLimit = plans.find((p) => p.id === r.planId)?.deviceLimit;
                  const expanded = expandedId === ref;
                  return (
                    <Fragment key={ref}>
                    <tr className="border-b border-slate-800/60 align-top">
                      <td className="py-2 pr-3 font-mono text-xs text-slate-300">
                        {r.keyPrefix ? (
                          <>SOPA-{r.keyPrefix}…</>
                        ) : (
                          <span className="font-sans text-slate-400">
                            No key yet — the buyer generates it in their dashboard
                          </span>
                        )}
                        <span className="mt-0.5 block font-sans text-[11px] text-slate-500">
                          {r.verifyCount} verifications
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-slate-200">
                        {r.buyerEmail}
                        {r.notes && (
                          <span className="mt-0.5 block max-w-[220px] text-[11px] leading-snug text-slate-500">
                            {r.notes}
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        {plans.length > 1 ? (
                          <select
                            className="input-dark !w-auto text-xs"
                            value={plans.some((p) => p.id === r.planId) ? r.planId : ''}
                            disabled={busy}
                            onChange={(e) => {
                              const next = plans.find((p) => p.id === e.target.value);
                              if (!next) return;
                              void act(licenseDocId(r), () => moveLicensePlan(r, next.id, next.name));
                            }}
                          >
                            {!plans.some((p) => p.id === r.planId) && (
                              <option value="">{planNameFor(r.planId, r.planName)} (removed)</option>
                            )}
                            {plans.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-slate-200">{r.planName}</span>
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusStyle(status)}`}
                        >
                          {status}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-slate-500">{r.source}</span>
                      </td>
                      <td className="py-2 pr-3 text-slate-300">{r.issuedAt.slice(0, 10)}</td>
                      <td className="py-2 pr-3 text-slate-300">{r.expiresAt ?? 'Lifetime'}</td>
                      <td className="py-2 pr-3 text-slate-300">
                        {r.lastVerifiedAt ? r.lastVerifiedAt.slice(0, 10) : 'Never'}
                      </td>
                      <td className="py-2">
                        <div className="flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            className="btn-ghost !px-2 !py-1 text-xs"
                            aria-expanded={expanded}
                            onClick={() => {
                              setExpandedId(expanded ? null : ref);
                              setResetArmed(null);
                            }}
                          >
                            <MonitorSmartphone className="h-3.5 w-3.5" />
                            Devices {activeCount}/{planLimit ?? 3}
                            {devices.length > activeCount && ` (${devices.length} total)`}
                          </button>
                          <button
                            type="button"
                            className="btn-ghost !px-2 !py-1 text-xs"
                            disabled={busy}
                            onClick={() => void act(licenseDocId(r), () => ext(r, 30))}
                          >
                            +30 days
                          </button>
                          <button
                            type="button"
                            className="btn-ghost !px-2 !py-1 text-xs"
                            disabled={busy}
                            onClick={() => void act(licenseDocId(r), () => ext(r, 365))}
                          >
                            +1 year
                          </button>
                          <button
                            type="button"
                            className="btn-ghost !px-2 !py-1 text-xs"
                            disabled={busy}
                            onClick={() => void act(licenseDocId(r), () => ext(r, 'lifetime'))}
                          >
                            Lifetime
                          </button>
                          {r.status !== 'revoked' && revokeArmed === licenseDocId(r) ? (
                            <>
                              <span className="text-xs text-amber-200">Revoke this license?</span>
                              <button
                                type="button"
                                className="btn-ghost !px-2 !py-1 text-xs !text-rose-300"
                                disabled={busy}
                                onClick={() => {
                                  setRevokeArmed(null);
                                  void act(licenseDocId(r), () => setLicenseStatus(r, 'revoked'));
                                }}
                              >
                                Yes — revoke
                              </button>
                              <button
                                type="button"
                                className="btn-ghost !px-2 !py-1 text-xs"
                                disabled={busy}
                                onClick={() => setRevokeArmed(null)}
                              >
                                Keep
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn-ghost !px-2 !py-1 text-xs"
                              disabled={busy}
                              onClick={() =>
                                r.status === 'revoked'
                                  ? void act(licenseDocId(r), () => setLicenseStatus(r, 'active'))
                                  : setRevokeArmed(licenseDocId(r))
                              }
                            >
                              {r.status === 'revoked' ? 'Restore' : 'Revoke'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="border-b border-slate-800/60 bg-slate-950/40">
                        <td colSpan={8} className="px-3 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                              Devices on this license — {activeCount} active
                              {planLimit !== undefined
                                ? ` of ${planLimit} allowed by the plan`
                                : ' (plan removed — default limit 3)'}
                            </p>
                            {activeCount > 0 &&
                              (resetArmed === ref ? (
                                <span className="inline-flex flex-wrap items-center gap-2">
                                  <span className="text-xs text-amber-200">
                                    Deactivate all {activeCount} active device(s)? The buyer
                                    re-activates each profile afterwards.
                                  </span>
                                  <button
                                    type="button"
                                    className="btn-ghost !px-2 !py-1 text-xs"
                                    disabled={deviceBusy === `reset:${ref}`}
                                    onClick={() => void onResetDevices(r)}
                                  >
                                    {deviceBusy === `reset:${ref}` ? 'Resetting…' : 'Yes — reset all'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn-ghost !px-2 !py-1 text-xs"
                                    onClick={() => setResetArmed(null)}
                                  >
                                    Keep devices
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  className="btn-ghost !px-2 !py-1 text-xs"
                                  onClick={() => setResetArmed(ref)}
                                >
                                  Reset all devices
                                </button>
                              ))}
                          </div>
                          {devices.length === 0 ? (
                            <p className="mt-2 text-sm text-slate-500">
                              No devices bound yet — devices appear when the buyer activates
                              the extension (activation ships with the enforcement build).
                            </p>
                          ) : (
                            <table className="mt-2 w-full border-collapse text-left text-sm">
                              <thead>
                                <tr className="border-b border-slate-800 text-slate-400">
                                  <th className="py-1.5 pr-3 font-semibold">Platform</th>
                                  <th className="py-1.5 pr-3 font-semibold">Country</th>
                                  <th className="py-1.5 pr-3 font-semibold">First seen</th>
                                  <th className="py-1.5 pr-3 font-semibold">Last seen</th>
                                  <th className="py-1.5 pr-3 font-semibold">Status</th>
                                  <th className="py-1.5" />
                                </tr>
                              </thead>
                              <tbody>
                                {devices.map((d) => {
                                  const dId = d.id ?? d.installIdHash;
                                  return (
                                    <tr key={dId} className="border-b border-slate-800/50 align-middle">
                                      <td className="py-1.5 pr-3 text-slate-200">{d.platform || '—'}</td>
                                      <td className="py-1.5 pr-3 text-slate-300">{d.country || '—'}</td>
                                      <td className="py-1.5 pr-3 text-slate-300">
                                        {d.firstSeen ? d.firstSeen.slice(0, 10) : '—'}
                                      </td>
                                      <td className="py-1.5 pr-3 text-slate-300">
                                        {d.lastSeen ? d.lastSeen.slice(0, 10) : '—'}
                                      </td>
                                      <td className="py-1.5 pr-3">
                                        <span
                                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                                            d.status === 'active'
                                              ? 'bg-emerald-400/10 text-emerald-300'
                                              : 'bg-slate-400/10 text-slate-400'
                                          }`}
                                        >
                                          {d.status}
                                        </span>
                                      </td>
                                      <td className="py-1.5">
                                        {d.status === 'active' && (
                                          <div className="flex justify-end gap-2">
                                            {deactivateArmed === dId ? (
                                              <>
                                                <span className="text-xs text-amber-200">Deactivate?</span>
                                                <button
                                                  type="button"
                                                  className="btn-ghost !px-2 !py-1 text-xs !text-rose-300"
                                                  disabled={deviceBusy === dId}
                                                  onClick={() => {
                                                    setDeactivateArmed(null);
                                                    void onDeactivateDevice(r, d);
                                                  }}
                                                >
                                                  {deviceBusy === dId ? 'Deactivating…' : 'Yes'}
                                                </button>
                                                <button
                                                  type="button"
                                                  className="btn-ghost !px-2 !py-1 text-xs"
                                                  disabled={deviceBusy === dId}
                                                  onClick={() => setDeactivateArmed(null)}
                                                >
                                                  Keep
                                                </button>
                                              </>
                                            ) : (
                                              <button
                                                type="button"
                                                className="btn-ghost !px-2 !py-1 text-xs"
                                                disabled={deviceBusy === dId}
                                                onClick={() => setDeactivateArmed(dId)}
                                              >
                                                Deactivate
                                              </button>
                                            )}
                                          </div>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
