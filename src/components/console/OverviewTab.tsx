import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Inbox, Rocket, Banknote, Loader2, TriangleAlert, BellRing, ArrowRight } from 'lucide-react';
import { listOrders, listAttention, orderRef, stagesForOrder, type Order, type AttentionItem } from '../../lib/portal';
import { agreedUsdIn } from '../../lib/pricing';
import { useServiceLines } from '../../lib/siteConfig';
import { firestoreSdk, getDb } from '../../lib/firebase';
import { fmtUSD } from '../../lib/format';

const DAY_MS = 86_400_000;

function ageDays(ts: number): string {
  const d = Math.floor((Date.now() - ts) / DAY_MS);
  return d <= 0 ? '<1d' : `${d}d`;
}

function Kpi({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof ClipboardList;
  label: string;
  value: string;
  tone: string;
}) {
  return (
    <div className="glass card-hover rounded-lg p-5">
      <div className="flex items-center gap-3">
        <span className={`rounded-md border p-2 ${tone}`}>
          <Icon className="h-4 w-4" />
        </span>
        <p className="eyebrow">{label}</p>
      </div>
      <p className="h-display mt-3 font-mono text-3xl">{value}</p>
    </div>
  );
}

interface ClientErrorRow {
  id: string;
  message: string;
  path: string;
  createdAt: number;
}

/** Batch 3 (2026-11-29 deep audit): page crashes logged by the app's
 *  ErrorBoundary into `clientErrors` — before this, a visitor-facing
 *  crash was invisible to the studio. Owner-only by rules. */
