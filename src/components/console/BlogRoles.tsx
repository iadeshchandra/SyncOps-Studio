import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  FileText,
  Link2,
  ListChecks,
  Loader2,
  PenLine,
  Plus,
  RefreshCcw,
  Sparkles,
} from 'lucide-react';
import { ARTICLE_CATEGORIES, type Article } from '../../data/articles';
import {
  bodyPlainText,
  loadBlogReportSnapshot,
  loadContentPlan,
  saveBlogReportSnapshot,
  saveContentPlan,
} from '../../lib/articles';
import {
  PLAN_HANDOFF_EVENT,
  PLAN_HANDOFF_KEY,
  type PlanHandoff,
  type PlanItem,
} from '../../lib/contentPlan';
import { complete, hasAnyProvider, loadAiConfig } from '../../lib/aiRouter';
import { decaying } from '../../lib/opportunities';
import type { GscQueryRow } from '../../lib/googleData';
import type { Lead } from '../../lib/leads';
import { subscribeQueue, type NoteComment } from '../../lib/comments';
import {
  buildRefreshBriefPrompt,
  scanRefreshCandidates,
  type RefreshDecayInput,
} from '../../lib/refreshScan';
import {
  buildLinkSentencePrompt,
  gardenSuggestions,
  type GardenSuggestion,
} from '../../lib/linkGarden';
import {
  buildBlogReport,
  type BlogReportGoogle,
} from '../../lib/blogReport';
import {
  checkLaunch,
  sitemapNoteSlugs,
  type LaunchCheckReport,
} from '../../lib/launchCheck';
import { cx } from '../../lib/format';

/**
 * Four more Assistant roles for the Field Notes, under the planner:
 *
 * Refresh Manager — a deterministic scan names the posts asking for
 * a refresh, with the evidence printed on each; the owner can file
 * one into the content plan, or ask the AI for an advisory brief.
 * Link Gardener — the note→note link graph, with the missing links
 * suggested and their shared-token evidence shown; the AI can draft
 * the linking sentence, the owner pastes it (nothing is inserted).
 * Blog Reporter — a plain-words report from the studio's own
 * records, with movement measured against the last report's
 * snapshot.
 * Launch Checker — the launch chain of every published note,
 * verified step by step (published, cover, meta, a way in, a way
 * onward, the sitemap) with the missing step named. No AI at all;
 * indexing stays in Search Console, on the other side of a door
 * this panel honestly says it cannot see through.
 *
 * The owner's AI-optional law holds throughout: every deterministic
 * part works with no provider key configured; only the two drafting
 * buttons sleep, with the explanation printed beside them.
 */

interface AiDraft {
  loading?: boolean;
  text?: string;
  by?: string;
  error?: string;
}

function slugFromPath(page: string): string | null {
  return page.startsWith('/notes/') ? page.slice('/notes/'.length) : null;
}

