import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Loader2, RefreshCw, Unplug } from 'lucide-react';
import { ARTICLE_CATEGORIES, type Article } from '../../data/articles';
import { countWords, formatArticleDate, loadAllArticles } from '../../lib/articles';
import { listLeads, type Lead } from '../../lib/leads';
import { analysePost, inboundLinkCounts, isStale } from '../../lib/seoAnalysis';
import {
  countOutboundInternalLinks,
  postsPerMonth,
  weeklyCadence,
} from '../../lib/blogStats';
import {
  clearGoogleToken,
  connectGoogle,
  disconnectGoogle,
  fetchGa4NoteStats,
  fetchGscNoteStats,
  fetchGscQueries,
  fetchGscQueriesPrev,
  getGoogleToken,
  googlePrevGscWindow,
  googleTotals,
  googleWindows,
  GoogleDataError,
  mergeGoogleStats,
  type Ga4NoteStats,
  type GscNoteStats,
  type GscQueryRow,
  type MergedGoogleStats,
} from '../../lib/googleData';
import {
  contentGaps,
  decaying,
  strikingDistance,
  weakCtr,
} from '../../lib/opportunities';
import ContentPlan from './ContentPlan';
import BlogRoles from './BlogRoles';
import { cx } from '../../lib/format';

/**
 * Blog analytics (Layer 1) — everything the studio's OWN records can
 * prove about the Field Notes: growth, SEO health, the internal-link
 * graph, cluster coverage against the research plan, and the leads
 * whose session started on a note. Views and search impressions live
 * in Google's dashboards until Layer 2 connects them (see the Google
 * doors panel at the bottom) — nothing here is estimated or invented.
 */

/* ------------------------------ pieces ------------------------------ */

