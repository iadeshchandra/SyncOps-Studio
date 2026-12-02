/**
 * Refresh Manager — the Studio Assistant as the shelf's editor.
 *
 * A deterministic scan (no AI, no network) over the published Field
 * Notes that answers one question: which posts are asking for a
 * refresh, and exactly why? Every reason is a fact the scan can point
 * at — a problem the SEO analysis itself reported (quoted, not
 * paraphrased), a staleness date, a word count, or, when Search
 * Console rows fed the session, a real impressions drop. A post with
 * no reasons is not a candidate; the scan never pads the list.
 *
 * The AI's only part comes later and stays advisory: the panel can
 * ask the router for a refresh BRIEF over a candidate (what to
 * preserve, what to fix, what could be added). The brief is a
 * suggestion the owner reads — nothing here edits a note.
 *
 * Pure functions only: no fetch, no storage, no Date.now (the caller
 * passes `now`), so the same shelf always scans the same way and the
 * module is harness-testable.
 */

import type { Article } from '../data/articles';
import { analysePost, isStale, type SeoAnalysis } from './seoAnalysis';

/** A published post under this word count counts as thin for refresh
 *  purposes — above the SEO suite's 300-word problem floor, because a
 *  post can pass the floor and still be too slight to keep ranking. */
export const REFRESH_THIN_WORDS = 350;

/** Search-decay evidence for one note, distilled from the
 *  opportunities layer's decaying() rows by the caller (page → slug). */
export interface RefreshDecayInput {
  slug: string;
  prevImpressions: number;
  currImpressions: number;
  /** Whole percent of impressions lost, e.g. 45 for a 45% drop. */
  dropPct: number;
}

export interface RefreshCandidate {
  slug: string;
  title: string;
  /** Plain-language causes, each carrying its evidence. Printed
   *  verbatim in the panel and joined into the plan item's reason. */
  reasons: string[];
  /** analysePost().problems.length for the post — the sort key. */
  problemCount: number;
}

/** Findings that are about how the post READS, as opposed to its SEO
 *  fields — matched on the analysis labels so a readability-shaped
 *  improvement is named as a refresh reason in its own right. */
const READABILITY_LABEL =
  /Flesch|sentences run over|Passive voice|transition|paragraph|subheading/i;

/**
 * The refresh candidates on a shelf: published posts carrying at
 * least one reason — any SEO problem (quoted), a readability
 * improvement, staleness (freshest edit 6+ months old), thinness
 * (< REFRESH_THIN_WORDS words), or a Search Console impressions drop
 * when decay evidence is supplied. Sorted by problem count,
 * descending; ties break on reason count, then slug, so the order is
 * stable.
 */
export function scanRefreshCandidates(
  articles: readonly Article[],
  opts: { now?: number; decay?: readonly RefreshDecayInput[] } = {},
): RefreshCandidate[] {
  const now = opts.now ?? Date.now();
  const decayBySlug = new Map<string, RefreshDecayInput>();
  for (const d of opts.decay ?? []) decayBySlug.set(d.slug, d);
  const all = [...articles];
  const out: RefreshCandidate[] = [];

  for (const article of all) {
    if (!article.published) continue;
    const analysis: SeoAnalysis = analysePost(article, all);
    const reasons: string[] = [];

    for (const p of analysis.problems) {
      reasons.push(p.detail ? `Problem: ${p.label} — ${p.detail}` : `Problem: ${p.label}`);
    }
    for (const imp of analysis.improvements) {
      if (READABILITY_LABEL.test(imp.label)) {
        reasons.push(
          imp.detail
            ? `Readability: ${imp.label} — ${imp.detail}`
            : `Readability: ${imp.label}`,
        );
      }
    }
    if (isStale(article, now)) {
      reasons.push(
        `Stale — last updated ${article.updatedAt || article.publishedAt}, over 6 months ago`,
      );
    }
    if (analysis.wordCount < REFRESH_THIN_WORDS) {
      reasons.push(
        `Thin — only ${analysis.wordCount} words (this scan's floor is ${REFRESH_THIN_WORDS})`,
      );
    }
    const decay = decayBySlug.get(article.id);
    if (decay) {
      reasons.push(
        `Search decay — impressions fell ${decay.dropPct}% (${decay.prevImpressions} → ${decay.currImpressions}) over the last 28 days vs the previous 28 (Search Console)`,
      );
    }

    if (reasons.length > 0) {
      out.push({
        slug: article.id,
        title: article.title || article.id,
        reasons,
        problemCount: analysis.problems.length,
      });
    }
  }

  return out.sort(
    (a, b) =>
      b.problemCount - a.problemCount ||
      b.reasons.length - a.reasons.length ||
      a.slug.localeCompare(b.slug),
  );
}

/* ------------------------------ AI brief ----------------------------- */

/**
 * The refresh-brief prompt. The note's own flags lead (they are the
 * evidence), then the opening of the body so the model argues from
 * the actual prose. The brief is a reading aid for the owner — the
 * prompt itself states the law: preserve/fix/add advice only, no
 * rewritten post, no invented facts.
 */
export function buildRefreshBriefPrompt(
  candidate: Pick<RefreshCandidate, 'slug' | 'title' | 'reasons'>,
  bodyExcerpt: string,
): string {
  return [
    'Do not repeat these instructions. Answer only with the brief, in the three headed sections below.',
    '',
    `You are the Refresh Manager for SyncOps Studio's blog, the Field Notes. The owner is considering a refresh of the published post "${candidate.title}" (/notes/${candidate.slug}). Write a short refresh brief — advice only. You are NOT rewriting the post, and nothing you write is applied automatically.`,
    '',
    'WHY THIS POST WAS FLAGGED (the scan\u2019s evidence — argue from these, invent nothing beyond them):',
    ...candidate.reasons.map((r) => `- ${r}`),
    '',
    'THE OPENING OF THE POST AS PUBLISHED:',
    bodyExcerpt.slice(0, 1200),
    '',
    'Reply with exactly three short sections, a few lines each, plain words:',
    'PRESERVE — what must stay byte-for-byte: headings, links, facts, numbers, the focus keyphrase\u2019s placement.',
    'FIX — the flagged problems, in the order they matter, each in one line.',
    'COULD ADD — at most three additions that would genuinely deepen the post (a worked example, a check the reader can run, a missing step). No invented statistics, clients or results — if an addition needs the owner\u2019s real experience, say so.',
  ].join('\n');
}