function RoleShell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="glass rounded-lg p-5">
      <h3 className="telemetry text-cyan-400">{title}</h3>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default function BlogRoles({
  articles,
  queryRows,
  prevQueryRows,
  leads,
  google,
}: {
  articles: Article[];
  queryRows: GscQueryRow[] | null;
  prevQueryRows: GscQueryRow[] | null;
  leads: Lead[];
  google: BlogReportGoogle | null;
}) {
  /* Tri-state AI availability through the router (lib/aiRouter):
   * undefined = checking, null = no provider key, true = ready. */
  const [aiKey, setAiKey] = useState<boolean | null | undefined>(undefined);
  const [comments, setComments] = useState<NoteComment[]>([]);
  const [plan, setPlan] = useState<PlanItem[] | null>(null);
  const [planError, setPlanError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    let cancelled = false;
    loadAiConfig()
      .then((cfg) => {
        if (!cancelled) setAiKey(hasAnyProvider(cfg) ? true : null);
      })
      .catch(() => {
        if (!cancelled) setAiKey(null);
      });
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

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((k) => (k === key ? '' : k)), 2000);
    } catch {
      /* clipboard unavailable — the text stays on screen to copy by hand */
    }
  };

  /* ------------------------- Refresh Manager ------------------------- */

  const decayInputs: RefreshDecayInput[] = useMemo(() => {
    if (!queryRows || !prevQueryRows) return [];
    return decaying(queryRows, prevQueryRows)
      .map((d) => {
        const slug = slugFromPath(d.page);
        return slug
          ? {
              slug,
              prevImpressions: d.prevImpressions,
              currImpressions: d.currImpressions,
              dropPct: Math.round(d.drop * 100),
            }
          : null;
      })
      .filter((d): d is RefreshDecayInput => d !== null);
  }, [queryRows, prevQueryRows]);

  const candidates = useMemo(
    () => scanRefreshCandidates(articles, { decay: decayInputs }),
    [articles, decayInputs],
  );
  const hasSearchEvidence = queryRows !== null;

  const [briefs, setBriefs] = useState<Record<string, AiDraft>>({});

  const plannedRefreshSlugs = useMemo(
    () =>
      new Set(
        (plan ?? [])
          .filter(
            (i) =>
              i.evidence === 'refresh' && i.targetSlug && i.status !== 'dismissed',
          )
          .map((i) => i.targetSlug as string),
      ),
    [plan],
  );

  const addToPlan = async (slug: string) => {
    if (!plan) return;
    const note = articles.find((a) => a.id === slug);
    const candidate = candidates.find((c) => c.slug === slug);
    if (!note || !candidate) return;
    const now = Date.now();
    const item: PlanItem = {
      id: `refresh_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      topic: note.title || note.id,
      category:
        note.category &&
        (ARTICLE_CATEGORIES as readonly string[]).includes(note.category)
          ? note.category
          : ARTICLE_CATEGORIES[0],
      intent: 'fix',
      reason: candidate.reasons.join('; ').slice(0, 300),
      evidence: 'refresh',
      targetKeyword: note.focusKeyword ?? '',
      siblingSlugs: [],
      status: 'suggested',
      createdAt: now,
      targetSlug: slug,
    };
    const next = [...plan, item];
    setPlan(next);
    setPlanError('');
    try {
      await saveContentPlan(next);
    } catch (e) {
      setPlanError(
        e instanceof Error ? e.message : 'The plan could not be saved.',
      );
    }
  };

  const draftBrief = async (slug: string) => {
    const note = articles.find((a) => a.id === slug);
    const candidate = candidates.find((c) => c.slug === slug);
    if (!note || !candidate || briefs[slug]?.loading) return;
    setBriefs((b) => ({ ...b, [slug]: { loading: true } }));
    try {
      const res = await complete(
        'planning',
        buildRefreshBriefPrompt(candidate, bodyPlainText(note.body)),
        { maxOutputTokens: 1200 },
      );
      setBriefs((b) => ({ ...b, [slug]: { text: res.text, by: res.label } }));
    } catch (e) {
      setBriefs((b) => ({
        ...b,
        [slug]: {
          error:
            e instanceof Error ? e.message : 'The assistant could not answer.',
        },
      }));
    }
  };

  /* -------------------------- Link Gardener -------------------------- */

  const suggestions = useMemo(() => gardenSuggestions(articles), [articles]);
  const [sentences, setSentences] = useState<Record<string, AiDraft>>({});
  const pairKey = (s: GardenSuggestion) => `${s.fromSlug}→${s.toSlug}`;
  const titleOf = (slug: string) =>
    articles.find((a) => a.id === slug)?.title || slug;

  const draftSentence = async (s: GardenSuggestion) => {
    const key = pairKey(s);
    if (sentences[key]?.loading) return;
    const from = articles.find((a) => a.id === s.fromSlug);
    const to = articles.find((a) => a.id === s.toSlug);
    if (!from || !to) return;
    setSentences((m) => ({ ...m, [key]: { loading: true } }));
    try {
      const res = await complete('quick', buildLinkSentencePrompt(from, to), {
        maxOutputTokens: 300,
      });
      setSentences((m) => ({ ...m, [key]: { text: res.text.trim(), by: res.label } }));
    } catch (e) {
      setSentences((m) => ({
        ...m,
        [key]: {
          error:
            e instanceof Error ? e.message : 'The assistant could not answer.',
        },
      }));
    }
  };

  const openInEditor = (s: GardenSuggestion) => {
    const from = articles.find((a) => a.id === s.fromSlug);
    if (!from) return;
    try {
      const handoff: PlanHandoff = {
        topic: from.title || from.id,
        category: from.category ?? '',
        targetKeyword: from.focusKeyword ?? '',
        refreshSlug: from.id,
      };
      sessionStorage.setItem(PLAN_HANDOFF_KEY, JSON.stringify(handoff));
      window.dispatchEvent(new Event(PLAN_HANDOFF_EVENT));
    } catch {
      /* storage unavailable — the owner can open the post from the
       * Posts view by hand; the suggestion stays on screen */
    }
  };

  /* --------------------------- Blog Reporter -------------------------- */

  const pendingComments = useMemo(
    () => comments.filter((c) => c.status === 'pending').length,
    [comments],
  );
  const blogLeads = useMemo(
    () => leads.filter((l) => l.entryPage?.startsWith('/notes/')).length,
    [leads],
  );
  const [reportLines, setReportLines] = useState<string[] | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState('');

  const generateReport = async () => {
    if (reportBusy) return;
    setReportBusy(true);
    setReportError('');
    try {
      const previous = await loadBlogReportSnapshot();
      const result = buildBlogReport(
        {
          articles,
          pendingComments,
          blogLeads,
          google,
          previous,
        },
        Date.now(),
      );
      setReportLines(result.lines);
      /* The snapshot is saved only now — after the deltas were
       * computed against the previous one. */
      await saveBlogReportSnapshot(result.snapshot);
    } catch (e) {
      setReportError(
        e instanceof Error ? e.message : 'The report could not be generated.',
      );
    } finally {
      setReportBusy(false);
    }
  };

  /* --------------------------- Launch Checker -------------------------- */

  const [launchReport, setLaunchReport] = useState<LaunchCheckReport | null>(
    null,
  );
  const [launchBusy, setLaunchBusy] = useState(false);

  const runLaunchChecks = async () => {
    if (launchBusy) return;
    setLaunchBusy(true);
    let slugs: Set<string> | null = null;
    try {
      const res = await fetch('/sitemap.xml', { cache: 'no-store' });
      if (res.ok) slugs = sitemapNoteSlugs(await res.text());
    } catch {
      slugs = null;
    }
    /* A null set is a result, not an error: the checker reports the
     * sitemap step as "could not check" rather than guessing. */
    setLaunchReport(checkLaunch(articles, slugs));
    setLaunchBusy(false);
  };

  const aiOffNote = (what: string) =>
    aiKey === undefined ? (
      <span className="text-xs text-slate-500">Checking for an AI key…</span>
    ) : aiKey === null ? (
      <span className="text-xs text-slate-500">
        Add an AI provider key in the API Keys tab to switch on {what}. The
        scan above works without it.
      </span>
    ) : null;

  return (
    <>
      {/* ------------------------- Refresh Manager ------------------------- */}
      <RoleShell title="Refresh Manager — posts asking for a refresh">
        <p className="max-w-3xl text-sm leading-relaxed text-slate-400">
          A scan of the published shelf — no AI involved. A post appears here
          only with its evidence printed: the SEO problems the checker itself
          reported, readability flags, staleness, thinness
          {hasSearchEvidence ? ', and Search Console decay' : ''}. File one
          into the content plan, or ask the Assistant for a refresh brief —
          advice only; nothing edits the post.
        </p>
        {!hasSearchEvidence && (
          <p className="mt-2 max-w-3xl text-xs leading-relaxed text-slate-500">
            Candidates come from the shelf scan, not search data — connect
            Google above to add Search Console decay evidence.
          </p>
        )}
        {planError && (
          <p className="mt-4 max-w-3xl whitespace-pre-wrap rounded-md border border-rose-900/60 bg-rose-950/40 p-3 text-sm text-rose-300">
            {planError}
          </p>
        )}
        {candidates.length === 0 ? (
          <p className="mt-5 max-w-3xl text-sm leading-relaxed text-slate-500">
            No refresh candidates — every published post is clean, current and
            full-length by this scan&rsquo;s rules.
          </p>
        ) : (
          <div className="mt-5 space-y-3">
            {candidates.map((c) => {
              const brief = briefs[c.slug];
              const inPlan = plannedRefreshSlugs.has(c.slug);
              return (
                <article
                  key={c.slug}
                  className="rounded-md border border-slate-800 bg-slate-950/60 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h4 className="max-w-xl text-sm font-semibold leading-snug text-slate-100">
                      {c.title}
                    </h4>
                    <span className="font-mono text-[11px] text-slate-500">
                      /notes/{c.slug} · {c.problemCount} problem
                      {c.problemCount === 1 ? '' : 's'}
                    </span>
                  </div>
                  <ul className="mt-2 max-w-3xl space-y-1">
                    {c.reasons.map((r) => (
                      <li
                        key={r}
                        className="text-sm leading-relaxed text-slate-400"
                      >
                        — {r}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="btn-ghost !px-3 !py-1.5 text-xs"
                      onClick={() => void addToPlan(c.slug)}
                      disabled={plan === null || inPlan}
                    >
                      {inPlan ? (
                        <>
                          <Check className="h-3.5 w-3.5" /> In the plan
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" /> Add to plan
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost !px-3 !py-1.5 text-xs"
                      onClick={() => void draftBrief(c.slug)}
                      disabled={!aiKey || brief?.loading}
                    >
                      {brief?.loading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      {brief?.loading ? 'Drafting…' : 'Draft refresh brief'}
                    </button>
                    {!brief && aiOffNote('AI refresh briefs')}
                  </div>
                  {brief?.error && (
                    <p className="mt-3 max-w-3xl whitespace-pre-wrap rounded-md border border-rose-900/60 bg-rose-950/40 p-3 text-sm text-rose-300">
                      {brief.error}
                    </p>
                  )}
                  {brief?.text && (
                    <div className="mt-3 max-w-3xl rounded-md border border-slate-800 bg-slate-950/40 p-3">
                      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <RefreshCcw className="h-3.5 w-3.5" /> Refresh brief —
                        suggestions only, the post is untouched
                      </p>
                      <pre className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-300">
                        {brief.text}
                      </pre>
                      {brief.by && (
                        <p className="mt-2 text-xs text-slate-500">
                          Drafted by {brief.by}.
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </RoleShell>

      {/* -------------------------- Link Gardener -------------------------- */}
      <RoleShell title="Link Gardener — links the shelf is missing">
        <p className="max-w-3xl text-sm leading-relaxed text-slate-400">
          The note-to-note link graph, read from the posts themselves. Every
          suggestion prints its evidence — the shared words, the category, the
          link counts — and nothing is inserted anywhere: draft the sentence,
          copy it, and paste it into the post yourself, or jump straight into
          the editor.
        </p>
        {suggestions.length === 0 ? (
          <p className="mt-5 max-w-3xl text-sm leading-relaxed text-slate-500">
            No missing links by these rules — every published post is linked
            from somewhere, and the related pairs already point at each other.
          </p>
        ) : (
          <div className="mt-5 space-y-3">
            {suggestions.map((s) => {
              const key = pairKey(s);
              const draft = sentences[key];
              return (
                <article
                  key={key}
                  className="rounded-md border border-slate-800 bg-slate-950/60 p-4"
                >
                  <p className="flex flex-wrap items-center gap-2 font-mono text-xs text-cyan-300">
                    <Link2 className="h-3.5 w-3.5 shrink-0" />
                    <span>/notes/{s.fromSlug}</span>
                    <span aria-hidden className="text-slate-500">→</span>
                    <span>/notes/{s.toSlug}</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    From “{titleOf(s.fromSlug)}” into “{titleOf(s.toSlug)}”
                  </p>
                  <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">
                    {s.reason}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="btn-ghost !px-3 !py-1.5 text-xs"
                      onClick={() => void draftSentence(s)}
                      disabled={!aiKey || draft?.loading}
                    >
                      {draft?.loading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      {draft?.loading ? 'Drafting…' : 'Draft the sentence'}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost !px-3 !py-1.5 text-xs"
                      onClick={() => openInEditor(s)}
                    >
                      <PenLine className="h-3.5 w-3.5" /> Open in editor
                    </button>
                    {!draft && aiOffNote('sentence drafting')}
                  </div>
                  {draft?.error && (
                    <p className="mt-3 max-w-3xl whitespace-pre-wrap rounded-md border border-rose-900/60 bg-rose-950/40 p-3 text-sm text-rose-300">
                      {draft.error}
                    </p>
                  )}
                  {draft?.text && (
                    <div className="mt-3 max-w-3xl rounded-md border border-slate-800 bg-slate-950/40 p-3">
                      <p className="text-sm leading-relaxed text-slate-200">
                        {draft.text}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          className="btn-ghost !px-3 !py-1.5 text-xs"
                          onClick={() => void copyText(key, draft.text ?? '')}
                        >
                          {copiedKey === key ? (
                            <>
                              <Check className="h-3.5 w-3.5" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" /> Copy
                            </>
                          )}
                        </button>
                        {draft.by && (
                          <span className="text-xs text-slate-500">
                            Drafted by {draft.by} — paste it where it fits;
                            nothing was inserted for you.
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </RoleShell>

      {/* --------------------------- Blog Reporter -------------------------- */}
      <RoleShell title="Blog Reporter — the state of the notes, in plain words">
        <p className="max-w-3xl text-sm leading-relaxed text-slate-400">
          A short report computed from the studio&rsquo;s own records — no AI
          writes it, so every number traces to the shelf, the leads and the
          moderation queue. Each report remembers the shelf&rsquo;s vital
          signs, and the next one reports the movement against them.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-ghost !px-4 !py-2.5 text-sm"
            onClick={() => void generateReport()}
            disabled={reportBusy}
          >
            {reportBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4" />
            )}
            {reportBusy ? 'Reporting…' : 'Generate report'}
          </button>
          {reportLines && (
            <button
              type="button"
              className="btn-ghost !px-3 !py-2 text-sm"
              onClick={() => void copyText('report', reportLines.join('\n'))}
            >
              {copiedKey === 'report' ? (
                <>
                  <Check className="h-4 w-4" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" /> Copy report
                </>
              )}
            </button>
          )}
        </div>
        {reportError && (
          <p className="mt-4 max-w-3xl whitespace-pre-wrap rounded-md border border-rose-900/60 bg-rose-950/40 p-3 text-sm text-rose-300">
            {reportError}
          </p>
        )}
        {reportLines && (
          <div className="mt-4 max-w-3xl rounded-md border border-slate-800 bg-slate-950/60 p-4">
            {reportLines.map((line, i) => (
              <p
                key={line}
                className={cx(
                  'leading-relaxed',
                  i === 0
                    ? 'text-sm font-semibold text-slate-100'
                    : 'mt-1.5 text-sm text-slate-300',
                )}
              >
                {line}
              </p>
            ))}
          </div>
        )}
      </RoleShell>

      {/* --------------------------- Launch Checker -------------------------- */}
      <RoleShell title="Launch Checker — every note's launch chain, verified">
        <p className="max-w-3xl text-sm leading-relaxed text-slate-400">
          A published note is launched only when the whole chain holds:
          published, a cover, a meta description, a way in (another note
          links to it), a way onward (it links out, or carries a
          call-to-action card), and a place in the sitemap. Run the checks
          and any missing step is named — nothing is fixed for you, and this
          role uses no AI.
        </p>
        <p className="mt-2 max-w-3xl text-xs leading-relaxed text-slate-500">
          Indexing requests live in Search Console — this checker covers
          everything on our side of that door, and does not guess at the
          other side.
        </p>
        <div className="mt-4">
          <button
            type="button"
            className="btn-ghost !px-4 !py-2.5 text-sm"
            onClick={() => void runLaunchChecks()}
            disabled={launchBusy}
          >
            {launchBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ListChecks className="h-4 w-4" />
            )}
            {launchBusy
              ? 'Checking…'
              : launchReport
                ? 'Run checks again'
                : 'Run checks'}
          </button>
        </div>
        {!launchReport && !launchBusy && (
          <p className="mt-4 max-w-3xl text-sm leading-relaxed text-slate-500">
            Not run yet — the checks read the shelf and fetch the live
            sitemap when you run them.
          </p>
        )}
        {launchReport && (
          <>
            <p className="mt-5 max-w-3xl text-sm leading-relaxed text-slate-300">
              <span className="font-semibold text-slate-100">
                {launchReport.summary.complete} of{' '}
                {launchReport.summary.published} launch-complete
              </span>
              {launchReport.summary.flagged > 0 &&
                ` · ${launchReport.summary.flagged} with a missing step`}
              {launchReport.summary.unverified > 0 &&
                ` · ${launchReport.summary.unverified} not fully checkable (sitemap unreadable)`}
              .
            </p>
            {launchReport.results.some((r) => r.status !== 'complete') && (
              <div className="mt-4 space-y-3">
                {launchReport.results
                  .filter((r) => r.status === 'flagged')
                  .map((r) => (
                    <article
                      key={r.slug}
                      className="rounded-md border border-slate-800 bg-slate-950/60 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <h4 className="max-w-xl text-sm font-semibold leading-snug text-slate-100">
                          {r.title}
                        </h4>
                        <span className="font-mono text-[11px] text-slate-500">
                          /notes/{r.slug}
                        </span>
                      </div>
                      <ul className="mt-2 max-w-3xl space-y-1">
                        {r.flags.map((f) => (
                          <li
                            key={f.key}
                            className="text-sm leading-relaxed text-amber-300/90"
                          >
                            — {f.label}
                          </li>
                        ))}
                      </ul>
                    </article>
                  ))}
                {launchReport.results
                  .filter((r) => r.status === 'unverified')
                  .map((r) => (
                    <article
                      key={r.slug}
                      className="rounded-md border border-slate-800 bg-slate-950/60 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <h4 className="max-w-xl text-sm font-semibold leading-snug text-slate-100">
                          {r.title}
                        </h4>
                        <span className="font-mono text-[11px] text-slate-500">
                          /notes/{r.slug}
                        </span>
                      </div>
                      <ul className="mt-2 max-w-3xl space-y-1">
                        {r.lines
                          .filter((l) => l.status === 'unknown')
                          .map((l) => (
                            <li
                              key={l.key}
                              className="text-sm leading-relaxed text-slate-400"
                            >
                              — {l.label}
                            </li>
                          ))}
                      </ul>
                    </article>
                  ))}
              </div>
            )}
            {launchReport.summary.drafts > 0 && (
              <p className="mt-4 max-w-3xl text-sm leading-relaxed text-slate-500">
                Not launched — still drafts:{' '}
                {launchReport.results
                  .filter((r) => r.status === 'draft')
                  .map((r) => r.title)
                  .join(' · ')}
                .
              </p>
            )}
            {launchReport.summary.complete > 0 && (
              <p className="mt-3 max-w-3xl text-xs leading-relaxed text-slate-500">
                Launch complete:{' '}
                {launchReport.results
                  .filter((r) => r.status === 'complete')
                  .map((r) => r.title)
                  .join(' · ')}
                .
              </p>
            )}
          </>
        )}
      </RoleShell>
    </>
  );
}