function ClientErrorsCard() {
  const [rows, setRows] = useState<ClientErrorRow[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const liveDb = await getDb();
        if (!liveDb) {
          if (!cancelled) setRows([]);
          return;
        }
        const { collection, getDocs, limit, orderBy, query } = await firestoreSdk();
        const snap = await getDocs(
          query(collection(liveDb, 'clientErrors'), orderBy('createdAt', 'desc'), limit(25)),
        );
        if (cancelled) return;
        setRows(
          snap.docs.map((d) => {
            const data = d.data() as {
              message?: string;
              path?: string;
              createdAt?: { toMillis?: () => number };
            };
            return {
              id: d.id,
              message: String(data.message ?? '(no message)'),
              path: String(data.path ?? ''),
              createdAt: data.createdAt?.toMillis?.() ?? 0,
            };
          }),
        );
      } catch {
        if (!cancelled) setRows([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="glass rounded-lg p-5">
      <div className="flex items-center gap-3">
        <span className="rounded-md border border-rose-700/60 bg-rose-950/40 p-2 text-rose-300">
          <TriangleAlert className="h-4 w-4" />
        </span>
        <div>
          <h3 className="h-display text-base">Page errors</h3>
          <p className="telemetry">
            {rows === null
              ? 'checking the error log…'
              : rows.length === 0
                ? 'no page errors recorded — the site is running clean.'
                : `${rows.length} recent page error${rows.length > 1 ? 's' : ''} logged by visitors' browsers.`}
          </p>
        </div>
      </div>
      {rows !== null && rows.length > 0 && (
        <ul className="mt-4 space-y-2">
          {rows.slice(0, 5).map((r) => (
            <li key={r.id} className="rounded-md border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5">
              <p className="truncate text-sm text-slate-200">{r.message}</p>
              <p className="telemetry mt-0.5">
                {r.path}
                {r.createdAt > 0 ? ` · ${new Date(r.createdAt).toLocaleString()}` : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function OverviewTab() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [attention, setAttention] = useState<AttentionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const lines = useServiceLines();

  useEffect(() => {
    let cancelled = false;
    listAttention()
      .then((a) => {
        if (!cancelled) setAttention(a);
      })
      .catch(() => {
        /* the queue is an aid, not a blocker */
      });
    listOrders()
      .then((o) => {
        if (!cancelled) setOrders(o);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to load orders.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass rounded-lg border-rose-800/60 p-6 text-sm text-rose-300">
        Could not load orders: {error}
      </div>
    );
  }

  const intake = orders.filter((o) => o.status === 'intake');
  const active = orders.filter((o) => o.stageIndex >= 1 && o.stageIndex <= 3);
  // Pipeline = live orders only (not cancelled/completed/archived), priced
  // by the one resolver (the order's own price, else its package's).
  const pipelineValue = orders
    .filter((o) => !['cancelled', 'completed', 'archived'].includes(o.status))
    .reduce((sum, o) => sum + agreedUsdIn(lines, o), 0);
  const stale = intake.filter((o) => Date.now() - o.createdAt > 48 * 3_600_000);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="eyebrow">console_overview</p>
        <h2 className="h-display mt-1 text-2xl">Studio at a glance</h2>
      </div>

      <div className="glass rounded-lg p-5">
        <div className="flex items-center gap-3">
          <span className="rounded-md border border-amber-700/60 bg-amber-950/40 p-2 text-amber-300">
            <BellRing className="h-4 w-4" />
          </span>
          <div>
            <h3 className="h-display text-base">Needs your attention</h3>
            <p className="telemetry">
              {attention.length === 0
                ? 'all clear — nothing is waiting on you.'
                : `${attention.length} item${attention.length > 1 ? 's' : ''} waiting on you across all clients.`}
            </p>
          </div>
        </div>
        {attention.length > 0 && (
          <div className="mt-4 space-y-2">
            {attention.map((a, i) => (
              <Link
                key={`${a.kind}-${a.order.id}-${i}`}
                to={`/ekanto?tab=orders&order=${a.order.id}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-slate-800/80 bg-slate-950/60 px-3.5 py-2.5 transition-colors hover:border-slate-600"
              >
                <span className="font-semibold text-slate-100">{a.order.clientName}</span>
                <span className="telemetry text-cyan-300/80">{orderRef(a.order)}</span>
                <span className="text-sm text-slate-300">{a.text}</span>
                <ArrowRight className="ml-auto h-4 w-4 text-slate-500" />
              </Link>
            ))}
          </div>
        )}
      </div>

      <ClientErrorsCard />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          icon={ClipboardList}
          label="total_orders"
          value={String(orders.length)}
          tone="border-cyan-700/60 bg-cyan-950/40 text-cyan-300"
        />
        <Kpi
          icon={Inbox}
          label="in_pipeline"
          value={String(intake.length)}
          tone="border-amber-700/60 bg-amber-950/40 text-amber-300"
        />
        <Kpi
          icon={Rocket}
          label="active_projects"
          value={String(active.length)}
          tone="border-indigo-700/60 bg-indigo-950/40 text-indigo-300"
        />
        <Kpi
          icon={Banknote}
          label="pipeline_value"
          value={fmtUSD(pipelineValue)}
          tone="border-emerald-700/60 bg-emerald-950/40 text-emerald-300"
        />
      </div>

      {stale.length > 0 && (
        <div className="glass rounded-lg border-amber-800/60 p-5">
          <div className="flex items-center gap-2">
            <TriangleAlert className="h-4 w-4 text-amber-400" />
            <p className="eyebrow !text-amber-400/90">attention_queue</p>
          </div>
          <ul className="mt-3 flex flex-col gap-2">
            {stale.map((o) => (
              <li key={o.id} className="telemetry flex items-center justify-between gap-3">
                <span className="truncate">
                  <span className="text-slate-200">{o.clientName}</span> · {o.brandUrl} · waiting{' '}
                  {ageDays(o.createdAt)}
                </span>
                <span className="shrink-0 rounded border border-amber-700/60 bg-amber-950/40 px-2 py-0.5 text-[10px] uppercase tracking-widest text-amber-300">
                  intake &gt; 48h
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="glass rounded-lg p-5">
        <p className="eyebrow">recent_orders</p>
        {orders.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">
            No orders yet. New Hire Modal intakes will appear here.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-800/60">
            {orders.slice(0, 5).map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-100">{o.clientName}</p>
                  <p className="telemetry truncate">{o.id}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm text-slate-300">{o.packageName || o.packageId}</p>
                  <p className="telemetry">
                    {stagesForOrder(o)[o.stageIndex]?.title ?? `stage ${o.stageIndex}`} · {ageDays(o.createdAt)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
