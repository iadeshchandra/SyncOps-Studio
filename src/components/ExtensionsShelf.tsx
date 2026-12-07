import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Puzzle,
  RefreshCw,
} from 'lucide-react';
import { usePublicExtensions } from '../lib/extensions';
import {
  bindLicenseKey,
  myLicenses,
  myPurchases,
  type ExtPurchase,
} from '../lib/extCommerce';
import {
  displayStatus,
  generateLicenseKey,
  hashLicenseKey,
  licenseDocId,
  type ExtensionLicense,
} from '../lib/licenses';
import {
  buyerDeactivateDevice,
  loadMyDevices,
  type ExtDevice,
} from '../lib/devices';
import { cx } from '../lib/format';

/**
 * The Extensions shelf of the client portal — the buyer's side of the
 * extension commerce layer (lib/extCommerce). One account serves
 * services and extensions alike: a client who ordered services here
 * sees their extension purchases and licenses on the same shelf, with
 * no linking step.
 *
 * The key ceremony lives here: a SALE license is born with no key.
 * The buyer generates their key ON THIS DEVICE — the browser makes a
 * SOPA-… key, sends ONLY its SHA-256 hash + prefix to bind to the
 * license, and shows the raw key exactly once. Nobody else — not the
 * studio, not any server — ever sees a sale key. Reissue generates a
 * fresh key and replaces the hash; the old key dies at its next
 * verification.
 */

const PURCHASE_TONE: Record<ExtPurchase['status'], string> = {
  'awaiting-payment': 'text-amber-300 border-amber-700/60 bg-amber-950/50',
  'claim-submitted': 'text-cyan-300 border-cyan-700/60 bg-cyan-950/50',
  approved: 'text-emerald-300 border-emerald-700/60 bg-emerald-950/50',
  rejected: 'text-rose-300 border-rose-800/60 bg-rose-950/50',
};

const PURCHASE_LABEL: Record<ExtPurchase['status'], string> = {
  'awaiting-payment': 'awaiting payment',
  'claim-submitted': 'claim submitted',
  approved: 'approved',
  rejected: 'rejected',
};

const PURCHASE_EXPLAIN: Record<ExtPurchase['status'], string> = {
  'awaiting-payment':
    'Started, but no payment claim yet. Open the extension page to see the payment steps and submit your transaction ID.',
  'claim-submitted':
    'Your transaction ID is with the studio and being verified by hand. Approval issues your license — it appears below automatically.',
  approved: 'Approved — your license is on this shelf below.',
  rejected: 'The payment claim could not be verified.',
};

