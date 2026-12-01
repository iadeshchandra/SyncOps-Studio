import { useEffect, useMemo, useState } from 'react';
import { Loader2, PenLine, Plus, Sparkles, X } from 'lucide-react';
import { ARTICLE_CATEGORIES, type Article } from '../../data/articles';
import { loadContentPlan, saveContentPlan } from '../../lib/articles';
import { analysePost, inboundLinkCounts, isStale } from '../../lib/seoAnalysis';
import { contentGaps, decaying, strikingDistance } from '../../lib/opportunities';
import { complete, hasAnyProvider, loadAiConfig } from '../../lib/aiRouter';
import { subscribeQueue, type NoteComment } from '../../lib/comments';
import {
  buildEvidenceText,
  buildPlanPrompt,
  buildReducedEvidenceText,
  handoffForItem,
  parsePlan,
  reconcilePlan,
  PLAN_HANDOFF_EVENT,
  PLAN_HANDOFF_KEY,
  type PlanItem,
  type PlanSearchInput,
  type PlanShelfPost,
} from '../../lib/contentPlan';
import type { GscQueryRow } from '../../lib/googleData';
import { cx } from '../../lib/format';

/**
 * Content plan — the Studio Assistant as Content Strategist, at the
 * top of Field Notes analytics. The Assistant proposes a week of
 * posts from evidence (shelf health, cluster gaps, real Search
 * Console rows when Google is connected, reader questions); the
 * owner approves item by item. Nothing is created, published or
 * scheduled without the owner's tap: Create draft only writes a
 * sessionStorage handoff and opens the editor (see ArticlesTab).
 *
 * The plan itself persists in the platformConfig/articles document
 * (lib/articles.ts) — dismissed items stay in the store precisely so
 * the planner never re-suggests them.
 */

const EVIDENCE_LABELS: Record<PlanItem['evidence'], string> = {
  'search-gap': 'Search gap',
  'striking-distance': 'Striking distance',
  refresh: 'Refresh',
  'reader-question': 'Reader question',
  'cluster-gap': 'Cluster gap',
  'platform-change': 'Platform change',
  manual: 'Your topic',
};

const INTENT_LABELS: Record<PlanItem['intent'], string> = {
  learn: 'Learn',
  compare: 'Compare',
  fix: 'Fix',
  hire: 'Hire',
};

function Chip({ children, tone }: { children: React.ReactNode; tone: string }) {
  return (
    <span
      className={cx(
        'rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide',
        tone,
      )}
    >
      {children}
    </span>
  );
}

function slugFromPath(page: string): string | null {
  return page.startsWith('/notes/') ? page.slice('/notes/'.length) : null;
}