function Panel({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cx('glass rounded-lg p-5', className)}>
      <h3 className="telemetry text-cyan-400">{title}</h3>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md border border-slate-800 bg-slate-950/60 p-4">
      <p className="eyebrow">{label}</p>
      <p className="h-display mt-2 font-mono text-2xl text-slate-100">{value}</p>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

function leadSourceLabel(l: Lead): string {
  if (l.source === 'auditor') return 'Homepage auditor';
  if (l.source === 'tracking-checker') return 'Tracking Checker';
  if (l.source === 'quote') return 'Quote request';
  return 'Web (early)';
}

function emailDomain(email: string): string {
  const at = (email ?? '').lastIndexOf('@');
  return at >= 0 ? email.slice(at + 1) : '—';
}

function leadDate(ts: number): string {
  const d = new Date(ts);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/* ------------------------- cluster plan map ------------------------- */

/** The research plan (blog-seo-research-2026-12-02.md §4.2): 30 notes in
 *  six clusters, one per service line, five notes each. Three clusters
 *  line up exactly with a blog category, so their published count is
 *  the category count. The other three have no dedicated category —
 *  ChatGPT Ads and Assurance posts land on other shelves, and Deep Test
 *  shares 'AI-Built Apps' with the App Builds cluster — so they are
 *  shown as uncounted rather than guessed or double-counted. */
const CLUSTER_PLAN: {
  name: string;
  servicePath: string;
  planned: number;
  category: string | null;
  uncountedNote?: string;
}[] = [
  { name: 'Server-Side Tracking & CAPI Setup', servicePath: '/services/capi', planned: 5, category: 'Tracking & CAPI' },
  { name: 'Analytics & Pixel Setup', servicePath: '/services/analytics', planned: 5, category: 'Analytics & Pixels' },
  { name: 'AI App Builds', servicePath: '/services/appdev', planned: 5, category: 'AI-Built Apps' },
  {
    name: 'ChatGPT Ads Measurement',
    servicePath: '/services/chatgpt-ads',
    planned: 5,
    category: null,
    uncountedNote: 'No dedicated category on the blog shelf yet.',
  },
  {
    name: 'Deep Test for AI-Built Apps',
    servicePath: '/services/deep-test',
    planned: 5,
    category: null,
    uncountedNote: "Shares the 'AI-Built Apps' category with AI App Builds — not double-counted.",
  },
  {
    name: 'Measurement Assurance',
    servicePath: '/services/assurance',
    planned: 5,
    category: null,
    uncountedNote: 'Symptom posts land in other categories; no dedicated category.',
  },
];

/* ------------------------------ sorting ----------------------------- */

type SortKey =
  | 'title'
  | 'words'
  | 'problems'
  | 'inbound'
  | 'outbound'
  | 'updated'
  | 'views'
  | 'sessions'
  | 'clicks'
  | 'impressions'
  | 'ctr'
  | 'position';

const GOOGLE_SORT_KEYS: SortKey[] = [
  'views',
  'sessions',
  'clicks',
  'impressions',
  'ctr',
  'position',
];

interface PostRow {
  article: Article;
  words: number;
  problems: number;
  inbound: number;
  outbound: number;
  updated: string;
  orphaned: boolean;
  stale: boolean;
  google: MergedGoogleStats | null;
}

/* ------------------------- Google data (Layer 2) ------------------------- */

type GooglePhase = 'off' | 'connecting' | 'loading' | 'ready' | 'expired';

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function isUnauthorized(e: unknown): boolean {
  return e instanceof GoogleDataError && e.status === 401;
}

function fmtNum(v: number | null): string {
  return v === null ? '—' : v.toLocaleString('en-US');
}

function fmtCtr(v: number | null): string {
  return v === null ? '—' : `${(v * 100).toFixed(1)}%`;
}

function fmtPosition(v: number | null): string {
  return v === null ? '—' : v.toFixed(1);
}

function fmtDay(d: Date): string {
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** One evidence row: a real query and the numbers Google reported for
 *  it — nothing here is rounded into a story, the row IS the source. */
function OppQueryLine({ q }: { q: GscQueryRow }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1">
      <span className="text-slate-200">“{q.query}”</span>
      <span className="font-mono text-[11px] text-slate-500">
        pos {q.position.toFixed(1)} · {q.impressions.toLocaleString('en-US')} impr. ·{' '}
        {q.clicks.toLocaleString('en-US')} clicks
      </span>
    </li>
  );
}

function OppGroupTitle({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
      {children}
    </p>
  );
}

/* ------------------------------ the view ---------------------------- */

export default function BlogAnalytics() {
  const [articles, setArticles] = useState<Article[] | null>(null);
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [error, setError] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'problems', dir: -1 });

  /* Google (Layer 2) state — fully isolated from the Layer 1 records:
   * a Google failure shows up inside the Google panel only and never
   * touches the sections below. */
  const [gPhase, setGPhase] = useState<GooglePhase>('off');
  const [ga4Stats, setGa4Stats] = useState<Map<string, Ga4NoteStats> | null>(null);
  const [gscStats, setGscStats] = useState<Map<string, GscNoteStats> | null>(null);
  const [ga4Error, setGa4Error] = useState('');
  const [gscError, setGscError] = useState('');
  const [connectError, setConnectError] = useState('');
  /* Query-level evidence rows for the Opportunities panel — current
   * window and the previous one (the decay baseline). Isolated like
   * the rest of the Google state: a failure here never touches the
   * Layer 1 sections or the page-level Google numbers. */
  const [gscQueryRows, setGscQueryRows] = useState<GscQueryRow[] | null>(null);
  const [gscPrevQueryRows, setGscPrevQueryRows] = useState<GscQueryRow[] | null>(null);
  const [queryError, setQueryError] = useState('');
  const [prevQueryError, setPrevQueryError] = useState('');

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadAllArticles(), listLeads()])
      .then(([arts, lds]) => {
        if (cancelled) return;
        setArticles(arts);
        setLeads(lds);
      })
      .catch(() => {
        if (!cancelled) setError('Failed to load the blog records — try reloading the console.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadGoogleData = useCallback(async (token: string) => {
    setGPhase('loading');
    setQueryError('');
    setPrevQueryError('');
    const [ga4Res, gscRes, qRes, qpRes] = await Promise.allSettled([
      fetchGa4NoteStats(token),
      fetchGscNoteStats(token),
      fetchGscQueries(token),
      fetchGscQueriesPrev(token),
    ]);
    let expired = false;
    if (ga4Res.status === 'fulfilled') {
      setGa4Stats(ga4Res.value);
      setGa4Error('');
    } else {
      setGa4Stats(null);
      setGa4Error(errorText(ga4Res.reason));
      if (isUnauthorized(ga4Res.reason)) expired = true;
    }
    if (gscRes.status === 'fulfilled') {
      setGscStats(gscRes.value);
      setGscError('');
    } else {
      setGscStats(null);
      setGscError(errorText(gscRes.reason));
      if (isUnauthorized(gscRes.reason)) expired = true;
    }
    if (qRes.status === 'fulfilled') {
      setGscQueryRows(qRes.value);
    } else {
      setGscQueryRows(null);
      setQueryError(errorText(qRes.reason));
      if (isUnauthorized(qRes.reason)) expired = true;
    }
    if (qpRes.status === 'fulfilled') {
      setGscPrevQueryRows(qpRes.value);
    } else {
      setGscPrevQueryRows(null);
      setPrevQueryError(errorText(qpRes.reason));
      if (isUnauthorized(qpRes.reason)) expired = true;
    }
    if (expired) {
      clearGoogleToken();
      setGPhase('expired');
    } else {
      setGPhase('ready');
    }
  }, []);

  /* A token mirrored in sessionStorage (still inside its ~1-hour life)
   * refetches on load — no fresh consent needed after a console reload. */
  useEffect(() => {
    const token = getGoogleToken();
    if (token) void loadGoogleData(token);
  }, [loadGoogleData]);

  const handleConnect = useCallback(async () => {
    setConnectError('');
    setGPhase('connecting');
    try {
      const token = await connectGoogle();
      await loadGoogleData(token);
    } catch (e) {
      setGPhase('off');
      setConnectError(errorText(e));
    }
  }, [loadGoogleData]);

  const handleRefresh = useCallback(() => {
    const token = getGoogleToken();
    if (token) {
      void loadGoogleData(token);
    } else {
      clearGoogleToken();
      setGPhase('expired');
    }
  }, [loadGoogleData]);

  const handleDisconnect = useCallback(async () => {
    await disconnectGoogle();
    setGa4Stats(null);
    setGscStats(null);
    setGa4Error('');
    setGscError('');
    setConnectError('');
    setGscQueryRows(null);
    setGscPrevQueryRows(null);
    setQueryError('');
    setPrevQueryError('');
    setGPhase('off');
  }, []);

  const published = useMemo(
    () => (articles ?? []).filter((a) => a.published),
    [articles],
  );
  const drafts = useMemo(() => (articles ?? []).filter((a) => !a.published), [articles]);

  const googleMerged = useMemo(() => {
    if (ga4Stats === null && gscStats === null) return null;
    return mergeGoogleStats(
      (articles ?? []).map((a) => a.id),
      ga4Stats,
      gscStats,
    );
  }, [articles, ga4Stats, gscStats]);

  const gTotals = useMemo(
    () => googleTotals(ga4Stats, gscStats),
    [ga4Stats, gscStats],
  );
  const gWindows = useMemo(() => googleWindows(), []);
  const gPrevWindows = useMemo(() => googlePrevGscWindow(), []);

  /* Opportunities — pure derivations over the fetched query rows.
   * Null rows (not fetched / failed) stay null groups; empty rows
   * derive empty groups, and the panel says so plainly. */
  const oppStriking = useMemo(
    () => (gscQueryRows ? strikingDistance(gscQueryRows) : null),
    [gscQueryRows],
  );
  const oppWeak = useMemo(
    () => (gscQueryRows ? weakCtr(gscQueryRows) : null),
    [gscQueryRows],
  );
  const oppGaps = useMemo(
    () => (gscQueryRows ? contentGaps(gscQueryRows, articles ?? []) : null),
    [gscQueryRows, articles],
  );
  const oppDecay = useMemo(
    () =>
      gscQueryRows && gscPrevQueryRows
        ? decaying(gscQueryRows, gscPrevQueryRows)
        : null,
    [gscQueryRows, gscPrevQueryRows],
  );
  const oppTotalImpressions = useMemo(
    () =>
      gscQueryRows
        ? gscQueryRows.reduce((s, r) => s + r.impressions, 0)
        : 0,
    [gscQueryRows],
  );

  const rows: PostRow[] = useMemo(() => {
    const all = articles ?? [];
    const inbound = inboundLinkCounts(all);
    return all.map((a) => ({
      article: a,
      words: countWords(a.body),
      problems: analysePost(a, all).problems.length,
      inbound: inbound.get(a.id) ?? 0,
      outbound: countOutboundInternalLinks(a.body),
      updated: a.updatedAt || a.publishedAt,
      orphaned: a.published && (inbound.get(a.id) ?? 0) === 0,
      stale: isStale(a),
      google: googleMerged?.get(a.id) ?? null,
    }));
  }, [articles, googleMerged]);

  const sortedRows = useMemo(() => {
    const out = [...rows];
    const { key, dir } = sort;
    out.sort((x, y) => {
      if ((GOOGLE_SORT_KEYS as SortKey[]).includes(key)) {
        const gk = key as 'views' | 'sessions' | 'clicks' | 'impressions' | 'ctr' | 'position';
        const xv = x.google?.[gk] ?? null;
        const yv = y.google?.[gk] ?? null;
        /* No Google row = "—", and it always sorts last, either way. */
        if (xv === null && yv === null) return 0;
        if (xv === null) return 1;
        if (yv === null) return -1;
        return (xv - yv) * dir;
      }
      let cmp = 0;
      if (key === 'title') cmp = x.article.title.localeCompare(y.article.title);
      else if (key === 'updated') cmp = x.updated.localeCompare(y.updated);
      else cmp = x[key as 'words' | 'problems' | 'inbound' | 'outbound'] - y[key as 'words' | 'problems' | 'inbound' | 'outbound'];
      return cmp * dir;
    });
    return out;
  }, [rows, sort]);

  const health = useMemo(() => {
    const all = articles ?? [];
    let problems = 0;
    let green = 0;
    for (const a of published) {
      const n = analysePost(a, all).problems.length;
      problems += n;
      if (n === 0) green += 1;
    }
    const inbound = inboundLinkCounts(all);
    return {
      problems,
      green,
      orphaned: published.filter((a) => (inbound.get(a.id) ?? 0) === 0).length,
      stale: published.filter((a) => isStale(a)).length,
      noCover: published.filter((a) => !a.coverDataUrl).length,
      noMeta: published.filter((a) => !a.metaDescription?.trim()).length,
    };
  }, [articles, published]);

  const months = useMemo(() => postsPerMonth(articles ?? [], 6), [articles]);
  const weeks = useMemo(() => weeklyCadence(articles ?? [], 12), [articles]);
  const finishedWeeks = weeks.filter((w) => !w.current);
  const hitWeeks = finishedWeeks.filter((w) => w.count >= 1).length;
  const currentWeek = weeks[weeks.length - 1];
  const maxMonth = Math.max(1, ...months.map((m) => m.count));
  const totalWords = useMemo(
    () => published.reduce((sum, a) => sum + countWords(a.body), 0),
    [published],
  );

  const blogLeads = useMemo(
    () => (leads ?? []).filter((l) => l.entryPage?.startsWith('/notes/')),
    [leads],
  );

  if (error) {
    return (
      <div className="glass rounded-lg p-5 text-sm text-rose-300">{error}</div>
    );
  }
  if (articles === null || leads === null) {
    return (
      <div className="flex items-center justify-center py-16 text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span className="ml-2 text-sm">Loading blog analytics…</span>
      </div>
    );
  }

  const sortHeader = (key: SortKey, label: string, className?: string) => (
    <th className={cx('px-4 py-3', className)}>
      <button
        type="button"
        className="inline-flex items-center gap-1 hover:text-slate-200"
        onClick={() =>
          setSort((s) =>
            s.key === key
              ? { key, dir: s.dir === 1 ? -1 : 1 }
              : { key, dir: key === 'title' || key === 'updated' ? 1 : -1 },
          )
        }
        title={`Sort by ${label.toLowerCase()}`}
      >
        {label}
        {sort.key === key && <span aria-hidden>{sort.dir === 1 ? '↑' : '↓'}</span>}
      </button>
    </th>
  );

  return (
    <div className="space-y-6">
      {/* --------------- Content plan — Assistant as strategist --------------- */}
      <ContentPlan
        articles={articles}
        queryRows={gscQueryRows}
        prevQueryRows={gscPrevQueryRows}
      />

      {/* ------- Refresh Manager / Link Gardener / Blog Reporter ------- */}
      <BlogRoles
        articles={articles}
        queryRows={gscQueryRows}
        prevQueryRows={gscPrevQueryRows}
        leads={leads}
        google={ga4Stats === null && gscStats === null ? null : gTotals}
      />

      {/* --------------------- Google data (Layer 2) --------------------- */}
      <Panel title="Google data — last 28 days">
        {gPhase === 'off' && (
          <div>
            <p className="max-w-3xl text-sm leading-relaxed text-slate-400">
              Connect your Google account to add what only Google can see: views and
              sessions per note from GA4, and clicks, impressions, click-through rate
              and average search position from Search Console — merged into the
              per-post table below. Read-only access, fetched live each time, and
              nothing is stored.
            </p>
            {connectError && (
              <p className="mt-3 max-w-3xl whitespace-pre-wrap text-sm text-rose-300">
                {connectError}
              </p>
            )}
            <div className="mt-4">
              <button
                type="button"
                className="btn-ghost !px-4 !py-2.5 text-sm"
                onClick={() => void handleConnect()}
              >
                Connect Google
              </button>
            </div>
          </div>
        )}

        {gPhase === 'connecting' && (
          <div className="flex items-start text-slate-400">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
            <span className="ml-2 text-sm leading-relaxed">
              Waiting for Google sign-in… If Google shows an “unverified app” warning,
              that is expected — this client is owner-only by design. Continue via
              Advanced to finish connecting.
            </span>
          </div>
        )}

        {gPhase === 'expired' && (
          <div>
            <p className="max-w-3xl text-sm leading-relaxed text-slate-400">
              Your Google session expired — the tokens last about an hour. Reconnect
              to refresh the numbers; consent is remembered, so it is one click and
              usually no password.
            </p>
            <div className="mt-4">
              <button
                type="button"
                className="btn-ghost !px-4 !py-2.5 text-sm"
                onClick={() => void handleConnect()}
              >
                Reconnect Google
              </button>
            </div>
          </div>
        )}

        {(gPhase === 'loading' || gPhase === 'ready') && (
          <div>
            {gPhase === 'loading' ? (
              <div className="flex items-center text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span className="ml-2 text-sm">Loading Google data…</span>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-3">
                <Stat
                  label="Note views — GA4"
                  value={fmtNum(gTotals.views)}
                  sub="Every /notes/ page, summed from GA4's rows"
                />
                <Stat
                  label="Search clicks — Search Console"
                  value={fmtNum(gTotals.clicks)}
                  sub="Notes only"
                />
                <Stat
                  label="Search impressions — Search Console"
                  value={fmtNum(gTotals.impressions)}
                  sub="Notes only"
                />
              </div>
            )}
            {ga4Error && (
              <p className="mt-4 max-w-3xl whitespace-pre-wrap rounded-md border border-rose-900/60 bg-rose-950/40 p-3 text-sm text-rose-300">
                GA4 said: {ga4Error}
              </p>
            )}
            {gscError && (
              <p className="mt-4 max-w-3xl whitespace-pre-wrap rounded-md border border-rose-900/60 bg-rose-950/40 p-3 text-sm text-rose-300">
                Search Console said: {gscError}
              </p>
            )}
            <p className="mt-4 text-xs leading-relaxed text-slate-500">
              Views and sessions reported by GA4 for {fmtDay(gWindows.ga4Start)} –{' '}
              {fmtDay(gWindows.ga4End)}. Clicks, impressions and position reported by
              Search Console for {gWindows.gscStart} – {gWindows.gscEnd} — Search
              Console data lags about two days, so its window ends earlier. These are
              Google's numbers, fetched live and never stored. A post Google has no
              row for shows “—” in its columns, not zero.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                className="btn-ghost !px-4 !py-2.5 text-sm"
                onClick={handleRefresh}
                disabled={gPhase === 'loading'}
              >
                <RefreshCw className="h-4 w-4" /> Refresh
              </button>
              <button
                type="button"
                className="btn-ghost !px-4 !py-2.5 text-sm"
                onClick={() => void handleDisconnect()}
              >
                <Unplug className="h-4 w-4" /> Disconnect
              </button>
            </div>
          </div>
        )}
      </Panel>

      {/* ----------------- Opportunities — real search data ----------------- */}
      <Panel title="Opportunities — from your real search data">
        {gPhase !== 'ready' && gPhase !== 'loading' ? (
          <p className="max-w-3xl text-sm leading-relaxed text-slate-400">
            Connect Google above to see opportunities from your real search data —
            the checklist below is generic guidance; this panel is evidence.
          </p>
        ) : queryError ? (
          <p className="max-w-3xl whitespace-pre-wrap rounded-md border border-rose-900/60 bg-rose-950/40 p-3 text-sm text-rose-300">
            Search Console said: {queryError}
          </p>
        ) : !gscQueryRows || !oppStriking || !oppWeak || !oppGaps ? (
          <div className="flex items-center text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="ml-2 text-sm">Loading search evidence…</span>
          </div>
        ) : oppTotalImpressions === 0 ? (
          <p className="max-w-3xl text-sm leading-relaxed text-slate-400">
            No search impressions yet. Google has not indexed the notes, so there
            is no evidence to suggest from. This panel fills itself as impressions
            arrive.
          </p>
        ) : (
          <div className="space-y-7">
            {/* Striking distance */}
            <div>
              <OppGroupTitle>
                Striking distance — ranking 8–20, a push from page one ·{' '}
                {oppStriking.reduce((s, g) => s + g.queries.length, 0)} queries on{' '}
                {oppStriking.length} page{oppStriking.length === 1 ? '' : 's'}
              </OppGroupTitle>
              {oppStriking.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">None in this window.</p>
              ) : (
                <div className="mt-3 space-y-4">
                  {oppStriking.map((g) => (
                    <div key={g.page}>
                      <p className="font-mono text-xs text-cyan-300">{g.page}</p>
                      <ul className="mt-1 divide-y divide-slate-800/60">
                        {g.queries.map((q) => (
                          <OppQueryLine key={`${q.page}|${q.query}`} q={q} />
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Weak CTR */}
            <div>
              <OppGroupTitle>
                Weak click-through — shown often, clicked rarely · {oppWeak.length}{' '}
                page{oppWeak.length === 1 ? '' : 's'}
              </OppGroupTitle>
              <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-slate-500">
                Guidance, not a verdict: a low rate at a good position points at the
                title and snippet; at a poor position it points at the ranking.
                Position is the impression-weighted average across the page's
                queries, and the rate is recomputed from the summed rows.
              </p>
              {oppWeak.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">None in this window.</p>
              ) : (
                <div className="mt-3 space-y-4">
                  {oppWeak.map((p) => (
                    <div key={p.page}>
                      <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                        <span className="font-mono text-xs text-cyan-300">{p.page}</span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {p.impressions.toLocaleString('en-US')} impr. ·{' '}
                          {(p.ctr * 100).toFixed(1)}% CTR · avg pos{' '}
                          {p.position.toFixed(1)}
                        </span>
                      </p>
                      <ul className="mt-1 divide-y divide-slate-800/60">
                        {p.queries.slice(0, 3).map((q) => (
                          <OppQueryLine key={`${q.page}|${q.query}`} q={q} />
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Content gaps */}
            <div>
              <OppGroupTitle>
                Content gaps — real searches no post is written for · {oppGaps.length}
              </OppGroupTitle>
              <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-slate-500">
                Demand-led title candidates. A query counts as covered when at least
                half of its words appear in some post's title or focus keyphrase —
                everything below failed that test against every post on the shelf.
              </p>
              {oppGaps.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">None in this window.</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-800/60">
                  {oppGaps.map((g) => (
                    <li
                      key={g.query}
                      className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5"
                    >
                      <span className="min-w-0">
                        <span className="text-sm text-slate-200">“{g.query}”</span>
                        <span className="block font-mono text-[10px] text-slate-500">
                          Google showed: {g.pages.join(', ')}
                        </span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {g.impressions.toLocaleString('en-US')} impr. ·{' '}
                        {g.clicks.toLocaleString('en-US')} clicks
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Decaying */}
            <div>
              <OppGroupTitle>
                Losing ground — impressions down 30%+ window over window ·{' '}
                {oppDecay ? oppDecay.length : 0} page
                {oppDecay && oppDecay.length === 1 ? '' : 's'}
              </OppGroupTitle>
              <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-slate-500">
                Current window {gWindows.gscStart} – {gWindows.gscEnd} against the
                previous 28 days, {gPrevWindows.gscStart} – {gPrevWindows.gscEnd}.
                Only pages with at least 10 impressions in the previous window are
                judged — below that, percentages are noise.
              </p>
              {prevQueryError ? (
                <p className="mt-2 max-w-3xl whitespace-pre-wrap rounded-md border border-rose-900/60 bg-rose-950/40 p-3 text-sm text-rose-300">
                  Search Console said: {prevQueryError}
                </p>
              ) : !oppDecay ? (
                <p className="mt-2 text-sm text-slate-500">
                  Previous-window rows are not available, so no comparison can be
                  made.
                </p>
              ) : oppDecay.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">None in this window.</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-800/60">
                  {oppDecay.map((d) => (
                    <li
                      key={d.page}
                      className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5"
                    >
                      <span className="font-mono text-xs text-cyan-300">{d.page}</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {d.prevImpressions.toLocaleString('en-US')} →{' '}
                        {d.currImpressions.toLocaleString('en-US')} impressions (−
                        {Math.round(d.drop * 100)}%)
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Panel>

      {/* ------------------------------ Growth ------------------------------ */}
      <Panel title="Growth — what has shipped">
        <div className="grid gap-4 sm:grid-cols-3">
          <Stat label="Published posts" value={String(published.length)} />
          <Stat label="Drafts in progress" value={String(drafts.length)} />
          <Stat
            label="Words published"
            value={totalWords.toLocaleString('en-US')}
            sub="Across every published post"
          />
        </div>

        <p className="mt-6 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Posts published per month — last 6 months
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3 sm:gap-5">
          {months.map((m) => (
            <div key={m.key} className="flex w-10 flex-col items-center sm:w-14">
              <span className="font-mono text-xs text-slate-300">{m.count}</span>
              <div className="mt-1 flex h-20 w-full items-end rounded-sm bg-slate-900/70">
                <div
                  className="w-full rounded-sm bg-cyan-500/60"
                  style={{ height: `${Math.round((m.count / maxMonth) * 100)}%` }}
                />
              </div>
              <span className="mt-1.5 text-center text-[10px] leading-tight text-slate-500">
                {m.label}
              </span>
            </div>
          ))}
        </div>

        <p className="mt-6 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Publishing cadence — one post a week is the plan
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {weeks.map((w) => (
            <div
              key={w.startIso}
              title={`Week of ${w.label}: ${w.count} post${w.count === 1 ? '' : 's'}${w.current ? ' (this week, still open)' : ''}`}
              className={cx(
                'flex h-12 w-12 flex-col items-center justify-center rounded border text-center',
                w.count >= 1
                  ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                  : 'border-slate-800 bg-slate-950/60 text-slate-500',
                w.current && 'ring-1 ring-cyan-500/60',
              )}
            >
              <span className="font-mono text-sm font-bold">{w.count}</span>
              <span className="text-[9px] leading-tight">{w.label}</span>
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm text-slate-400">
          Hit the one-post plan in {hitWeeks} of the last {finishedWeeks.length} finished
          weeks. This week so far: {currentWeek?.count ?? 0} post
          {(currentWeek?.count ?? 0) === 1 ? '' : 's'} — the ringed week is still open, so
          it is never counted as missed.
        </p>
      </Panel>

      {/* ------------------------------ Health ------------------------------ */}
      <Panel title="Health — SEO state of the published posts">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Stat
            label="SEO problems to fix"
            value={String(health.problems)}
            sub="Summed across all published posts"
          />
          <Stat
            label="Fully green posts"
            value={`${health.green} of ${published.length}`}
            sub="Published posts with zero SEO problems"
          />
          <Stat
            label="Orphaned posts"
            value={String(health.orphaned)}
            sub="Published, but no other post links to them"
          />
          <Stat
            label="Stale posts"
            value={String(health.stale)}
            sub="Not updated in over 6 months"
          />
          <Stat
            label="Missing a cover"
            value={String(health.noCover)}
            sub="Published posts with no cover image"
          />
          <Stat
            label="Missing a meta description"
            value={String(health.noMeta)}
            sub="Published posts relying on the excerpt instead"
          />
        </div>
      </Panel>

      {/* ---------------------------- Per-post table ---------------------------- */}
      <Panel title="Every post — published and drafts">
        <div className="overflow-x-auto">
          <table
            className={cx(
              'w-full text-left text-sm',
              googleMerged !== null ? 'min-w-[1240px]' : 'min-w-[760px]',
            )}
          >
            <thead>
              <tr className="border-b border-slate-800 font-mono text-[11px] uppercase tracking-wide text-slate-500">
                {sortHeader('title', 'Post')}
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Category</th>
                {sortHeader('words', 'Words', 'text-right')}
                {sortHeader('problems', 'SEO problems', 'text-right')}
                {sortHeader('inbound', 'Linked from', 'text-right')}
                {sortHeader('outbound', 'Links out', 'text-right')}
                {googleMerged !== null && (
                  <>
                    {sortHeader('views', 'Views', 'text-right')}
                    {sortHeader('sessions', 'Sessions', 'text-right')}
                    {sortHeader('clicks', 'Clicks', 'text-right')}
                    {sortHeader('impressions', 'Impr.', 'text-right')}
                    {sortHeader('ctr', 'CTR', 'text-right')}
                    {sortHeader('position', 'Position', 'text-right')}
                  </>
                )}
                {sortHeader('updated', 'Updated')}
                <th className="px-4 py-3">Flags</th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((r) => (
                <tr key={r.article.id} className="border-b border-slate-800/60 last:border-0">
                  <td className="px-4 py-3">
                    <span className="font-medium text-slate-200">
                      {r.article.title || r.article.id}
                    </span>
                    <span className="block font-mono text-[10px] text-slate-500">
                      /notes/{r.article.id}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={cx(
                        'inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px]',
                        r.article.published
                          ? 'border-emerald-700/60 bg-emerald-950/60 text-emerald-300'
                          : 'border-slate-700/60 bg-slate-900/60 text-slate-400',
                      )}
                    >
                      {r.article.published ? 'Published' : 'Draft'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-400">{r.article.category ?? '—'}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-300">
                    {r.words.toLocaleString('en-US')}
                  </td>
                  <td
                    className={cx(
                      'px-4 py-3 text-right font-mono text-xs',
                      r.problems > 0 ? 'font-bold text-amber-300' : 'text-emerald-300',
                    )}
                  >
                    {r.problems}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-300">
                    {r.inbound}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-300">
                    {r.outbound}
                  </td>
                  {googleMerged !== null && (
                    <>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-300">
                        {fmtNum(r.google?.views ?? null)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-300">
                        {fmtNum(r.google?.sessions ?? null)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-300">
                        {fmtNum(r.google?.clicks ?? null)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-300">
                        {fmtNum(r.google?.impressions ?? null)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-300">
                        {fmtCtr(r.google?.ctr ?? null)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-300">
                        {fmtPosition(r.google?.position ?? null)}
                      </td>
                    </>
                  )}
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-400">
                    {formatArticleDate(r.updated)}
                  </td>
                  <td className="px-4 py-3">
                    <span className="flex flex-wrap gap-1.5">
                      {r.orphaned && (
                        <span className="inline-flex rounded border border-amber-700/60 bg-amber-950/60 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                          Orphaned
                        </span>
                      )}
                      {r.stale && (
                        <span className="inline-flex rounded border border-slate-700/60 bg-slate-900/60 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                          Stale
                        </span>
                      )}
                      {r.article.cornerstone && (
                        <span className="inline-flex rounded border border-violet-700/60 bg-violet-950/60 px-1.5 py-0.5 font-mono text-[10px] text-violet-300">
                          Cornerstone
                        </span>
                      )}
                      {!r.orphaned && !r.stale && !r.article.cornerstone && (
                        <span className="text-slate-600">—</span>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
              {sortedRows.length === 0 && (
                <tr>
                  <td
                    colSpan={googleMerged !== null ? 15 : 9}
                    className="px-4 py-6 text-center text-slate-500"
                  >
                    No posts yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          “Links out” counts the post's own links to other notes, service pages and tools —
          the paths a reader (and a crawler) can follow from it.
          {googleMerged !== null &&
            ' Views and Sessions are GA4’s; Clicks, Impr., CTR and Position are Search Console’s — “—” means Google returned no row for that post in the window.'}
        </p>
      </Panel>

      {/* --------------------------- Cluster coverage --------------------------- */}
      <Panel title="Cluster coverage — the 30-note research plan">
        <p className="max-w-3xl text-sm text-slate-400">
          The plan is six clusters — one per service line, five notes each. Three clusters
          line up exactly with a blog category, so their published count is that category's
          count. The other three have no dedicated category, so they are shown as uncounted
          rather than guessed.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 font-mono text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Cluster</th>
                <th className="px-4 py-3">Service line</th>
                <th className="px-4 py-3 text-right">Planned</th>
                <th className="px-4 py-3 text-right">Published</th>
                <th className="px-4 py-3">Counted from</th>
              </tr>
            </thead>
            <tbody>
              {CLUSTER_PLAN.map((c) => {
                const count =
                  c.category === null
                    ? null
                    : published.filter((a) => a.category === c.category).length;
                return (
                  <tr key={c.name} className="border-b border-slate-800/60 last:border-0">
                    <td className="px-4 py-3 font-medium text-slate-200">{c.name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-400">{c.servicePath}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-300">
                      {c.planned}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-300">
                      {count === null ? '—' : count}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {c.category !== null
                        ? `Posts in the '${c.category}' category`
                        : c.uncountedNote}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap gap-1.5">
          {ARTICLE_CATEGORIES.map((cat) => (
            <span
              key={cat}
              className="inline-flex rounded border border-slate-700/60 bg-slate-900/60 px-2 py-1 font-mono text-[11px] text-slate-300"
            >
              {cat}: {published.filter((a) => a.category === cat).length} published
            </span>
          ))}
          <span className="inline-flex rounded border border-slate-700/60 bg-slate-900/60 px-2 py-1 font-mono text-[11px] text-slate-300">
            No category set: {published.filter((a) => !a.category).length} published
          </span>
        </div>
      </Panel>

      {/* --------------------------- Blog-driven leads --------------------------- */}
      <Panel title="Blog-driven leads — sessions that started on a note">
        <div className="grid gap-4 sm:grid-cols-2">
          <Stat
            label="Leads that landed on a note first"
            value={String(blogLeads.length)}
            sub="Entry page begins with /notes/"
          />
          <Stat
            label="Leads in total"
            value={String(leads.length)}
            sub="Across every capture point, all time"
          />
        </div>
        {blogLeads.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 font-mono text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3">Email domain</th>
                  <th className="px-4 py-3">Captured by</th>
                  <th className="px-4 py-3">Landed on</th>
                  <th className="px-4 py-3">Date</th>
                </tr>
              </thead>
              <tbody>
                {blogLeads.slice(0, 10).map((l) => (
                  <tr key={l.id} className="border-b border-slate-800/60 last:border-0">
                    <td className="px-4 py-3 font-mono text-xs text-slate-300">
                      {emailDomain(l.email)}
                    </td>
                    <td className="px-4 py-3 text-slate-400">{leadSourceLabel(l)}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-300">{l.entryPage}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-400">
                      {leadDate(l.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-500">
            None recorded yet — the counter starts today.
          </p>
        )}
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          Counting starts 2026-12-02, when entry-page recording shipped. Earlier leads
          carry no entry page, so this number only grows from here. Only the email domain
          is shown — the full addresses live in the Leads tab.
        </p>
      </Panel>

      {/* ------------------------------ Google doors ------------------------------ */}
      <Panel title="Traffic — views and search, in Google's own dashboards">
        <p className="max-w-3xl text-sm text-slate-400">
          How many people read each post, and how the posts rank in search, now land in
          the Google data section above — fetched live from Search Console and GA4 each
          time you connect. These doors open the full Google dashboards, for anything
          deeper than the last 28 days or the per-post table.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <a
            href="https://search.google.com/search-console"
            target="_blank"
            rel="noreferrer"
            className="btn-ghost !px-4 !py-2.5 text-sm"
          >
            <ExternalLink className="h-4 w-4" /> Open Search Console
          </a>
          <a
            href="https://analytics.google.com"
            target="_blank"
            rel="noreferrer"
            className="btn-ghost !px-4 !py-2.5 text-sm"
          >
            <ExternalLink className="h-4 w-4" /> Open GA4
          </a>
        </div>
      </Panel>
    </div>
  );
}