function KeyCeremony({
  license,
  onBound,
}: {
  license: ExtensionLicense;
  onBound: (next: ExtensionLicense) => void;
}) {
  const [stage, setStage] = useState<'idle' | 'confirm' | 'done'>('idle');
  const [rawKey, setRawKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const generate = async () => {
    setError('');
    setBusy(true);
    try {
      // The key is born here, on the buyer's device. Only its hash
      // and prefix ever leave the browser.
      const key = generateLicenseKey();
      const keyHash = await hashLicenseKey(key);
      const keyPrefix = key.split('-')[1] ?? '';
      await bindLicenseKey(license, keyHash, keyPrefix);
      setRawKey(key);
      setCopied(false);
      setStage('done');
      onBound({ ...license, keyHash, keyPrefix });
    } catch {
      setError('The key could not be saved. Nothing changed — try again.');
    } finally {
      setBusy(false);
    }
  };

  if (stage === 'done') {
    return (
      <div className="mt-3 rounded-md border border-emerald-400/40 bg-emerald-400/[0.07] p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
          Your key — copy it now, this is the only time it is shown
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <code className="rounded bg-slate-900 px-3 py-2 font-mono text-sm text-emerald-200">
            {rawKey}
          </code>
          <button
            type="button"
            className="btn-ghost !px-3 !py-1.5 text-xs"
            onClick={() => {
              void navigator.clipboard?.writeText(rawKey);
              setCopied(true);
            }}
          >
            <Copy className="h-3.5 w-3.5" /> {copied ? 'Copied' : 'Copy key'}
          </button>
          <button
            type="button"
            className="btn-ghost !px-3 !py-1.5 text-xs"
            onClick={() => {
              setRawKey('');
              setStage('idle');
            }}
          >
            Done — hide it
          </button>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-400">
          The studio never sees this key and cannot recover it. If you lose it, generate a
          new one here — the old one stops working at its next check.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-3">
      {license.keyHash ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-300">
            Key <span className="font-mono text-emerald-200">SOPA-{license.keyPrefix}…</span>{' '}
            is bound to this license.
          </p>
          {stage === 'confirm' ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              <span className="text-xs text-amber-200">
                Reissuing replaces it — the current key stops working at its next check.
              </span>
              <button
                type="button"
                className="btn-ghost !px-2.5 !py-1.5 text-xs"
                disabled={busy}
                onClick={() => void generate()}
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Generate replacement
              </button>
              <button
                type="button"
                className="btn-ghost !px-2.5 !py-1.5 text-xs"
                onClick={() => setStage('idle')}
              >
                Keep current key
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="btn-ghost !px-2.5 !py-1.5 text-xs"
              onClick={() => setStage('confirm')}
            >
              <KeyRound className="h-3.5 w-3.5" /> Reissue key
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-amber-200">No key yet — this license is waiting for yours.</p>
          <button
            type="button"
            className="btn-primary !px-3 !py-1.5 text-xs"
            disabled={busy}
            onClick={() => void generate()}
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <KeyRound className="h-3.5 w-3.5" />
            )}
            Generate my key
          </button>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-rose-300">{error}</p>}
    </div>
  );
}

/**
 * The devices bound to one of the buyer's licenses (fraud control's
 * self-service half): platform, last seen, status, and a Deactivate
 * button per active device. Deactivating is how a buyer frees a slot
 * — an old laptop, a work profile they no longer use — without a
 * support ticket.
 */
function LicenseDevices({
  devices,
  busyId,
  onDeactivate,
}: {
  devices: ExtDevice[];
  busyId: string;
  onDeactivate: (device: ExtDevice) => void;
}) {
  return (
    <div className="mt-4 border-t border-slate-800/70 pt-3">
      <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
        Devices on this license
      </h5>
      {devices.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">
          No devices yet — devices appear when activation opens.
        </p>
      ) : (
        <>
          <ul className="mt-2 space-y-2">
            {devices.map((d) => {
              const docId = d.id ?? d.installIdHash;
              return (
                <li
                  key={docId}
                  className="flex flex-wrap items-center gap-2 rounded-md border border-slate-800/60 bg-slate-900/40 px-3 py-2"
                >
                  <span className="text-sm text-slate-200">{d.platform || 'Unknown platform'}</span>
                  {d.country && (
                    <span className="font-mono text-xs text-slate-500">{d.country}</span>
                  )}
                  <span className="text-xs text-slate-500">
                    last seen {d.lastSeen ? d.lastSeen.slice(0, 10) : '—'}
                  </span>
                  <span
                    className={cx(
                      'inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.14em]',
                      d.status === 'active'
                        ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                        : 'border-slate-700/60 bg-slate-900/60 text-slate-400',
                    )}
                  >
                    {d.status}
                  </span>
                  {d.status === 'active' && (
                    <button
                      type="button"
                      className="btn-ghost ml-auto !px-2.5 !py-1 text-xs"
                      disabled={busyId === docId}
                      onClick={() => onDeactivate(d)}
                    >
                      {busyId === docId ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : null}
                      Deactivate
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            Deactivating frees a device slot on this license. A deactivated browser profile
            will need a free slot to activate again.
          </p>
        </>
      )}
    </div>
  );
}

export default function ExtensionsShelf({ uid }: { uid: string }) {
  const { extensions } = usePublicExtensions();
  const [purchases, setPurchases] = useState<ExtPurchase[]>([]);
  const [licenses, setLicenses] = useState<ExtensionLicense[]>([]);
  const [devicesByLicense, setDevicesByLicense] = useState<Record<string, ExtDevice[]>>({});
  const [deviceBusy, setDeviceBusy] = useState('');
  const [deviceError, setDeviceError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    if (!uid) {
      setLoaded(true);
      return;
    }
    setLoadError(false);
    try {
      const [p, l] = await Promise.all([myPurchases(uid), myLicenses(uid)]);
      setPurchases(p);
      setLicenses(l);
      // Devices are best-effort decoration on the shelf: a failed
      // device read never hides the licenses themselves.
      try {
        const devices = await loadMyDevices(l.map((x) => licenseDocId(x)));
        const grouped: Record<string, ExtDevice[]> = {};
        for (const d of devices) {
          (grouped[d.licenseRef] ??= []).push(d);
        }
        setDevicesByLicense(grouped);
      } catch {
        /* devices stay an empty list — the empty state explains why */
      }
    } catch {
      /* a failed read is NOT an empty shelf: a paying customer must never
         be told they own nothing because a read failed. The error state
         below renders instead of the browse line. */
      setLoadError(true);
    } finally {
      setLoaded(true);
    }
  }, [uid]);

  const onDeactivateDevice = async (device: ExtDevice) => {
    const docId = device.id ?? device.installIdHash;
    setDeviceBusy(docId);
    setDeviceError('');
    try {
      await buyerDeactivateDevice(docId);
      setDevicesByLicense((prev) => {
        const next: Record<string, ExtDevice[]> = {};
        for (const [ref, rows] of Object.entries(prev)) {
          next[ref] = rows.map((d) =>
            (d.id ?? d.installIdHash) === docId ? { ...d, status: 'deactivated' as const } : d,
          );
        }
        return next;
      });
    } catch {
      setDeviceError('That device could not be deactivated. Nothing changed — try again.');
    } finally {
      setDeviceBusy('');
    }
  };

  useEffect(() => {
    void load();
  }, [load]);

  const nameFor = (slug: string) =>
    extensions.find((e) => e.identity.slug === slug)?.identity.name ?? slug;

  if (!loaded) return null;

  if (loadError && purchases.length === 0 && licenses.length === 0) {
    return (
      <div className="glass mt-6 rounded-lg p-6 text-center" role="alert">
        <AlertTriangle className="mx-auto h-6 w-6 text-amber-400" />
        <p className="mt-3 text-sm font-semibold text-slate-100">
          Your extensions couldn&apos;t be loaded
        </p>
        <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-400">
          The read failed — that is not the same as owning nothing. Your purchases and
          licenses are safe on the studio&apos;s side; this shelf just couldn&apos;t
          reach them.
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="btn-ghost mt-4 px-4 py-2.5 text-sm"
        >
          <RefreshCw className="h-4 w-4" /> Retry
        </button>
      </div>
    );
  }

  if (purchases.length === 0 && licenses.length === 0) {
    return (
      <p className="mt-6 text-center text-sm text-slate-500">
        <Puzzle className="mr-1.5 inline h-4 w-4 text-slate-500" />
        Using our browser extensions?{' '}
        <Link
          to="/extensions"
          className="font-semibold text-emerald-300 underline-offset-4 hover:underline"
        >
          Browse the extensions
        </Link>{' '}
        — plans you buy appear right here, under the same account.
      </p>
    );
  }

  return (
    <section className="glass mt-6 rounded-lg p-6" aria-label="Your extensions">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="eyebrow mb-1">extensions</p>
          <h3 className="h-display flex items-center gap-2 text-lg">
            <Puzzle className="h-5 w-5 text-emerald-300" /> Your extensions
          </h3>
        </div>
        <Link
          to="/extensions"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-300 underline-offset-4 hover:underline"
        >
          Browse extensions <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {purchases.length > 0 && (
        <div className="mt-5">
          <h4 className="text-sm font-semibold text-slate-200">My extension purchases</h4>
          <div className="mt-3 space-y-3">
            {purchases.map((p) => (
              <div
                key={p.id}
                className="rounded-lg border border-slate-800/80 bg-slate-950/60 px-4 py-3.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-slate-100">
                    {p.planName}
                    <span className="ml-2 font-normal text-slate-400">{nameFor(p.extensionSlug)}</span>
                  </p>
                  <span
                    className={cx(
                      'inline-flex items-center rounded-md border px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.16em]',
                      PURCHASE_TONE[p.status],
                    )}
                  >
                    {PURCHASE_LABEL[p.status]}
                  </span>
                  <p className="telemetry ml-auto">
                    {p.currency} {p.price} ·{' '}
                    {new Date(p.createdAt).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </p>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">
                  {PURCHASE_EXPLAIN[p.status]}
                  {p.status === 'rejected' && p.decisionNote && (
                    <> Studio note: {p.decisionNote}</>
                  )}
                  {p.status === 'awaiting-payment' && (
                    <>
                      {' '}
                      <Link
                        to={`/extensions/${p.extensionSlug}`}
                        className="font-semibold text-emerald-300 underline-offset-4 hover:underline"
                      >
                        Go to the payment steps
                      </Link>
                    </>
                  )}
                  {p.txnId && (
                    <span className="mt-1 block font-mono text-xs text-slate-500">
                      Transaction ID: {p.txnId}
                    </span>
                  )}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {licenses.length > 0 && (
        <div className="mt-6">
          <h4 className="text-sm font-semibold text-slate-200">My licenses</h4>
          <div className="mt-3 space-y-3">
            {licenses.map((l) => {
              const status = displayStatus(l);
              return (
                <div
                  key={licenseDocId(l)}
                  className="rounded-lg border border-slate-800/80 bg-slate-950/60 px-4 py-3.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-slate-100">
                      {l.planName}
                      <span className="ml-2 font-normal text-slate-400">
                        {nameFor(l.extensionSlug)}
                      </span>
                    </p>
                    <span
                      className={cx(
                        'inline-flex items-center rounded-md border px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.16em]',
                        status === 'active'
                          ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                          : status === 'expired'
                            ? 'border-amber-700/60 bg-amber-950/50 text-amber-300'
                            : 'border-rose-800/60 bg-rose-950/50 text-rose-300',
                      )}
                    >
                      {status}
                    </span>
                    <p className="telemetry ml-auto">
                      {l.expiresAt ? `expires ${l.expiresAt}` : 'lifetime'}
                    </p>
                  </div>
                  {status === 'active' ? (
                    <KeyCeremony
                      license={l}
                      onBound={(next) =>
                        setLicenses((prev) =>
                          prev.map((x) => (licenseDocId(x) === licenseDocId(next) ? next : x)),
                        )
                      }
                    />
                  ) : (
                    <p className="mt-2 text-sm text-slate-400">
                      {status === 'revoked'
                        ? 'This license has been revoked by the studio — contact us if you believe this is a mistake.'
                        : 'This license has expired. Buying the plan again renews it.'}
                    </p>
                  )}
                  <LicenseDevices
                    devices={devicesByLicense[licenseDocId(l)] ?? []}
                    busyId={deviceBusy}
                    onDeactivate={(d) => void onDeactivateDevice(d)}
                  />
                </div>
              );
            })}
            {deviceError && <p className="mt-2 text-sm text-rose-300">{deviceError}</p>}
          </div>
          <p className="mt-4 flex items-start gap-2 text-sm leading-relaxed text-slate-400">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
            How activation works: when the extension&apos;s License screen arrives — it
            ships with the enforcement build — you paste your key there and the plan
            unlocks. Until then your key is stored safely against that day and stays
            valid, and enforcement is off, so every feature is free for everyone in the
            meantime.
          </p>
        </div>
      )}
    </section>
  );
}
