/**
 * Real-data SEO opportunities — pure derivations over Search Console
 * page+query rows (see fetchGscQueries in ./googleData).
 *
 * This is the evidence layer that sits beside the generic checklist in
 * ./seoAnalysis: the checklist scores a post against rules of thumb,
 * while everything here is computed from searches that actually
 * happened. Every number in every result traces back to a fetched row
 * — when the rows are empty, every derivation is empty, and the UI
 * says so instead of inventing examples.
 *
 * Pure functions only: no fetch, no storage, no Date.now — the same
 * rows in, the same opportunities out (which is what makes this file
 * harness-testable).
 */

import type { GscQueryRow } from './googleData';

/* ---------------------------- thresholds ---------------------------- */

/** "Striking distance": close enough to page one that a push can land —
 *  positions 8 through 20, inclusive on both ends. */
export const STRIKING_POSITION_MIN = 8;
export const STRIKING_POSITION_MAX = 20;

/** Weak CTR is judged per PAGE: at least this many impressions in the
 *  window (below that, the rate is noise)… */
export const WEAK_CTR_MIN_IMPRESSIONS = 20;
/** …and a click-through rate strictly under 2%. */
export const WEAK_CTR_MAX = 0.02;

/** Decay: a page whose impressions fell by at least this fraction… */
export const DECAY_MIN_DROP = 0.3;
/** …from at least this many impressions in the previous window. */
export const DECAY_MIN_PREV_IMPRESSIONS = 10;

/** Content gaps are capped — a shortlist, not a dump. */
export const CONTENT_GAP_LIMIT = 15;

/* ------------------------- striking distance ------------------------ */

export interface StrikingDistanceGroup {
  page: string;
  /** Total impressions across the group's queries. */
  impressions: number;
  queries: GscQueryRow[];
}

/**
 * Queries already ranking at positions 8–20 with at least one
 * impression — the cheapest wins in search, because Google already
 * shows the page and only ranks it a push away from page one. Grouped
 * by page; groups sorted by total impressions, queries inside a group
 * by impressions (then clicks, then text, so the order is stable).
 */
export function strikingDistance(
  rows: readonly GscQueryRow[],
): StrikingDistanceGroup[] {
  const byPage = new Map<string, GscQueryRow[]>();
  for (const r of rows) {
    if (r.impressions <= 0) continue;
    if (r.position < STRIKING_POSITION_MIN || r.position > STRIKING_POSITION_MAX)
      continue;
    const list = byPage.get(r.page) ?? [];
    list.push(r);
    byPage.set(r.page, list);
  }
  const groups: StrikingDistanceGroup[] = [];
  for (const [page, queries] of byPage) {
    const sorted = [...queries].sort(
      (a, b) =>
        b.impressions - a.impressions ||
        b.clicks - a.clicks ||
        a.query.localeCompare(b.query),
    );
    groups.push({
      page,
      impressions: sorted.reduce((s, q) => s + q.impressions, 0),
      queries: sorted,
    });
  }
  return groups.sort(
    (a, b) => b.impressions - a.impressions || a.page.localeCompare(b.page),
  );
}

/* ------------------------------ weak CTR ---------------------------- */

export interface WeakCtrPage {
  page: string;
  impressions: number;
  clicks: number;
  /** clicks / impressions, recomputed from the summed rows — never an
   *  average of per-query rates, which would weight a 1-impression
   *  query the same as a 1,000-impression one. */
  ctr: number;
  /** Impression-weighted mean position across the page's queries —
   *  the context that says whether the low CTR is a snippet problem
   *  (good position, no clicks) or just a ranking problem. */
  position: number;
  /** The page's queries, impressions first — the rows behind the rate. */
  queries: GscQueryRow[];
}

/**
 * Pages earning real impressions (≥ 20) but almost no clicks
 * (CTR < 2%): Google shows them, searchers skip them. That is a title
 * / meta / intent-match signal, labelled guidance — position is
 * carried along precisely so nobody "fixes" a snippet whose real
 * problem is ranking 40th.
 */
export function weakCtr(rows: readonly GscQueryRow[]): WeakCtrPage[] {
  const byPage = new Map<string, GscQueryRow[]>();
  for (const r of rows) {
    const list = byPage.get(r.page) ?? [];
    list.push(r);
    byPage.set(r.page, list);
  }
  const out: WeakCtrPage[] = [];
  for (const [page, queries] of byPage) {
    const impressions = queries.reduce((s, q) => s + q.impressions, 0);
    if (impressions < WEAK_CTR_MIN_IMPRESSIONS) continue;
    const clicks = queries.reduce((s, q) => s + q.clicks, 0);
    const ctr = clicks / impressions;
    if (ctr >= WEAK_CTR_MAX) continue;
    const position =
      queries.reduce((s, q) => s + q.position * q.impressions, 0) / impressions;
    out.push({
      page,
      impressions,
      clicks,
      ctr,
      position,
      queries: [...queries].sort(
        (a, b) =>
          b.impressions - a.impressions ||
          b.clicks - a.clicks ||
          a.query.localeCompare(b.query),
      ),
    });
  }
  return out.sort(
    (a, b) => b.impressions - a.impressions || a.page.localeCompare(b.page),
  );
}

