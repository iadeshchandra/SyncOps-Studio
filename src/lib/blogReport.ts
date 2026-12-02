/**
 * Blog Reporter — the Studio Assistant as the shelf's correspondent.
 *
 * A deterministic, plain-words report on the state of the Field
 * Notes, computed entirely from the studio's own records (plus the
 * Google totals when a session fetched them). No AI writes this
 * report: the same shelf in, the same lines out — which is the
 * point. A report the owner pastes into a note or a message must
 * never contain a number nobody can trace.
 *
 * Sections: the Shelf (what exists, how healthy), Movement (deltas
 * against the previous report's snapshot — the snapshot pair lives
 * in lib/articles.ts, riding the platformConfig/articles document),
 * Readers (blog-driven leads and the moderation queue), and Google
 * (GA4 views + Search Console clicks/impressions for the last 28
 * days — or the honest line when there is nothing to report).
 *
 * Pure functions only: the caller passes `now`, the previous
 * snapshot and the fetched facts; this module formats them.
 */

import type { Article } from '../data/articles';
import { countWords, type BlogReportSnapshot } from './articles';
import { analysePost, inboundLinkCounts } from './seoAnalysis';

export type { BlogReportSnapshot } from './articles';

/** Google totals for the report's window, as fetched by the console
 *  (lib/googleData googleTotals). Null = Google not connected in
 *  this session, so the report carries no search numbers at all. */
export interface BlogReportGoogle {
  views: number | null;
  clicks: number | null;
  impressions: number | null;
}

export interface BlogReportInput {
  articles: readonly Article[];
  /** Comments currently waiting in the moderation queue. */
  pendingComments: number;
  /** Leads whose session started on a note (entryPage under /notes/). */
  blogLeads: number;
  google: BlogReportGoogle | null;
  /** The previous report's snapshot, or null for the first report. */
  previous: BlogReportSnapshot | null;
}

export interface BlogReportResult {
  /** The report as readable stacked lines — the panel renders them
   *  in order and the Copy button joins them with newlines. */
  lines: string[];
  /** The snapshot THIS report leaves behind for the next one. The
   *  caller saves it only after the deltas above were computed. */
  snapshot: BlogReportSnapshot;
}

function fmtDate(ms: number): string {
  const d = new Date(ms);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
}

function fmtDelta(n: number): string {
  if (n === 0) return '±0';
  return n > 0 ? `+${n}` : `−${Math.abs(n)}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function buildBlogReport(
  input: BlogReportInput,
  now: number = Date.now(),
): BlogReportResult {
  const all = [...input.articles];
  const published = all.filter((a) => a.published);
  const drafts = all.filter((a) => !a.published);
  const words = published.reduce((sum, a) => sum + countWords(a.body), 0);

  let problems = 0;
  let green = 0;
  for (const a of published) {
    const n = analysePost(a, all).problems.length;
    problems += n;
    if (n === 0) green += 1;
  }
  const inbound = inboundLinkCounts(all);
  const orphaned = published.filter((a) => (inbound.get(a.id) ?? 0) === 0).length;
  const noCover = published.filter((a) => !a.coverDataUrl).length;
  const noMeta = published.filter((a) => !a.metaDescription?.trim()).length;

  const lines: string[] = [];
  lines.push(`Field Notes report — ${fmtDate(now)}`);

  /* ------------------------------- Shelf ------------------------------ */
  lines.push(
    `Shelf: ${plural(published.length, 'published post')}, ${plural(drafts.length, 'draft')}. ` +
      `${words.toLocaleString('en-US')} words published.`,
  );
  lines.push(
    `Health: ${plural(problems, 'SEO problem')} across the shelf · ` +
      `${green} of ${published.length} published posts fully green · ` +
      `${plural(orphaned, 'orphaned post')} · ` +
      `${noCover} missing a cover · ${noMeta} missing a meta description.`,
  );

  /* ----------------------------- Movement ----------------------------- */
  const prev = input.previous;
  if (!prev) {
    lines.push('Movement: First report — no earlier snapshot to compare.');
  } else {
    lines.push(
      `Movement since the last report (${fmtDate(prev.at)}): ` +
        `published ${fmtDelta(published.length - prev.published)} · ` +
        `words ${fmtDelta(words - prev.words)} · ` +
        `problems ${fmtDelta(problems - prev.problems)}.`,
    );
  }

  /* ------------------------------ Readers ----------------------------- */
  lines.push(
    `Readers: ${plural(input.blogLeads, 'lead')} landed on a note first · ` +
      `${plural(input.pendingComments, 'comment')} waiting in moderation.`,
  );

  /* ------------------------------ Google ------------------------------ */
  const g = input.google;
  if (!g) {
    lines.push(
      'Google: not connected in this session, so this report carries no views or search numbers.',
    );
  } else if ((g.impressions ?? 0) === 0) {
    lines.push(
      'Google: the notes are not indexed yet — Search Console reports 0 impressions for the last 28 days, so there is nothing to report from search.' +
        (g.views !== null
          ? ` GA4 recorded ${plural(g.views, 'note view')} in the same window.`
          : ''),
    );
  } else {
    const bits: string[] = [];
    if (g.views !== null) bits.push(`${plural(g.views, 'note view')} in GA4`);
    if (g.clicks !== null && g.impressions !== null) {
      bits.push(
        `${plural(g.clicks, 'click')} and ${g.impressions.toLocaleString('en-US')} impressions in Search Console`,
      );
    }
    lines.push(`Google (last 28 days): ${bits.join(' · ')}.`);
  }

  return {
    lines,
    snapshot: { at: now, published: published.length, words, problems },
  };
}