export default function ContentPlan({
  articles,
  queryRows,
  prevQueryRows,
}: {
  articles: Article[];
  queryRows: GscQueryRow[] | null;
  prevQueryRows: GscQueryRow[] | null;
}) {
  const [plan, setPlan] = useState<PlanItem[] | null>(null);
  const [comments, setComments] = useState<NoteComment[]>([]);
  /* Tri-state AI availability through the router (lib/aiRouter):
   * undefined = checking, null = no provider key, true = ready. */
  const [aiKey, setAiKey] = useState<boolean | null | undefined>(undefined);
  const [generating, setGenerating] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [genError, setGenError] = useState('');
  const [genRaw, setGenRaw] = useState('');
  /** Router provenance of the last successful plan generation. */
  const [genBy, setGenBy] = useState('');
  const [actionError, setActionError] = useState('');
  /* Add-your-own-topic form — plain owner input, no AI anywhere in
   * this path, usable with no provider key configured. */
  const [manualTopic, setManualTopic] = useState('');
  const [manualCategory, setManualCategory] = useState<string>(
    ARTICLE_CATEGORIES[0],
  );
  const [manualKeyword, setManualKeyword] = useState('');

  /* The shelf with its SEO facts — the same derivations the Health
   * panel below shows, recomputed here for the planner's inputs. */
  const shelf: PlanShelfPost[] = useMemo(() => {
    const inbound = inboundLinkCounts(articles);
    return articles.map((a) => ({
      slug: a.id,
      title: a.title,
      focusKeyword: a.focusKeyword,
      category: a.category,
      published: a.published,
      problems: analysePost(a, articles).problems.length,
      orphaned: a.published && (inbound.get(a.id) ?? 0) === 0,
      stale: isStale(a),
      updatedAt: a.updatedAt || a.publishedAt,
    }));
  }, [articles]);

  useEffect(() => {
    let cancelled = false;
    loadContentPlan()
      .then((items) => {
        if (!cancelled) setPlan(items);
      })
      .catch(() => {
        if (!cancelled) setPlan([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => subscribeQueue(setComments, () => setComments([])), []);

  useEffect(() => {
    let cancelled = false;
    loadAiConfig()
      .then((cfg) => {
        if (!cancelled) setAiKey(hasAnyProvider(cfg) ? true : null);
      })
      .catch(() => {
        if (!cancelled) setAiKey(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /* Reconcile on load and whenever the shelf moves: items whose post
   * now exists (or whose refresh was saved) leave the plan. Reconcile
   * only ever drops items, so a length change is the change signal. */
  useEffect(() => {
    if (plan === null) return;
    const next = reconcilePlan(plan, shelf);
    if (next.length !== plan.length) {
      setPlan(next);
      void saveContentPlan(next).catch(() => {
        /* the in-memory plan is already reconciled; the next manual
         * action re-saves the whole array anyway */
      });
    }
  }, [plan, shelf]);

  const persist = async (next: PlanItem[]) => {
    setPlan(next);
    setActionError('');
    try {
      await saveContentPlan(next);
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : 'The plan could not be saved.',
      );
    }
  };

  const search: PlanSearchInput | null = useMemo(() => {
    if (!queryRows) return null;
    return {
      gaps: contentGaps(queryRows, articles)
        .slice(0, 10)
        .map((g) => ({ query: g.query, impressions: g.impressions, clicks: g.clicks })),
      striking: strikingDistance(queryRows)
        .flatMap((g) => g.queries)
        .sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks)
        .slice(0, 10)
        .map((q) => ({
          query: q.query,
          page: q.page,
          impressions: q.impressions,
          position: q.position,
        })),
      decaying: prevQueryRows
        ? decaying(queryRows, prevQueryRows)
            .slice(0, 5)
            .map((d) => ({
              page: d.page,
              slug: slugFromPath(d.page),
              prevImpressions: d.prevImpressions,
              currImpressions: d.currImpressions,
              dropPct: Math.round(d.drop * 100),
            }))
        : [],
    };
  }, [queryRows, prevQueryRows, articles]);

  const generate = async () => {
    if (!aiKey || generating || plan === null) return;
    setGenerating(true);
    setRetrying(false);
    setGenError('');
    setGenRaw('');
    setGenBy('');
    try {
      const questions = comments
        .filter((c) => c.status === 'approved' && c.aiClass === 'question')
        .slice(0, 8)
        .map((c) => ({ postSlug: c.postId, text: c.body.slice(0, 200) }));
      const input = { shelf, search, questions };
      const fullEvidence = buildEvidenceText(input);
      const firstRes = await complete('planning', buildPlanPrompt(input, plan), {
        maxOutputTokens: 4096,
      });
      const firstOut = firstRes.text;
      let parsed = parsePlan(firstOut, {
        shelf,
        evidenceText: fullEvidence,
        existing: plan,
        now: Date.now(),
      });
      let lastRaw = firstOut;
      let answeredBy = firstRes.label;
      if (parsed.length === 0) {
        /* Retry once on empty: the first answer failed the evidence
         * checks outright (a truncated or instruction-echoing reply
         * parses to nothing). The retry argues from the reduced
         * evidence — refresh candidates, cluster coverage, top gaps —
         * and its reasons verify against that reduced text, the exact
         * corpus it was sent. The checks themselves do not move. */
        setRetrying(true);
        const reducedEvidence = buildReducedEvidenceText(input);
        const retryRes = await complete(
          'planning',
          buildPlanPrompt(input, plan, reducedEvidence),
          { maxOutputTokens: 4096 },
        );
        const retryOut = retryRes.text;
        answeredBy = retryRes.label;
        lastRaw = retryOut;
        parsed = parsePlan(retryOut, {
          shelf,
          evidenceText: reducedEvidence,
          existing: plan,
          now: Date.now(),
        });
      }
      if (parsed.length === 0) {
        setGenError(
          'The assistant\u2019s plan did not survive the evidence checks — nothing was saved. Its raw answer is below.',
        );
        setGenRaw(lastRaw);
        return;
      }
      setGenBy(answeredBy);
      await persist([...plan, ...parsed]);
    } catch (e) {
      setGenError(
        e instanceof Error ? e.message : 'The assistant could not answer — try again.',
      );
    } finally {
      setGenerating(false);
      setRetrying(false);
    }
  };

  /* A hand-added plan item: the owner's own topic, stored with the
   * honest 'manual' evidence kind. It renders, drafts and dismisses
   * exactly like an AI item — the handoff needs no targetSlug, so the
   * refresh path never applies — and reconcile retires it once a post
   * matching it exists on the shelf, same as any suggested item. */
  const addManual = () => {
    if (!plan) return;
    const topic = manualTopic.trim();
    if (!topic) return;
    const now = Date.now();
    const item: PlanItem = {
      id: `manual_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      topic,
      category: manualCategory,
      intent: 'learn',
      reason: 'Added by you \u2014 no AI involved.',
      evidence: 'manual',
      targetKeyword: manualKeyword.trim(),
      siblingSlugs: [],
      status: 'suggested',
      createdAt: now,
    };
    setManualTopic('');
    setManualKeyword('');
    void persist([...plan, item]);
  };

  const dismiss = (item: PlanItem) => {
    if (!plan) return;
    void persist(
      plan.map((i) => (i.id === item.id ? { ...i, status: 'dismissed' } : i)),
    );
  };

  const createDraft = (item: PlanItem) => {
    if (!plan) return;
    void persist(
      plan.map((i) =>
        i.id === item.id
          ? { ...i, status: 'accepted', acceptedAt: Date.now() }
          : i,
      ),
    );
    try {
      sessionStorage.setItem(
        PLAN_HANDOFF_KEY,
        JSON.stringify(handoffForItem(item)),
      );
      window.dispatchEvent(new Event(PLAN_HANDOFF_EVENT));
    } catch {
      /* storage unavailable — the item is still marked accepted, and
       * the owner can start the post from the Posts view by hand */
    }
  };

  const suggested = (plan ?? []).filter((i) => i.status === 'suggested');
  const accepted = (plan ?? []).filter((i) => i.status === 'accepted');

  return (
    <section className="glass rounded-lg p-5">
      <h3 className="telemetry text-cyan-400">
        Content plan — the Assistant as strategist
      </h3>
      <div className="mt-4">
        <p className="max-w-3xl text-sm leading-relaxed text-slate-400">
          Plan: 1 substantial post a week + refreshes — the Assistant proposes,
          you approve. Every suggestion must cite its evidence; a reason citing
          numbers the evidence never showed is dropped before you ever see it.
        </p>
        <p className="mt-2 max-w-3xl text-xs leading-relaxed text-slate-500">
          {search
            ? 'Plan built from your shelf, your cluster gaps and your real Search Console data (last 28 days), plus the questions readers asked in comments.'
            : 'Plan built from your shelf and cluster gaps — connect Google in Analytics for search-evidence topics.'}{' '}
          Your own topics can be added by hand below — the plan works with
          the Assistant off.
        </p>

        <div className="mt-4 max-w-3xl rounded-md border border-slate-800 bg-slate-950/40 p-3">
          <p className="telemetry !text-[10px]">ADD YOUR OWN TOPIC</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              className="input-dark min-w-56 flex-1 !w-auto !py-2"
              value={manualTopic}
              onChange={(e) => setManualTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addManual();
                }
              }}
              placeholder="Topic — a post you already know you want"
              disabled={plan === null}
            />
            <select
              className="input-dark !w-auto !py-2"
              value={manualCategory}
              onChange={(e) => setManualCategory(e.target.value)}
              disabled={plan === null}
              aria-label="Category"
            >
              {ARTICLE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              className="input-dark !w-48 !py-2"
              value={manualKeyword}
              onChange={(e) => setManualKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addManual();
                }
              }}
              placeholder="Target keyword (optional)"
              disabled={plan === null}
            />
            <button
              type="button"
              className="btn-ghost !px-3 !py-2 text-sm"
              onClick={addManual}
              disabled={plan === null || !manualTopic.trim()}
            >
              <Plus className="h-4 w-4" /> Add to plan
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-ghost !px-4 !py-2.5 text-sm"
            onClick={() => void generate()}
            disabled={!aiKey || generating || plan === null}
          >
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {generating ? 'Planning…' : 'Generate this week\u2019s plan'}
          </button>
          {aiKey === undefined ? (
            <span className="text-xs text-slate-500">
              Checking for an AI key…
            </span>
          ) : aiKey === null ? (
            <span className="text-xs text-slate-500">
              Add an AI provider key in the API Keys tab to switch on AI planning.
            </span>
          ) : null}
        </div>

        {genBy && (
          <p className="mt-2 text-xs text-slate-500">
            Last plan drafted by {genBy}.
          </p>
        )}

        {retrying && (
          <p className="mt-3 max-w-3xl text-xs leading-relaxed text-amber-300/90">
            First answer failed the evidence checks — retrying with a tighter
            brief…
          </p>
        )}

        {genError && (
          <div className="mt-4 max-w-3xl">
            <p className="whitespace-pre-wrap rounded-md border border-rose-900/60 bg-rose-950/40 p-3 text-sm text-rose-300">
              {genError}
            </p>
            {genRaw && (
              <details className="mt-2">
                <summary className="cursor-pointer text-xs text-slate-500 hover:text-slate-300">
                  The assistant&rsquo;s raw answer
                </summary>
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
                  {genRaw}
                </pre>
              </details>
            )}
          </div>
        )}
        {actionError && (
          <p className="mt-4 max-w-3xl whitespace-pre-wrap rounded-md border border-rose-900/60 bg-rose-950/40 p-3 text-sm text-rose-300">
            {actionError}
          </p>
        )}

        {plan === null ? (
          <div className="mt-5 flex items-center text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="ml-2 text-sm">Loading the content plan…</span>
          </div>
        ) : suggested.length === 0 && accepted.length === 0 ? (
          <p className="mt-5 max-w-3xl text-sm leading-relaxed text-slate-500">
            No active plan items. Generate this week&rsquo;s plan — dismissed
            topics are remembered, so the Assistant will not suggest them again.
          </p>
        ) : (
          <div className="mt-5 space-y-3">
            {suggested.map((item) => (
              <article
                key={item.id}
                className="rounded-md border border-slate-800 bg-slate-950/60 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h4 className="max-w-xl text-sm font-semibold leading-snug text-slate-100">
                    {item.topic}
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    <Chip tone="border-cyan-500/40 bg-cyan-500/10 text-cyan-200">
                      {item.category}
                    </Chip>
                    <Chip tone="border-slate-700 bg-slate-800/60 text-slate-300">
                      {INTENT_LABELS[item.intent]}
                    </Chip>
                    <Chip tone="border-emerald-500/40 bg-emerald-500/10 text-emerald-200">
                      {EVIDENCE_LABELS[item.evidence]}
                    </Chip>
                  </div>
                </div>
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">
                  {item.reason}
                </p>
                {(item.targetKeyword ||
                  item.siblingSlugs.length > 0 ||
                  (item.evidence === 'refresh' && item.targetSlug)) && (
                  <p className="mt-2 font-mono text-[11px] text-slate-500">
                    {item.targetKeyword && (
                      <>Target keyword: {item.targetKeyword}</>
                    )}
                    {item.siblingSlugs.length > 0 && (
                      <>
                        {item.targetKeyword ? ' · ' : ''}Link from:{' '}
                        {item.siblingSlugs.map((s) => `/notes/${s}`).join(', ')}
                      </>
                    )}
                    {item.evidence === 'refresh' && item.targetSlug && (
                      <>
                        {item.targetKeyword || item.siblingSlugs.length > 0
                          ? ' · '
                          : ''}
                        Refreshes /notes/{item.targetSlug}
                      </>
                    )}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-ghost !px-3 !py-1.5 text-xs"
                    onClick={() => createDraft(item)}
                  >
                    <PenLine className="h-3.5 w-3.5" />
                    {item.evidence === 'refresh' ? 'Open to refresh' : 'Create draft'}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost !px-3 !py-1.5 text-xs"
                    onClick={() => dismiss(item)}
                  >
                    <X className="h-3.5 w-3.5" /> Dismiss
                  </button>
                </div>
              </article>
            ))}
            {accepted.length > 0 && (
              <div className="rounded-md border border-slate-800/80 bg-slate-950/40 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Accepted — in progress
                </p>
                <ul className="mt-2 space-y-1.5">
                  {accepted.map((item) => (
                    <li key={item.id} className="text-sm text-slate-400">
                      {item.topic}
                      <span className="ml-2 font-mono text-[11px] text-slate-600">
                        {item.evidence === 'refresh'
                          ? 'waiting for the refreshed post to be saved'
                          : 'waiting for the post to exist on the shelf'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