/* ---------------------------- content gaps -------------------------- */

/** Words too common to carry topic meaning — a query sharing only one
 *  of these with a title is not "covered" by that title. */
const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'without', 'what', 'why', 'how', 'when',
  'where', 'which', 'who', 'your', 'you', 'our', 'are', 'was', 'were',
  'does', 'did', 'can', 'could', 'should', 'would', 'not', 'but', 'all',
  'any', 'per', 'via', 'from', 'into', 'onto', 'over', 'under', 'than',
  'then', 'that', 'this', 'these', 'those', 'there', 'here', 'have',
  'has', 'had', 'been', 'being', 'will', 'just', 'more', 'most', 'much',
  'many', 'some', 'such', 'only', 'also', 'about', 'after', 'before',
  'between', 'through', 'during', 'each', 'other', 'same', 'very',
  'too', 'out', 'off', 'own', 'get', 'got', 'use', 'using', 'used',
  'way', 'ways', 'one', 'two', 'new', 'best', 'top', 'vs',
]);

/** Lowercase word tokens of length ≥ 3, stopwords removed. */
export function contentTokens(text: string): string[] {
  return (text ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
}

export interface ContentGap {
  query: string;
  /** Summed across every page the query surfaced for. */
  impressions: number;
  clicks: number;
  /** The pages Google showed for this query (paths, sorted). */
  pages: string[];
}

/**
 * Real searches with impressions that no post is written for —
 * demand-led title candidates.
 *
 * The overlap rule (the "meaningful" in meaningful overlap): tokenise
 * the query and every article's focusKeyword + title into content
 * tokens (see contentTokens). A query is COVERED when at least half of
 * its distinct content tokens appear anywhere in that combined
 * vocabulary — so a query that restates a focus keyword is covered,
 * a query sharing one stray word with some title is not, and a query
 * with no content tokens at all can't be judged and is skipped.
 * Rows are aggregated by query text across pages before judging.
 */
export function contentGaps(
  rows: readonly GscQueryRow[],
  articles: readonly { title: string; focusKeyword?: string }[],
  limit: number = CONTENT_GAP_LIMIT,
): ContentGap[] {
  const vocab = new Set<string>();
  for (const a of articles) {
    for (const t of contentTokens(a.title)) vocab.add(t);
    if (a.focusKeyword) {
      for (const t of contentTokens(a.focusKeyword)) vocab.add(t);
    }
  }
  const byQuery = new Map<
    string,
    { impressions: number; clicks: number; pages: Set<string> }
  >();
  for (const r of rows) {
    if (r.impressions <= 0) continue;
    const hit = byQuery.get(r.query) ?? {
      impressions: 0,
      clicks: 0,
      pages: new Set<string>(),
    };
    hit.impressions += r.impressions;
    hit.clicks += r.clicks;
    hit.pages.add(r.page);
    byQuery.set(r.query, hit);
  }
  const gaps: ContentGap[] = [];
  for (const [query, agg] of byQuery) {
    const tokens = [...new Set(contentTokens(query))];
    if (tokens.length === 0) continue;
    const covered = tokens.filter((t) => vocab.has(t)).length;
    if (covered / tokens.length >= 0.5) continue;
    gaps.push({
      query,
      impressions: agg.impressions,
      clicks: agg.clicks,
      pages: [...agg.pages].sort(),
    });
  }
  return gaps
    .sort(
      (a, b) =>
        b.impressions - a.impressions ||
        b.clicks - a.clicks ||
        a.query.localeCompare(b.query),
    )
    .slice(0, limit);
}

/* ------------------------------ decaying ---------------------------- */

export interface DecayingPage {
  page: string;
  prevImpressions: number;
  currImpressions: number;
  /** Fraction of the previous window's impressions lost, 0–1. */
  drop: number;
}

/**
 * Pages losing their audience: impressions down at least 30%
 * window-over-window, from a previous base of at least 10 (below
 * that, percentages are noise). A page absent from the current window
 * counts as 0 — a page that vanished from results entirely is the
 * extreme case of decay, not an exception to hide.
 */
export function decaying(
  currRows: readonly GscQueryRow[],
  prevRows: readonly GscQueryRow[],
): DecayingPage[] {
  const sumByPage = (rows: readonly GscQueryRow[]) => {
    const map = new Map<string, number>();
    for (const r of rows) map.set(r.page, (map.get(r.page) ?? 0) + r.impressions);
    return map;
  };
  const curr = sumByPage(currRows);
  const prev = sumByPage(prevRows);
  const out: DecayingPage[] = [];
  for (const [page, prevImpressions] of prev) {
    if (prevImpressions < DECAY_MIN_PREV_IMPRESSIONS) continue;
    const currImpressions = curr.get(page) ?? 0;
    const drop = (prevImpressions - currImpressions) / prevImpressions;
    if (drop < DECAY_MIN_DROP) continue;
    out.push({ page, prevImpressions, currImpressions, drop });
  }
  return out.sort(
    (a, b) =>
      b.prevImpressions - a.prevImpressions || a.page.localeCompare(b.page),
  );
}
