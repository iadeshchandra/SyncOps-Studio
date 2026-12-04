import { useCallback, useEffect, useState } from 'react';
import { BadgeDollarSign, Loader2 } from 'lucide-react';
import {
  approvePurchase,
  loadPurchases,
  rejectPurchase,
  type ExtPurchase,
} from '../../lib/extCommerce';
import type { ExtPlan } from '../../data/extMonetization';
import { cx } from '../../lib/format';

/**
 * The Sales queue at the top of the Licenses tab (extension commerce,
 * lib/extCommerce): purchases from the built-in checkout for THIS
 * extension, in the order the owner works them — payment claims
 * awaiting a decision first, then purchases still awaiting payment
 * (read-only), then recent decisions.
 *
 * Approving verifies nothing by itself: the owner matches the
 * transaction ID against their own payment app first (the brief's
 * money law — money is only ever flagged, never moved, by software).
 * Approval issues the license (source 'sale'); the buyer generates
 * their own key in their dashboard, so no key ever appears here.
 * Rejecting takes a short note the buyer will see — an inline input,
 * never a browser prompt.
 */

const STATUS_TONE: Record<ExtPurchase['status'], string> = {
  'awaiting-payment': 'bg-amber-400/10 text-amber-300',
  'claim-submitted': 'bg-cyan-400/10 text-cyan-300',
  approved: 'bg-emerald-400/10 text-emerald-300',
  rejected: 'bg-red-400/10 text-red-300',
};

export default function SalesQueue({ slug, plans }: { slug: string; plans: ExtPlan[] }) {
  const [rows, setRows] = useState<ExtPurchase[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});

  const refresh = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setError('');
    try {
      setRows(await loadPurchases(slug));
    } catch {
      setError('The sales queue could not be loaded. Check the connection and reopen this tab.');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const act = async (p: ExtPurchase, fn: () => Promise<void>) => {
    setBusyId(p.id);
    setError('');
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That decision could not be saved — try again.');
    } finally {
      setBusyId('');
    }
  };

  const claimed = rows.filter((p) => p.status === 'claim-submitted');
  const awaiting = rows.filter((p) => p.status === 'awaiting-payment');
  const decided = rows
    .filter((p) => p.status === 'approved' || p.status === 'rejected')
    .slice(0, 8);

  const row = (p: ExtPurchase, decidable: boolean) => {
    const plan = plans.find((pl) => pl.id === p.planId);
    const busy = busyId === p.id;
    return (
      <tr key={p.id} className="border-b border-slate-800/60 align-top">
        <td className="py-2.5 pr-3 text-slate-200">
          {p.buyerEmail}
          <span className="mt-0.5 block text-[11px] text-slate-500">
            started {p.createdAt.slice(0, 10)}
            {p.decidedAt && <> · decided {p.decidedAt.slice(0, 10)}</>}
          </span>
        </td>
        <td className="py-2.5 pr-3 text-slate-200">{p.planName}</td>
        <td className="py-2.5 pr-3 text-slate-200">
          {p.currency} {p.price}
        </td>
        <td className="py-2.5 pr-3 font-mono text-xs text-slate-300">{p.txnId || '—'}</td>
        <td className="py-2.5 pr-3">
          <span className={cx('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_TONE[p.status])}>
            {p.status}
          </span>
          {p.status === 'rejected' && p.decisionNote && (
            <span className="mt-0.5 block max-w-[220px] text-[11px] leading-snug text-slate-500">
              Note: {p.decisionNote}
            </span>
          )}
        </td>
        <td className="py-2.5">
          {decidable && (
            <div className="flex min-w-[240px] flex-col items-end gap-2">
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  className="btn-primary !px-3 !py-1.5 text-xs"
                  disabled={busy || !plan}
                  title={plan ? undefined : 'The plan no longer exists — restore it in the Plans tab first'}
                  onClick={() => void act(p, () => approvePurchase(p, plan!.period).then(() => undefined))}
                >
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Approve &amp; issue license
                </button>
                <button
                  type="button"
                  className="btn-ghost !px-3 !py-1.5 text-xs"
                  disabled={busy}
                  onClick={() => void act(p, () => rejectPurchase(p, notes[p.id] ?? ''))}
                >
                  Reject
                </button>
              </div>
              <input
                className="input-dark !w-60 text-xs"
                placeholder="Rejection note for the buyer (optional)"
                value={notes[p.id] ?? ''}
                onChange={(e) => setNotes((m) => ({ ...m, [p.id]: e.target.value }))}
              />
              {!plan && (
                <p className="text-[11px] text-amber-300">
                  Plan no longer exists — restore it in the Plans tab before approving.
                </p>
              )}
            </div>
          )}
        </td>
      </tr>
    );
  };

  const table = (list: ExtPurchase[], decidable: boolean) => (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-slate-700 text-slate-300">
            <th className="py-2 pr-3 font-semibold">Buyer</th>
            <th className="py-2 pr-3 font-semibold">Plan</th>
            <th className="py-2 pr-3 font-semibold">Amount</th>
            <th className="py-2 pr-3 font-semibold">Transaction ID</th>
            <th className="py-2 pr-3 font-semibold">Status</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>{list.map((p) => row(p, decidable))}</tbody>
      </table>
    </div>
  );

  return (
    <div className="mb-8 border-b border-slate-800 pb-7">
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-100">
        <BadgeDollarSign className="h-4 w-4 text-emerald-300" /> Sales — built-in checkout queue
      </p>
      <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-slate-400">
        Buyers who paid through the extension page land here. Match the transaction ID
        against your own payment app first — approving issues the buyer&apos;s license
        (they generate their own key in their dashboard; no key ever appears here).
      </p>
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      {loading ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading the queue…
        </p>
      ) : rows.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">
          No purchases yet for this extension. (Plans with an external checkout link never
          appear here — those sales stay with the external provider.)
        </p>
      ) : (
        <>
          <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Awaiting your decision ({claimed.length})
          </p>
          {claimed.length > 0 ? (
            table(claimed, true)
          ) : (
            <p className="mt-2 text-sm text-slate-500">No payment claims waiting.</p>
          )}
          {awaiting.length > 0 && (
            <>
              <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Awaiting payment ({awaiting.length}) — read-only; the buyer has not claimed yet
              </p>
              {table(awaiting, false)}
            </>
          )}
          {decided.length > 0 && (
            <>
              <p className="mt-5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Recently decided
              </p>
              {table(decided, false)}
            </>
          )}
        </>
      )}
    </div>
  );
}
